import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

import { fixtureGit, initFixtureRepo } from '../test-support/fixture-git.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { readOpenApiSessionRefresh } from './core/session-refresh.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { renderProductProtection } from './renderers/product-protection.mjs';
import {
    fixtureParent,
    TOOLS_ROOT,
    writeExternalDesign,
} from './test-support/external-application-fixture.mjs';
import {
    runWorkflowStep,
    withMergeHead,
} from './test-support/product-workflow-fixture.mjs';
import { refreshOpenApi } from './test-support/session-refresh-fixture.mjs';

function cli(tool, ...args) {
    return spawnSync(
        process.execPath,
        [join(TOOLS_ROOT, 'tools', tool + '.mjs'), ...args],
        {
            encoding: 'utf8',
            timeout: 60_000,
        }
    );
}

function result(child) {
    assert.equal(child.status, 0, child.error ?? child.stderr);
    return child.stdout ? JSON.parse(child.stdout) : undefined;
}

test('read:service lie le brut sous descriptions et le compilateur adopte la référence exacte', async (t) => {
    const repository = await fixtureParent(t);
    initFixtureRepo(repository);
    const root = join(repository, 'web');
    const paths = ['--target-root', root, '--repository-root', repository];
    const prepare = (...mode) =>
        cli(
            'prepare-application-workspace',
            ...paths,
            '--profiles',
            'react-spa',
            '--github-repository',
            'fixture/project',
            '--review-owner',
            'fixture-reviewer',
            '--prefix',
            'fx',
            ...mode
        );
    const reviewed = result(prepare('--dry-run'));
    result(prepare('--apply', reviewed.plan_id));
    const source = 'descriptions/contrat.json';
    const basis = 'descriptions/reference.json';
    const write = (path, value) =>
        writeFile(join(root, path), JSON.stringify(value));
    const bytes = (path) => readFile(join(root, path));
    const raw = refreshOpenApi();
    raw.info = { title: 'Planning fictif', version: '1.0.0' };
    raw.servers = [{ url: 'https://calendar.example.invalid/' }];
    await write(source, raw);
    const exported = await bytes(source);
    await mkdir(join(repository, 'serveur'));
    const outside = join(repository, 'serveur/contrat.json');
    await writeFile(outside, exported);
    const read = (input, output) =>
        cli(
            'read-service',
            ...paths,
            '--openapi',
            input,
            '--service',
            'planning',
            '--out',
            output
        );
    assert.match(read(outside, join(root, basis)).stderr, /sous descriptions/);
    assert.match(read(join(root, source), outside).stderr, /sous descriptions/);
    result(read(join(root, source), join(root, basis)));
    const reference = JSON.parse(await bytes(basis));
    assert.equal(reference.sources[0].snapshot_uri, source);
    assert.equal(reference.sources[0].sha256, sha256(await readFile(outside)));
    assert.equal(
        reference.operations.find((entry) => entry.id === 'relire-session')
            .session_refresh.poll_interval_seconds,
        5
    );

    const decision = 'descriptions/decision.json';
    const definition = 'descriptions/adoption.json';
    const target = 'descriptions/target.json';
    await write(decision, { decision: 'Fixture, adopter le service planning' });
    await write(definition, {
        schema_version: '1.1.0',
        kind: 'backend-contract-definition',
        contract: { ...reference.contract, status: 'planned' },
        source: { id: 'adoption', authority: 'declared' },
        basis: { snapshot_uri: basis, sha256: sha256(await bytes(basis)) },
        decision: {
            snapshot_uri: decision,
            sha256: sha256(await bytes(decision)),
        },
    });
    const compile = (...mode) =>
        cli(
            'compile-backend-contract',
            ...paths,
            '--adapter',
            'structured',
            '--adopt-reference',
            '--definition',
            definition,
            '--out',
            target,
            ...mode
        );
    const plan = result(compile('--dry-run'));
    await writeFile(
        join(root, source),
        Buffer.concat([exported, Buffer.from('\n')])
    );
    assert.match(compile('--apply', plan.plan_id).stderr, /OBS_HASH/);
    await writeFile(join(root, source), exported);
    const applied = compile('--apply', plan.plan_id);
    assert.equal(applied.status, 0, applied.stderr);
    assert.match(applied.stdout, /Publié/);
    const adopted = JSON.parse(await bytes(target));
    assert.equal(
        adopted.sources.find(({ snapshot_uri }) => snapshot_uri === source)
            .sha256,
        sha256(exported)
    );
    assert.equal(
        readOpenApiSessionRefresh([JSON.parse(await bytes(source))])
            .pollSeconds,
        5
    );
    assert.deepEqual(await readFile(outside), exported);

    const design = await writeExternalDesign(root);
    const shell = cli(
        'create-app',
        ...paths,
        '--design',
        design.designPath,
        '--experience',
        design.experienceId,
        '--app',
        'fixture-site',
        '--profile',
        'react-spa',
        '--dry-run'
    );
    assert.equal(shell.status, 1, shell.stderr);
    assert.match(shell.stderr, /Installez d’abord les dépendances du produit/);
});

