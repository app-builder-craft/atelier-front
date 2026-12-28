import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCell, checkRatchet } from '../public-contracts/plan.mjs';

const allowed = new Set([
    'compile:CLIENT_METHOD',
    'compile:INPUT_TOO_LARGE',
    'compile:AR_GRAPH_SCHEMA',
]);
function fixture(profile, variant) {
    const github = variant.startsWith('github-');
    const raw = Array.from({ length: github ? 1288 : 612 }, (_, i) => ({
        id: 'op-' + i,
    }));
    const removed = raw
        .slice(0, github ? 16 : 0)
        .map((row) => ({ ...row, rule: 'projection' }));
    const rows = raw.slice(removed.length).map((row, i) =>
        i === 0
            ? {
                  ...row,
                  status: 'refused',
                  stage: 'compile',
                  cause: 'CLIENT_METHOD',
              }
            : { ...row, status: 'rendered' }
    );
    return {
        profile,
        variant,
        contract: github ? 'github' : 'stripe',
        metrics: {
            plan_ms: 1,
            contract_bytes: 42,
            output_bytes: 800,
            files: 20,
            peak_rss_kib: 17,
            stability: {
                small: 2,
                large: rows.length,
                operations: 2,
                models: 1,
                bytes: 50,
                digest: 'a'.repeat(64),
            },
        },
        raw,
        removed,
        rows,
    };
}
function matrix() {
    return ['angular-pwa', 'react-spa'].flatMap((profile) =>
        ['github-f', 'github-q', 'stripe-j'].map((variant) =>
            checkCell(fixture(profile, variant), allowed)
        )
    );
}
const lock = (cells) =>
    Object.fromEntries(
        cells.map((cell) => [cell.profile + '/' + cell.variant, cell])
    );

test('le cliquet compare à la base même si la proposition a été relevée', () => {
    const cells = matrix();
    const original = lock(structuredClone(cells));
    checkRatchet(cells, lock(cells), original);
    for (const cell of cells) {
        const changed = structuredClone(cells);
        changed[cells.indexOf(cell)].refusals[0] = JSON.stringify([
            'op-40',
            'compile',
            'CLIENT_METHOD',
        ]);
        assert.throws(
            () => checkRatchet(changed, lock(changed), original),
            /PUBLIC_REGRESSION/
        );
        const further = structuredClone(cells);
        const { refusals } = further[cells.indexOf(cell)];
        const [id, stage] = JSON.parse(refusals[0]);
        refusals[0] = JSON.stringify([id, stage, 'CLIENT_READ_FIELDS']);
        assert.notEqual(refusals[0], cell.refusals[0]);
        checkRatchet(further, lock(further), original);
        const missing = cells.filter((value) => value !== cell);
        assert.throws(
            () => checkRatchet(missing, lock(missing), original),
            /PUBLIC_MISSING_CELL/
        );
    }
    cells[0].refusals = [];
    assert.throws(
        () => checkRatchet(cells, original, original),
        /PUBLIC_STALE_LOCK/
    );
    checkRatchet(cells, lock(cells), original);
});
test('une opération absente, en double ou refusée pour taille invalide la cellule', () => {
    const data = fixture('react-spa', 'stripe-j');
    const run = () => checkCell(data, allowed);
    const row = data.rows.pop();
    assert.throws(run, /MISSING_OPERATION/);
    data.rows.push(row, row);
    assert.throws(run, /DUPLICATE/);
    data.rows.pop();
    for (const cause of ['AR_GRAPH_SCHEMA', 'INPUT_TOO_LARGE']) {
        data.rows[0].cause = cause;
        assert.throws(run, /SIZE_OR_AMBIGUOUS/);
    }
    data.rows[0].cause = 'UNKNOWN';
    assert.throws(run, /UNKNOWN_CAUSE/);
});

import { publicImpact } from '../public-contracts/impact.mjs';
test('les entrées de génération et les dépendances du plan restent couvertes', () => {
    for (const name of [
        'tools/public-contracts/lock.json',
        'tools/create-app.mjs',
        'tools/generator-platform/core/application-client.mjs',
        'tools/public-contracts/plan.mjs',
        'tools/library-ci-impact.mjs',
        'bun.lock',
        'package.json',
        '.github/workflows/nightly-integration.yml',
        '.github/workflows/ci.yml',
    ])
        assert.ok(publicImpact([name]), name);
    assert.equal(publicImpact(['README.md']), false);
});

