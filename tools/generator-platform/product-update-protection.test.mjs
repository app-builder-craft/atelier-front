import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { parse } from 'yaml';

import { assertProductLicenses } from '../check-licenses.mjs';
import {
    planApplicationUpdate,
    renderWorkspaceFiles,
} from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import { workspaceId } from './core/application-workspace.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { PRODUCT_PRE_PUSH } from './core/external-application-paths.mjs';
import { fixtureGit } from '../test-support/fixture-git.mjs';
import {
    runWorkflowStep,
    withMergeHead,
} from './test-support/product-workflow-fixture.mjs';
import { fileArtifacts } from './core/external-application-paths.mjs';
import { renderProductProtection } from './renderers/product-protection.mjs';
import {
    addPage,
    quietRun,
    recompileContract,
    updateOptions,
    updateProduct,
} from './test-support/application-update-fixture.mjs';
import {
    snapshotTree,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';

const workflow = '.github/workflows/verify.yml';
const frame = SIGNATURE_FILES.workspaceManifest;
const quiet = { run: quietRun };
const versionsWorkflow = '.github/workflows/versions-atelier.yml';
const versionsTool = SIGNATURE_FILES.support + '/check-versions-atelier.mjs';

function commands(root) {
    const git = (...args) => fixtureGit(root, args);
    const run = (command, args, options = {}) =>
        spawnSync(command, args, {
            cwd: root,
            encoding: 'utf8',
            ...options,
        });
    const commit = () => {
        git('add', '-A');
        git(
            '-c',
            'user.name=Fixture',
            '-c',
            'user.email=fixture@example.invalid',
            'commit',
            '-qm',
            'test: fixture'
        );
        return git('rev-parse', 'HEAD');
    };
    const guard = async (base) => {
        const step = parse(await readFile(join(root, workflow), 'utf8')).jobs[
            'product-verify'
        ].steps[1];
        return withMergeHead(root, base, () =>
            runWorkflowStep(root, step.run, 'pull_request')
        );
    };
    return { git, run, guard, commit };
}

async function legacy(workspace, toolchain, destination) {
    const files = await renderWorkspaceFiles(workspace, toolchain, destination);
    const shields = await renderProductProtection({
        reviewOwner: workspace.manifest.review_owner,
    });
    for (const path of Object.keys(shields)) delete files[path];
    const pkg = JSON.parse(files['package.json']);
    delete pkg.scripts.verify;
    files['package.json'] = JSON.stringify(pkg, null, 2) + '\n';
    return files;
}

test('update-app livre le rappel et sa commande à un produit sans GitHub', async (t) => {
    const product = await sessionApp(t, 'observatory');
    const { root, base, parent } = product;
    const prior = {
        ...quiet,
        async renderWorkspace(...args) {
            const files = await renderWorkspaceFiles(...args);
            delete files[versionsWorkflow];
            delete files[versionsTool];
            const pkg = JSON.parse(files['package.json']);
            delete pkg.scripts['check:versions-atelier'];
            files['package.json'] = JSON.stringify(pkg, null, 2) + '\n';
            files['README.md'] =
                files['README.md']
                    .split('\n## Versions de l’atelier')[0]
                    .trimEnd() + '\n';
            files['AGENTS.md'] = files['AGENTS.md']
                .replace(
                    /Ta mémoire peut être dépassée\.[\s\S]*?cas d’écart\.\n\n/,
                    ''
                )
                .replace(
                    /^- Dans les gabarits HTML,[\s\S]*?vérifier\s+sa\s+déclaration\.\n/m,
                    ''
                );
            return files;
        },
    };
    const old = await planApplicationUpdate(base, {}, prior);
    await publishApplicationUpdate(
        { ...base, expectedPlanId: old.plan_id },
        prior
    );
    await assert.rejects(readFile(join(root, versionsWorkflow)), {
        code: 'ENOENT',
    });
    const before = await readFile(join(root, product.manifestPath), 'utf8');

    const { run } = commands(root);
    const update = (...args) =>
        run(
            process.execPath,
            [
                join(TOOLS_ROOT, 'tools/update-app.mjs'),
                '--target-root',
                root,
                ...args,
            ],
            { timeout: 60_000 }
        );
    const dry = update('--dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    const plan = JSON.parse(dry.stdout);
    assert.equal(plan.kind, 'workspace');
    for (const path of [versionsWorkflow, versionsTool])
        assert.ok(
            plan.files.some(
                (file) => file.path === path && file.change === 'added'
            ),
            path
        );
    const applied = update('--expect-plan', plan.plan_id);
    assert.equal(applied.status, 0, applied.stderr);
    const read = (path) => readFile(join(root, path), 'utf8');
    const guide = await read('AGENTS.md');
    assert.match(guide, /Ta mémoire peut être dépassée/);
    assert.match(guide, /Service de langage Angular/);
    const after = JSON.parse(await read(product.manifestPath));
    assert.deepEqual(after.generated_files, JSON.parse(before).generated_files);
    await assert.rejects(stat(join(root, '.git')), { code: 'ENOENT' });

    const scheduled = parse(await read(versionsWorkflow));
    assert.deepEqual(scheduled.on, { schedule: [{ cron: '37 9 * * 1' }] });
    assert.deepEqual(scheduled.permissions, {
        contents: 'read',
        issues: 'write',
    });
    const [job] = Object.values(scheduled.jobs);
    assert.equal(job['continue-on-error'], true);
    assert.equal(job.steps[0].with['persist-credentials'], false);
    assert.match(
        job.steps.at(-2).run,
        /bun run --silent check:versions-atelier.*GITHUB_STEP_SUMMARY/
    );
    assert.doesNotMatch(await read(versionsWorkflow), /secrets\./);

    // L'étape livrée, jouée avec un faux gh qui note ses appels.
    const warn = job.steps.at(-1);
    const fakes = join(parent, 'faux-gh');
    await mkdir(fakes);
    await writeFile(
        join(fakes, 'gh'),
        '#!/bin/sh\nif [ "$2" = list ]; then echo "$ISSUE_OUVERTE"; else echo "$1 $2 $3" >> "$APPELS"; fi\n',
        { mode: 0o755 }
    );
    const calls = join(fakes, 'appels');
    // Comme Actions : le bloc devient un fichier, lancé par bash -e.
    const step = join(fakes, 'etape.sh');
    await writeFile(step, warn.run);
    const warned = async (report, issue = '') => {
        await writeFile(join(fakes, 'versions.md'), report);
        await writeFile(calls, '');
        const result = run('bash', ['-e', step], {
            env: {
                ...process.env,
                PATH: `${fakes}:${process.env.PATH}`,
                RUNNER_TEMP: fakes,
                TITRE: warn.env.TITRE,
                ISSUE_OUVERTE: issue,
                APPELS: calls,
            },
            timeout: 10_000,
        });
        assert.equal(result.status, 0, result.stderr);
        return (await readFile(calls, 'utf8')).trim();
    };
    const lag = 'Écarts avec les versions qualifiées de l’atelier\n';
    const fresh = 'À jour pour les versions communes aux deux verrous.\n';
    assert.equal(await warned(lag), 'issue create --title');
    assert.equal(await warned(lag, '7'), 'issue edit 7');
    assert.equal(await warned(fresh, '7'), 'issue close 7');
    assert.equal(await warned(fresh), '');
    assert.equal(await warned('Vérification indisponible.\n', '7'), '');

    const preload = join(parent, 'atelier-lock.mjs');
    await writeFile(
        preload,
        `globalThis.fetch = async (url) => {
            if (url !== 'https://raw.githubusercontent.com/app-builder-craft/atelier-front/refs/heads/main/bun.lock')
                throw new Error('URL inattendue');
            return new Response(process.env.FIXTURE_LOCK || null, {
                status: process.env.FIXTURE_LOCK ? 200 : 503,
            });
        };`
    );
    await writeFile(
        join(root, 'bunfig.toml'),
        'preload = ["../atelier-lock.mjs"]\n'
    );
    const lock = JSON.parse(await read('bun.lock'));
    const name = '@angular/core';
    const current = lock.packages[name][0];
    const remote = (identity) =>
        JSON.stringify({
            packages: {
                [name]: [identity],
                'fixture-unrelated': ['fixture-unrelated@99.0.0'],
            },
        });
    const compare = (value, github = false) => {
        const result = run(
            'bun',
            ['run', '--silent', 'check:versions-atelier'],
            {
                env: {
                    ...process.env,
                    FIXTURE_LOCK: value,
                    GITHUB_ACTIONS: github ? 'true' : '',
                },
                timeout: 15_000,
            }
        );
        assert.equal(result.status, 0, result.stderr);
        if (github)
            assert.match(result.stderr, /::warning::Des versions diffèrent/);
        else assert.equal(result.stderr, '');
        return result.stdout;
    };
    assert.match(compare(remote(current)), /À jour/);
    const behind = compare(remote(name + '@99.0.0'));
    assert.ok(
        behind.includes(`${name}\` ${current.slice(name.length + 1)} → 99.0.0`),
        behind
    );
    assert.match(
        behind,
        /bun run update-app --target-root "<racine>" --dry-run/
    );
    assert.doesNotMatch(behind, /fixture-unrelated/);
    assert.equal(compare(remote(name + '@99.0.0'), true), behind);
    assert.match(compare(''), /Vérification indisponible/);
});

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`migration update-app et PR autorisée sur ${profile}`, async (t) => {
        const product = await sessionApp(t, 'observatory', undefined, profile);
        const { root, base } = product;
        const { git, run, guard, commit } = commands(root);
        const prior = { ...quiet, renderWorkspace: legacy };
        const oldPlan = await planApplicationUpdate(base, {}, prior);
        await publishApplicationUpdate(
            { ...base, expectedPlanId: oldPlan.plan_id },
            prior
        );

        git('init', '-q', '-b', 'main');
        const before = commit();
        const tool = join(TOOLS_ROOT, 'tools/update-app.mjs');
        const update = (...args) =>
            run(process.execPath, [tool, '--target-root', root, ...args]);
        const dry = update('--dry-run');
        assert.equal(dry.status, 0, dry.stderr);
        const plan = JSON.parse(dry.stdout);
        assert.equal(plan.kind, 'workspace');
        assert.ok(
            plan.files.some(
                ({ path, change }) => path === workflow && change === 'added'
            )
        );
        const result = update('--expect-plan', plan.plan_id);
        assert.equal(result.status, 0, result.stderr);
        assert.ok((await stat(join(root, PRODUCT_PRE_PUSH))).mode & 0o100);
        assert.ok(await readFile(join(root, workflow), 'utf8'));
        commit();
        const pr = await guard(before);
        assert.equal(pr.status, 0, pr.stdout + pr.stderr);
    });
}