test('la garde imbriquée lit HEAD:web/package.json et classe aussi les workflows racine', async (t) => {
    const repository = await fixtureParent(t);
    const root = join(repository, 'web');
    initFixtureRepo(repository);
    const git = (...args) => fixtureGit(repository, args);
    const commit = (message) => {
        git('add', '.');
        git('commit', '-qm', message);
        return git('rev-parse', 'HEAD');
    };
    const write = async (path, content) => {
        await mkdir(join(repository, path, '..'), { recursive: true });
        await writeFile(join(repository, path), content);
    };
    const files = await renderProductProtection({
        reviewOwner: 'fixture-reviewer',
        repositoryRoot: repository,
    });
    const pkg = '{"scripts":{"verify":"node .atelier/support/verify.mjs"}}';
    await write('web/package.json', pkg);
    await write('package.json', pkg);
    const base = commit('Base');
    const job = parse(files['.github/workflows/verify.yml']).jobs[
        'product-verify'
    ];
    const guard = () =>
        withMergeHead(repository, base, () =>
            runWorkflowStep(repository, job.steps[1].run, 'pull_request', root)
        );
    await write('web/libs/site-interface/src/page.ts', 'export {};\n');
    await write('mobile/.atelier/voisin', 'témoin\n');
    commit('Écran et voisin');
    assert.equal(guard().status, 0, guard().stderr);
    for (const path of ['.github/workflows/projet.yml', 'web/.atelier/juge']) {
        await write(path, 'contrôle\n');
        commit('Changement du contrôle');
        assert.match(guard().stdout, /Séparez la modification/);
        git('reset', '--hard', 'HEAD^');
    }
    await write('web/package.json', '{}');
    const push = () =>
        runWorkflowStep(repository, job.steps[1].run, 'push', root);
    commit('Suppression de verify');
    assert.match(push().stderr, /rétablissez la commande verify/);
});

test('la veille imbriquée consulte directement le verrou atelier-web', async (t) => {
    const repository = await fixtureParent(t);
    const root = join(repository, 'web');
    const versions = SIGNATURE_FILES.support + '/check-versions-atelier.mjs';
    const files = await renderProductProtection({
        reviewOwner: 'fixture-reviewer',
        repositoryRoot: repository,
    });
    const lock = '{"packages":{"fixture":["fixture@1.0.0"]}}';
    await mkdir(join(root, SIGNATURE_FILES.support), { recursive: true });
    await writeFile(join(root, versions), files[versions]);
    await writeFile(join(root, 'bun.lock'), lock);
    const preload = join(repository, 'fetch.mjs');
    await writeFile(
        preload,
        `globalThis.fetch = async (url) => {
        if (url !== 'https://raw.githubusercontent.com/app-builder-craft/atelier-web/refs/heads/main/bun.lock')
            throw new Error(url);
        return new Response(${JSON.stringify(lock)});
    };`
    );
    const run = spawnSync('bun', ['--preload', preload, versions], {
        cwd: root,
        encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /À jour/);
});