import {
    measureOperations,
    measurementOptions,
} from '../public-contracts/measure.mjs';
test('la mesure rejoint les chemins bruts, les opérations réécrites et les issues du client', () => {
    const variant = {
        paths: { '/items': { get: { operationId: 'listItems' } } },
    };
    const removed = 'GET /old';
    const rule = 'opération retirée : chemin hors du motif canonique';
    const op = { method: 'GET', path: '/items', id: 'list-items' };
    const row = { operation_id: op.id, contract_id: 'a', status: 'rendered' };
    const input = {
        raw: { paths: { ...variant.paths, '/old': { get: {} } } },
        projection: {
            removed: [removed],
            rules: [{ origins: [removed], diagnostic: rule }],
        },
        variant,
        canonical: { contract: { id: 'a' }, operations: [op] },
        report: { operations: [row, { ...row, contract_id: 'auxiliary' }] },
    };
    const measure = () => measureOperations(input);
    assert.deepEqual(measure(), {
        raw: [{ id: 'GET /items' }, { id: removed }],
        removed: [{ id: removed, rule }],
        rows: [{ id: 'GET /items', status: 'rendered' }],
    });
    input.report.operations.push(row);
    assert.throws(measure, /CLIENT_OPERATION/);
    input.report.operations.pop();
    op.path = '/other';
    assert.throws(measure, /CANONICAL_OPERATION/);
    op.path = '/items';
    input.projection.rules = [];
    assert.throws(measure, /REMOVAL_PROOF/);
});

test('options des mesures rapides et nocturnes obligatoires et non répétées', () => {
    const args = [
        '--lock',
        'file',
        '--cache',
        'dir',
        '--profile',
        'react-spa',
        '--report',
        'out',
    ];
    assert.equal(measurementOptions(args).profile, 'react-spa');
    for (let i = 0; i < args.length; i += 2) {
        assert.throws(
            () => measurementOptions(args.toSpliced(i, 2)),
            /PUBLIC_ARGUMENT/
        );
        assert.throws(
            () => measurementOptions([...args, ...args.slice(i, i + 2)]),
            /PUBLIC_ARGUMENT/
        );
    }
});

import { rawDiagnostic, measureNulls } from '../public-contracts/measure.mjs';
test('les refus des bruts et les unions null sont constatés avant projection', () => {
    const raw = { openapi: '3.0.0' };
    assert.match(rawDiagnostic('stripe-3.0', raw), /keys must be exactly/);
    assert.match(
        rawDiagnostic('github-3.1', {
            openapi: '3.1.0',
            webhooks: { hook: {} },
        }),
        /webhooks/
    );
    assert.throws(
        () => rawDiagnostic('github-3.1', raw),
        /keys must be exactly/
    );
    assert.deepEqual(
        measureNulls({
            schemas: [
                { type: ['string', 'null'] },
                { type: ['null', 'string', 'number'] },
                { type: 'null' },
            ],
        }),
        { pairs: 1, unions: 1, pure: 1 }
    );
});

import { explainRefusal, allowedCauses } from '../public-contracts/causes.mjs';
test('les causes de capacité distinguent les formes du résultat et rejettent les erreurs de budget', () => {
    const first = explainRefusal('CLIENT_READ_RESULT: foo has no success body');
    const second = explainRefusal(
        'CLIENT_READ_RESULT: foo response model must be an array'
    );
    assert.notDeepEqual(first, second);
    for (const entry of [
        first,
        second,
        explainRefusal('AR_GRAPH_RESULT (record)'),
    ])
        assert.ok(allowedCauses.has(entry.stage + ':' + entry.cause));
    for (const reason of [
        'AR_GRAPH_SCHEMA',
        'AR_GRAPH_DEFINITION_UNSUPPORTED',
        'AR_GRAPH_LIMIT',
        'INPUT_TOO_DEEP',
        'AR_GRAPH_BODY: INPUT_TOO_LARGE',
        'AR_GRAPH_RESULT (unknown budget)',
        'EMFILE',
    ])
        assert.throws(() => explainRefusal(reason), /PUBLIC_UNKNOWN_CAUSE/);
});

