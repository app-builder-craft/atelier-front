import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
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
import { withMergeHead } from './test-support/product-workflow-fixture.mjs';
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
            run(
                'bash',
                [
                    '--noprofile',
                    '--norc',
                    '-e',
                    '-o',
                    'pipefail',
                    '-c',
                    step.run,
                ],
                {
                    env: {
                        ...process.env,
                        GITHUB_EVENT_NAME: 'pull_request',
                        GIT_CONFIG_GLOBAL: join(root, '.git', 'guard-config'),
                    },
                }
            )
        );
    };
    return { git, run, guard, commit };
}

async function legacy(workspace, toolchain, destination) {
    const files = await renderWorkspaceFiles(workspace, toolchain, destination);
    const shields = await renderProductProtection({
        packageManager: toolchain.packageManager,
        reviewOwner: workspace.manifest.review_owner,
    });
    for (const path of Object.keys(shields)) delete files[path];
    const pkg = JSON.parse(files['package.json']);
    delete pkg.scripts.verify;
    files['package.json'] = JSON.stringify(pkg, null, 2) + '\n';
    return files;
}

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
