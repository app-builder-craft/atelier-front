import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fetchContracts } from '../public-contracts/fetch.mjs';
import { publicImpact } from '../public-contracts/impact.mjs';
import { projectContract } from '../public-contracts/project.mjs';
import {
    operationKeys,
    projectVariant,
    reconcileOperations,
} from '../public-contracts/project-variants.mjs';

function blob(path, text) {
    return {
        path,
        bytes: Buffer.byteLength(text),
        sha256: createHash('sha256').update(text).digest('hex'),
    };
}

async function fixture(t) {
    const cache = await mkdtemp(join(tmpdir(), 'public-contract-'));
    t.after(() => rm(cache, { recursive: true, force: true }));
    const body = '{"openapi":"3.0.0"}';
    const notice = 'MIT License\nFixture fictive';
    const license = { ...blob('LICENSE', notice), spdx: 'MIT' };
    const document = blob('openapi/spec3.json', body);
    const source = {
        repository: 'stripe/openapi',
        commit: 'a'.repeat(40),
        license,
        documents: { sample: document },
    };
    const lock = { version: 1, sources: { sample: source } };
    const calls = [];
    function serve(url, options) {
        assert.equal(options.redirect, 'error');
        const root =
            'https://raw.githubusercontent.com/' +
            source.repository +
            '/' +
            source.commit +
            '/';
        assert.ok(url.href.startsWith(root));
        calls.push(url.pathname);
        return new Response(url.href === root + license.path ? notice : body);
    }
    return {
        cache,
        lock,
        source,
        document,
        license,
        body,
        notice,
        serve,
        calls,
    };
}

test('le verrou déclare explicitement MIT pour GitHub et Stripe', async () => {
    const path = new URL('../public-contracts/lock.json', import.meta.url);
    const { sources } = JSON.parse(await readFile(path, 'utf8'));
    assert.equal(sources.github.license.spdx, 'MIT');
    assert.equal(sources.stripe.license.spdx, 'MIT');
});

test('SPDX absent ou différent : refus avant toute requête', async (t) => {
    const f = await fixture(t);
    delete f.license.spdx;
    for (const license of [f.license, { ...f.license, spdx: 'Apache-2.0' }]) {
        f.source.license = license;
        await assert.rejects(fetchContracts(f.lock, f.cache, f.serve), {
            message: 'PUBLIC_LICENSE_SPDX',
        });
    }
    assert.equal(f.calls.length, 0);
});

test('SPDX MIT et empreinte conforme ne remplacent pas la licence réelle', async (t) => {
    const f = await fixture(t);
    const text = 'Apache License';
    Object.assign(f.license, blob('LICENSE', text));
    await assert.rejects(
        fetchContracts(f.lock, f.cache, (url, options) =>
            url.pathname.endsWith('/LICENSE')
                ? new Response(text)
                : f.serve(url, options)
        ),
        { message: 'PUBLIC_CONTRACT_LICENSE' }
    );
});

test('cache froid puis chaud : les mêmes octets et les deux empreintes', async (t) => {
    const f = await fixture(t);
    const result = await fetchContracts(f.lock, f.cache, f.serve);
    assert.equal(await readFile(result.get('sample'), 'utf8'), f.body);
    await fetchContracts(f.lock, f.cache, f.serve);
    assert.equal(f.calls.length, 2);
    await writeFile(result.get('sample'), f.body.replace('3.0', '3.1'));
    await assert.rejects(
        fetchContracts(f.lock, f.cache, f.serve),
        /PUBLIC_CONTRACT_SHA/
    );
});

test('licence substituée : même intitulé MIT, empreinte distincte', async (t) => {
    const f = await fixture(t);
    const calls = [];
    await assert.rejects(
        fetchContracts(f.lock, f.cache, (url, options) => {
            calls.push(url.pathname);
            if (url.pathname.endsWith('/' + f.license.path))
                return new Response(f.notice.replace('fictive', 'mutante'));
            return f.serve(url, options);
        }),
        { message: 'PUBLIC_LICENSE_SHA' }
    );
    assert.equal(
        calls.length,
        1,
        'la licence est refusée avant le téléchargement du contrat'
    );

    assert.deepEqual(await readdir(f.cache), []);
});