import { validateMatrix } from '../public-contracts/plan.mjs';
import { baseCapacities } from '../public-contracts/base.mjs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';

test('les six mesures sont requises à l’amorçage même en exécution sur une pile', () => {
    const cells = matrix();
    const complete = lock(cells);
    validateMatrix(complete);
    for (const missing of cells)
        assert.throws(
            () => validateMatrix(lock(cells.filter((c) => c !== missing))),
            /LOCK_MATRIX/
        );
    const invalid = structuredClone(complete);
    const cell = invalid['angular-pwa/github-q'];
    cell.refusals.push(cell.refusals[0]);
    assert.throws(() => validateMatrix(invalid), /LOCK_ROW/);
});

test('base du cliquet : amorçage sans les deux fichiers puis verrou obligatoire', async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), 'public-base-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const git = (...args) =>
        execFileSync('git', args, {
            cwd,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        }).trim();
    git('init', '-q');
    const commit = () => {
        git('add', '.');
        git(
            '-c',
            'user.name=Test',
            '-c',
            'user.email=test@example.invalid',
            '-c',
            'commit.gpgsign=false',
            'commit',
            '-qm',
            'fixture',
            '--allow-empty'
        );
        return git('rev-parse', 'HEAD');
    };
    const initial = commit();
    const empty = git('hash-object', '-t', 'tree', '/dev/null');
    assert.equal(baseCapacities(empty, cwd), undefined);
    assert.equal(baseCapacities(initial, cwd), undefined);
    assert.throws(() => baseCapacities('missing', cwd));
    const dir = join(cwd, 'tools/public-contracts');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'plan.mjs'), 'export {};');
    const withoutLock = commit();
    assert.throws(() => baseCapacities(empty, cwd), /BASE_TYPE/);
    assert.throws(() => baseCapacities(withoutLock, cwd), /LOCK_REQUIRED/);
    const file = join(dir, 'capacities.json');
    await writeFile(file, '{');
    const broken = commit();
    assert.throws(() => baseCapacities(broken, cwd), SyntaxError);
    const expected = lock(matrix());
    await writeFile(file, JSON.stringify(expected));
    const good = commit();
    await writeFile(file, '{}');
    commit();
    assert.deepEqual(baseCapacities(good, cwd), expected);
});

test('C9 exige les mesures et une comparaison effective à deux tailles', () => {
    const cell = fixture('react-spa', 'stripe-j');
    const run = () => checkCell(cell, allowed);
    const metrics = cell.metrics;
    delete cell.metrics;
    assert.throws(run, /PUBLIC_METRICS/);
    cell.metrics = metrics;
    for (const key of [
        'models',
        'operations',
        'bytes',
        'small',
        'large',
        'digest',
    ]) {
        const copy = structuredClone(metrics);
        delete copy.stability[key];
        cell.metrics = copy;
        assert.throws(run, /PUBLIC_STABILITY/);
    }
    cell.metrics = metrics;
    metrics.stability.small = metrics.stability.large;
    assert.throws(run, /PUBLIC_STABILITY/);
});

import { compareEntities, stableSample } from '../public-contracts/product.mjs';
test('C9 détecte une copie des modèles dans une opération ou un modèle manquant', () => {
    const files = { 'api/a.ts': 'call', 'models/api/m.ts': 'model' };
    const paths = Object.keys(files);
    assert.equal(compareEntities(files, files, paths).bytes, 9);
    for (const full of [
        { ...files, 'api/a.ts': 'callmodel' },
        { 'api/a.ts': 'call' },
    ])
        assert.throws(
            () => compareEntities(full, files, paths),
            /PUBLIC_ENTITY_CHANGED/
        );
});