test('registre recalculé, ajout de module et licence GPL sur un produit installé', async (t) => {
    const { fixture, request } = await updateProduct(t);
    const { root } = fixture;
    const { git, run, guard, commit } = commands(root);
    await rm(join(root, 'node_modules'), { recursive: true });
    const install = run('bun', [
        'install',
        '--frozen-lockfile',
        '--ignore-scripts',
        '--backend=copyfile',
    ]);
    assert.equal(install.status, 0, install.stdout + install.stderr);

    const checkWorkspace = () => run('bun', ['run', 'check:workspace']);
    const initial = checkWorkspace();
    assert.equal(initial.status, 0, initial.stdout + initial.stderr);
    git('init', '-q', '-b', 'main');
    const base = commit();
    const screen = 'libs/doc-app-interface/src/ecran.ts';
    const control = 'eslint.config.mjs';
    const weaker = (await readFile(join(root, control), 'utf8')).replace(
        "'no-debugger': 'error'",
        "'no-debugger': 'off'"
    );
    const marker = JSON.parse(await readFile(join(root, frame), 'utf8'));
    const [file] = fileArtifacts({ [control]: weaker });
    const { workspace_id: original, ...fields } = marker;
    fields.files = fields.files.map((item) =>
        item.path === control ? file : item
    );
    assert.notEqual(workspaceId(fields), original);
    await writeFile(join(root, control), weaker);
    await writeFile(
        join(root, frame),
        JSON.stringify({ ...fields, workspace_id: workspaceId(fields) }) + '\n'
    );
    await writeFile(join(root, screen), 'export const screen = 1;\n');
    const rewritten = checkWorkspace();
    assert.equal(rewritten.status, 0, rewritten.stdout + rewritten.stderr);
    commit();
    const refusal = await guard(base);
    assert.equal(refusal.status, 1, refusal.stderr);
    for (const path of [frame, screen, control])
        assert.ok(refusal.stdout.includes(path), refusal.stdout);
    git('reset', '--hard', base);

    await addPage(fixture);
    await recompileContract(fixture, request);
    const options = updateOptions(fixture);
    const module = await planApplicationUpdate(options);
    const reviewed = { ...options, expectedPlanId: module.plan_id };
    assert.ok(
        module.apps.some((app) =>
            app.changes.some(({ path }) =>
                path.startsWith('libs/doc-app-socle/')
            )
        )
    );
    const packagePath = join(root, 'node_modules/detect-libc/package.json');
    const originalPackage = await readFile(packagePath, 'utf8');
    const gpl = JSON.stringify({
        ...JSON.parse(originalPackage),
        license: 'GPL-3.0-only',
    });
    const scratch = packagePath + '.fixture';
    await writeFile(scratch, gpl);
    await rename(scratch, packagePath);
    const tree = await snapshotTree(root);
    const cli = run(process.execPath, [
        join(TOOLS_ROOT, 'tools/update-app.mjs'),
        '--target-root',
        root,
        '--expect-plan',
        module.plan_id,
    ]);
    assert.equal(cli.status, 1, cli.stderr);
    assert.match(cli.stderr, /LICENCES_PRODUIT : detect-libc@.*GPL-3.0-only/);
    assert.deepEqual(await snapshotTree(root), tree);
    assert.equal(git('rev-parse', 'HEAD'), base);

    await writeFile(scratch, originalPackage);
    await rename(scratch, packagePath);
    await publishApplicationUpdate(reviewed, {
        ...quiet,
        checkInstallation: assertProductLicenses,
    });
    await writeFile(join(root, screen), 'export const screen = 2;\n');
    const added = checkWorkspace();
    assert.equal(added.status, 0, added.stdout + added.stderr);
    commit();
    const accepted = await guard(base);
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
});