test('lecture interrompue : aucun contrat partiel publié et reprise possible', async (t) => {
    const f = await fixture(t);
    await assert.rejects(
        fetchContracts(f.lock, f.cache, (url, options) =>
            url.pathname.endsWith('LICENSE')
                ? f.serve(url, options)
                : new Response(
                      new ReadableStream({
                          pull(controller) {
                              controller.error(
                                  new Error('TRANSPORT_INTERROMPU')
                              );
                          },
                      })
                  )
        ),
        /TRANSPORT_INTERROMPU/
    );
    assert.deepEqual(await readdir(f.cache), [f.license.sha256]);
    assert.equal((await fetchContracts(f.lock, f.cache, f.serve)).size, 1);
});

test('chemin hors liste ou révision mobile : refus avant le réseau', async (t) => {
    const f = await fixture(t);
    f.source.commit = 'main';
    await assert.rejects(
        fetchContracts(f.lock, f.cache, f.serve),
        /PUBLIC_CONTRACT_LOCK/
    );
    f.source.commit = 'a'.repeat(40);
    f.license.path = '../LICENSE';
    await assert.rejects(
        fetchContracts(f.lock, f.cache, f.serve),
        /PUBLIC_CONTRACT_LOCK/
    );
    assert.equal(f.calls.length, 0);
});

test('le rapprochement conserve chaque identité, y compris les retraits', () => {
    const raw = {
        openapi: '3.0.3',
        info: { version: '1.0.0', title: 'Fixture' },
        paths: {
            '/items': {
                get: {
                    operationId: 'items',
                    responses: { 200: { description: 'Liste' } },
                },
            },
            '/redirect': {
                get: {
                    operationId: 'redirect',
                    responses: { 301: { description: 'Suite' } },
                },
            },
        },
    };
    const { document, report } = projectContract(raw, 'github');
    assert.deepEqual(report.removed, ['GET /redirect']);
    assert.deepEqual([...operationKeys(document)], ['GET /items']);
    assert.equal(report.operations, 2);
    assert.ok(
        report.rules.some((rule) => rule.origins.includes('GET /redirect'))
    );
    const faithful = projectVariant(document, 'github-f');
    const synthetic = projectVariant(document, 'github-c');
    assert.equal(faithful.document.security, undefined);
    assert.deepEqual(synthetic.document.security, [{ bearerAuth: [] }]);
    assert.equal(raw.components, undefined);
    assert.throws(
        () =>
            reconcileOperations(
                operationKeys(raw),
                operationKeys(document),
                new Set()
            ),
        /PUBLIC_PROJECTION_OPERATION/
    );
});

test('impact de C1 : modification du verrou et du workflow contre fichier indépendant', () => {
    assert.equal(publicImpact(['tools/public-contracts/lock.json']), true);
    assert.equal(publicImpact(['.github/workflows/ci.yml']), true);
    assert.equal(publicImpact(['README.md']), false);
});

test('le contrat projeté porte la convention que lit réellement l’adaptateur', async () => {
    const { SIGNATURE } = await import('./core/atelier-signature.mjs');
    const { document } = projectContract(
        {
            info: { version: '1.0.0' },
            servers: [{ url: 'https://example.invalid/' }],
        },
        'sample'
    );
    assert.equal(
        document[SIGNATURE.openapiExtension + 'contract'].contract_id,
        'sample'
    );
    assert.equal(
        document.servers[0][SIGNATURE.openapiExtension + 'environment'],
        'production'
    );
});