import { projectActionGraphField } from '../generator-platform/core/action-request-result-graph.mjs';
test('D6 : chaque cause de champ et de valeur arrive séparément dans le rapport', () => {
    const string = { kind: 'primitive', name: 'string' };
    const field = { name: 'a', required: true, nullable: false, type: string };
    const cases = [
        [null, 'FIELDOBJECT'],
        [{ name: '' }, 'FIELDNAME'],
        [{ required: null }, 'FIELDREQUIRED'],
        [{ nullable: null }, 'FIELDNULLABLE'],
        [{ allowed_values: 'a' }, 'ENUMARRAY'],
        [{ allowed_values: [] }, 'ENUMEMPTY'],
        [
            { type: { kind: 'model', model_id: 'x' }, allowed_values: ['a'] },
            'ENUMPRIMITIVE',
        ],
        [
            { type: { ...string, name: 'null' }, allowed_values: ['a'] },
            'ENUMNULL',
        ],
        [{ allowed_values: [{}] }, 'ENUMSCALAR'],
        [{ allowed_values: [1] }, 'ENUMTYPE'],
        [
            { type: { kind: 'array', items: string }, allowed_values: [1] },
            'ENUMTYPE',
        ],
        [
            { type: { ...string, name: 'integer' }, allowed_values: [1.5] },
            'ENUMINTEGER',
        ],
        [
            { type: { ...string, name: 'number' }, allowed_values: [Infinity] },
            'ENUMFINITE',
        ],
    ];
    const cell = fixture('react-spa', 'stripe-j');
    for (const [patch, code] of cases) {
        const cause = 'AR_GRAPH_' + code;
        assert.throws(
            () =>
                projectActionGraphField(
                    patch === null ? null : { ...field, ...patch }
                ),
            { message: cause }
        );
        const reason = explainRefusal(cause);
        assert.deepEqual(reason, { stage: 'command', cause });
        Object.assign(cell.rows[0], reason);
        assert.deepEqual(checkCell(cell, allowedCauses).refusals, [
            JSON.stringify(['op-0', 'command', cause]),
        ]);
    }
    for (const old of ['AR_GRAPH_FIELDSHAPE', 'AR_GRAPH_ENUMVALUE'])
        assert.throws(() => explainRefusal(old), /UNKNOWN_CAUSE/);
});

test('C9 conserve les usages de lecture et de commande du même modèle', () => {
    const operations = Array.from({ length: 24 }, (_, i) => ({
        id: 'op-' + i,
        responses: [
            {
                outcome: 'success',
                body: {
                    model_id: i === 0 ? 'parent' : i === 1 ? 'child' : 'other',
                },
            },
        ],
    }));
    const models = [
        {
            id: 'parent',
            kind: 'object',
            fields: [{ type: { kind: 'model', model_id: 'child' } }],
        },
        { id: 'child', kind: 'object' },
        { id: 'other', kind: 'object' },
    ];
    const rendered = operations.map(({ id }, i) => ({
        operation_id: id,
        module: id,
        verb: i === 0 ? 'command' : 'read',
    }));
    const sample = stableSample({ operations, models }, rendered);
    assert.equal(sample.get('op-1'), 'op-1');
    assert.ok(!sample.has('op-23'));
});

import { validateListQueryV2Definition } from './core/list-query-v2.mjs';
import { pipelineRefusal } from './core/application-client.mjs';
import { projectVariant } from '../public-contracts/project-variants.mjs';
import { SIGNATURE } from './core/atelier-signature.mjs';
import { failureCode } from '../public-contracts/native-diagnostic.mjs';
import { reviewedCli } from '../public-contracts/native-product.mjs';