test('base CI : PR, groupe, push, dispatch et premier commit', async (t) => {
    const { execFileSync, spawnSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const { parse } = await import('yaml');
    const checkout = await mkdtemp(join(tmpdir(), 'public-impact-'));
    t.after(() => rm(checkout, { recursive: true, force: true }));
    const git = (...args) =>
        execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim();
    git('init', '--quiet');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    // Identités locales au dépôt de test, sans action sur le dépôt de travail.
    function commit(file) {
        git('add', file);
        git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
        return git('rev-parse', 'HEAD');
    }
    const workflow = parse(
        await readFile(
            new URL('../../.github/workflows/ci.yml', import.meta.url),
            'utf8'
        )
    );
    const job = workflow.jobs['public-contracts-plan'];
    assert.equal(job.if, undefined);
    assert.deepEqual(job.strategy.matrix.profile, ['angular-pwa', 'react-spa']);
    assert.equal(job.strategy['fail-fast'], false);
    const step = job.steps.find((entry) => entry.id === 'public_impact');
    assert.ok(step);
    assert.equal(step.if, undefined);
    const guard = workflow.jobs.guardrails.steps.find(
        (entry) => entry.id === 'public_impact'
    );
    assert.ok(step.run.startsWith(guard.run));
    assert.deepEqual(step.env, guard.env);
    const costly = job.steps.filter((entry) =>
        /bun install|public-contracts\/(?:plan|fetch)\.mjs/.test(
            entry.run ?? ''
        )
    );
    assert.equal(costly.length, 3);
    for (const item of costly)
        assert.equal(item.if, "steps.public_impact.outputs.run == 'true'");
    assert.ok(job.steps.indexOf(step) < job.steps.indexOf(costly[0]));
    const script = fileURLToPath(
        new URL('../public-contracts/impact.mjs', import.meta.url)
    );
    const shell = step.run.replace(
        'node tools/public-contracts/impact.mjs',
        '"$TEST_NODE" "$TEST_IMPACT"'
    );
    async function run(
        event,
        vars = {},
        expected = 'run=true',
        cwd = checkout
    ) {
        const output = join(checkout, 'outputs');
        await writeFile(output, '');
        const result = spawnSync('bash', ['-ec', shell], {
            cwd,
            env: {
                ...process.env,
                TEST_NODE: process.execPath,
                TEST_IMPACT: script,
                GITHUB_EVENT_NAME: event,
                GITHUB_OUTPUT: output,
                LIBRARY_DIFF_BASE: '',
                MERGE_GROUP_BASE_SHA: '',
                MERGE_GROUP_HEAD_SHA: '',
                ...vars,
            },
        });
        if (expected === null) assert.notEqual(result.status, 0);
        else {
            assert.equal(result.status, 0, result.stderr.toString());
            const [decision, baseLine, ...rest] = (
                await readFile(output, 'utf8')
            )
                .trim()
                .split('\n');
            assert.equal(decision, expected);
            assert.match(baseLine, /^base=[a-f0-9]{40}$/);
            assert.deepEqual(rest, []);
        }
    }
    await writeFile(join(checkout, 'README.md'), 'fixture');
    const base = commit('README.md');
    await run('workflow_dispatch', {}, 'run=false');
    git('update-ref', 'refs/remotes/origin/main', base);
    const { mkdir } = await import('node:fs/promises');
    await mkdir(join(checkout, 'tools/public-contracts'), { recursive: true });
    await writeFile(join(checkout, 'tools/public-contracts/lock.json'), '{}');
    const head = commit('tools/public-contracts/lock.json');
    await run('pull_request', { LIBRARY_DIFF_BASE: 'origin/main' });
    await run('merge_group', {
        MERGE_GROUP_BASE_SHA: base,
        MERGE_GROUP_HEAD_SHA: head,
    });
    await run(
        'merge_group',
        { MERGE_GROUP_BASE_SHA: base, MERGE_GROUP_HEAD_SHA: base },
        null
    );
    await run('push');
    await run('workflow_dispatch');
    await run('pull_request', { LIBRARY_DIFF_BASE: 'origin/missing' }, null);
    const shallow = join(checkout, 'shallow');
    git(
        'clone',
        '--quiet',
        '--depth=1',
        new URL('file://' + checkout).href,
        shallow
    );
    for (const event of ['push', 'workflow_dispatch'])
        await run(event, {}, null, shallow);
    git('update-ref', 'refs/remotes/origin/main', head);
    await writeFile(join(checkout, 'README.md'), 'docs');
    const docs = commit('README.md');
    await run(
        'pull_request',
        { LIBRARY_DIFF_BASE: 'origin/main' },
        'run=false'
    );
    await run(
        'merge_group',
        { MERGE_GROUP_BASE_SHA: head, MERGE_GROUP_HEAD_SHA: docs },
        'run=false'
    );
    for (const event of ['push', 'workflow_dispatch'])
        await run(event, {}, 'run=false');
    git('checkout', '--quiet', '--detach', head);
    await run(
        'merge_group',
        { MERGE_GROUP_BASE_SHA: docs, MERGE_GROUP_HEAD_SHA: head },
        null
    );
});

test('la correction d’un modèle partagé nomme les opérations brutes atteintes', () => {
    const schema = { $ref: '#/components/schemas/Sample' };
    const response = {
        description: 'Valeur',
        content: { 'application/json': { schema } },
    };
    const { report } = projectContract(
        {
            info: { version: '1.0.0' },
            components: { schemas: { Sample: { type: 'string' } } },
            paths: {
                '/left': { get: { responses: { 200: response } } },
                '/right': { post: { responses: { 200: response } } },
            },
        },
        'fixture'
    );
    const rule = report.rules.find((entry) =>
        entry.diagnostic.startsWith('description de modèle absente')
    );
    assert.deepEqual(rule.operations, ['GET /left', 'POST /right']);
});