test('Stripe C conserve le refus du corps GET et G retire uniquement le corps vide', () => {
    const doc = {
        [SIGNATURE.openapiExtension + 'contract']: {
            lifecycle: 'reference',
            authority: 'observational',
        },
        paths: {
            '/things': {
                get: {
                    requestBody: {
                        content: {
                            'application/json': {
                                schema: { type: 'object', properties: {} },
                            },
                        },
                    },
                },
            },
        },
    };
    const operation = {
        id: 'read',
        method: 'GET',
        responses: [
            {
                status: 200,
                outcome: 'success',
                body: { media_type: 'application/json', model_id: 'item' },
            },
        ],
    };
    const validate = (variant) => {
        const { document } = projectVariant(doc, variant);
        const body = document.paths['/things'].get.requestBody;
        return validateListQueryV2Definition(
            {
                backend_contract: {
                    uri: 'data.json',
                    id: 'demo',
                    version: '1',
                    sha256: 'digest',
                },
                operations: [
                    {
                        id: 'read',
                        operation_ref: { operation_id: 'read' },
                        success_response_status: 200,
                        result: { kind: 'object' },
                        read_model: { fields: [] },
                    },
                ],
            },
            {
                contract: { id: 'demo', version: '1' },
                operations: [{ ...operation, request: { body } }],
                models: [{ id: 'item', kind: 'object', fields: [] }],
            },
            { backendContractSha256: 'digest' }
        );
    };
    const errors = validate('stripe-c');
    assert.equal(errors.length, 1);
    const refusal = pipelineRefusal(
        new Error('invalid definition\n' + errors[0]),
        operation,
        '/product'
    ).message;
    assert.deepEqual(explainRefusal(refusal), {
        stage: 'query',
        cause: 'LIST_QUERY_GET_BODY',
    });
    assert.deepEqual(validate('stripe-g'), []);
    for (const changed of [
        refusal.replace('[0]', '[1]'),
        refusal.replace('GET/HEAD', 'POST'),
        refusal + ' INPUT_TOO_LARGE',
    ])
        assert.throws(() => explainRefusal(changed), /PUBLIC_UNKNOWN_CAUSE/);
    doc.paths['/things'].get.requestBody.content[
        'application/json'
    ].schema.properties.id = { type: 'string' };
    assert.throws(() => validate('stripe-g'), /PUBLIC_PROJECTION_NONEMPTY_GET/);
});

test('les diagnostics natifs ne recopient ni valeurs, ni codes fournis par une erreur', () => {
    const err = (message, props = {}) =>
        Object.assign(new Error(message), props);
    for (const [error, code] of [
        [null, 'PUBLIC_UNEXPECTED_FAILURE'],
        [err('PUBLIC_PRIVATE_TOKEN'), 'PUBLIC_UNEXPECTED_FAILURE'],
        [err('PUBLIC_ENTITY_CHANGED /private/value'), 'PUBLIC_ENTITY_CHANGED'],
        [err('PUBLIC_UNKNOWN_CAUSE secret'), 'PUBLIC_UNKNOWN_CAUSE'],
        [err('PUBLIC_METRICS'), 'PUBLIC_METRICS'],
        [err('PUBLIC_METRICS secret'), 'PUBLIC_UNEXPECTED_FAILURE'],
        [err('secret', { stderr: 'secret' }), 'PUBLIC_CLI_FAILED'],
        [
            err('secret', {
                stderr: 'error TS2322: secret\nexternal application: product command failed under confinement',
            }),
            'PUBLIC_COMMAND_TYPESCRIPT',
        ],
        [
            err('secret', { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }),
            'PUBLIC_CLI_BUFFER',
        ],
        [err('secret', { signal: 'SIGKILL' }), 'PUBLIC_PROCESS_KILLED'],
    ])
        assert.equal(failureCode(error), code);
});

test('les deux CLI distinguent revue, comparaison, application et résultat sans exécuter le produit', async () => {
    const id = 'a'.repeat(64);
    for (const [name, apply, kind] of [
        ['prepare-application-workspace', '--apply', 'WORKSPACE'],
        ['create-app', '--expect-plan', 'SHELL'],
    ]) {
        for (const fault of ['REVIEW', 'COMPARE', 'APPLY', 'RESULT', null]) {
            const stages = [];
            const calls = [];
            const run = () =>
                reviewedCli(
                    name,
                    [],
                    apply,
                    id,
                    (s) => stages.push(s),
                    async (_node, [, flag, plan]) => {
                        calls.push([flag, plan]);
                        if (stages.at(-1) === kind + '_' + fault)
                            throw new Error('private');
                        const bad =
                            fault ===
                            (flag === '--dry-run' ? 'COMPARE' : 'RESULT');
                        return {
                            stdout: JSON.stringify({
                                plan_id: bad ? 'b'.repeat(64) : id,
                            }),
                        };
                    }
                );
            if (fault) await assert.rejects(run);
            else await run();
            const sequence = ['REVIEW', 'COMPARE', 'APPLY', 'RESULT'];
            assert.deepEqual(
                stages,
                sequence
                    .slice(0, sequence.indexOf(fault ?? 'RESULT') + 1)
                    .map((s) => kind + '_' + s)
            );
            assert.deepEqual(calls, [
                ['--dry-run', undefined],
                ...(['COMPARE', 'REVIEW'].includes(fault) ? [] : [[apply, id]]),
            ]);
        }
    }
});
