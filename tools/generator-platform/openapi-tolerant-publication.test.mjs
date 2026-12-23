import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { parseArgs } from '../compile-backend-contract.mjs';
import { SIGNATURE } from './core/atelier-signature.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { inputBudget } from './core/input-budget-options.mjs';
import { enrichOpenApi, overlayJson } from './core/openapi-overlay.mjs';
import {
    planStructuredBackendPublication as plan,
    publicBackendPublicationPlan as show,
    publishStructuredBackendContract as publish,
} from './core/structured-backend-publication.mjs';
import {
    answer,
    imperfectDocument,
    json,
} from './fixtures/openapi-imperfect-document.mjs';
import { encode, keys, refresh, sample } from './fixtures/openapi-overlay.mjs';
import {
    prepareFixture,
    schemas,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';

const definitionPath = 'descriptions/openapi.json';
const overlayPath = 'descriptions/openapi.overlay.json';
const outputPath = 'descriptions/reference.json';
const { backendContractSchema } = await schemas();

async function product(t, files) {
    const { root } = await prepareFixture(t, ['angular-pwa']);
    for (const [path, bytes] of files) await writeFile(join(root, path), bytes);
    return {
        root,
        options: {
            workspaceRoot: TOOLS_ROOT,
            targetRoot: root,
            backendContractSchema,
            adapter: 'openapi',
            definitionPath,
            outputPath,
            openApiReading: 'tolerant',
        },
    };
}
const command = (root, ...args) =>
    spawnSync(
        process.execPath,
        [
            join(TOOLS_ROOT, 'tools/compile-backend-contract.mjs'),
            ...['--target-root', root],
            ...args,
        ],
        { cwd: TOOLS_ROOT, encoding: 'utf8' }
    );
const flags = [
    ...['--adapter', 'openapi', '--definition', definitionPath],
    ...['--out', outputPath],
];
const tolerant = ['--openapi-reading', 'tolerant'];

test('the option is closed: OpenAPI, tolerant, never an adoption', () => {
    const args = [...flags, '--dry-run'];
    assert.equal(parseArgs(args).openApiReading, undefined);
    assert.equal(parseArgs([...args, ...tolerant]).openApiReading, 'tolerant');
    for (const wrong of [
        [...args, '--openapi-reading', 'strict'],
        [...args, ...tolerant, ...tolerant],
        ['--openapi-reading', ...args],
        [...args, ...tolerant].with(1, 'postman'),
        [...args, ...tolerant].with(1, 'structured'),
        [...args, ...tolerant].slice(2),
        [
            ...[...args, ...tolerant].with(1, 'structured'),
            ...['--adopt-reference', '--target-root', '/product'],
        ],
    ])
        assert.throws(() => parseArgs(wrong), wrong.join(' '));
});

test('the plan shows the whole reading and is bound to it', async (t) => {
    const document = imperfectDocument();
    document.paths['/lost'] = { get: { responses: { 302: {} } } };
    const { root, options } = await product(t, [
        [definitionPath, encode(document)],
    ]);
    await assert.rejects(
        plan({ ...options, openApiReading: undefined }),
        /non-empty text is required/
    );
    for (const wrong of [
        { openApiReading: 'strict' },
        { adapter: 'postman' },
        { adoptReference: true },
        { privateRoot: '/private' },
    ])
        await assert.rejects(
            plan({ ...options, ...wrong }),
            /tolerant reading requires OpenAPI without promotion/
        );
    const reviewed = await plan(options);
    const shown = show(reviewed);
    assert.deepEqual(shown.reading.operations, {
        declared: 4,
        compiled: 3,
        excluded: 1,
    });
    assert.equal(shown.reading.excluded[0].operation, 'GET /lost');
    // L'identifiant du plan se recalcule avec la lecture, jamais sans elle.
    const identity = (reading) =>
        sha256(
            JSON.stringify({
                ...reading,
                adapter: shown.adapter,
                definition: shown.definition,
                source_sha256: shown.source_sha256,
                output: shown.output,
                output_sha256: shown.output_sha256,
                compilation_context_sha256: shown.context_sha256,
                input_budget: inputBudget(),
            })
        );
    assert.equal(identity({ reading: shown.reading }), shown.plan_id);
    assert.notEqual(identity({}), shown.plan_id);
    const dry = command(root, ...flags, ...tolerant, '--dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(JSON.parse(dry.stdout), shown);
    assert.match(
        dry.stderr,
        /Lecture tolérante : 3 opérations lues sur 4\. Exclues : 1\./
    );
    assert.match(dry.stderr, /missing-description 1[0-9]/);
    assert.ok(dry.stderr.split('\n').length < 8);
    const strict = command(root, ...flags, '--apply', shown.plan_id);
    assert.equal(strict.status, 1);
    assert.match(strict.stderr, /non-empty text is required/);
    const applied = command(
        root,
        ...flags,
        ...tolerant,
        ...['--apply', shown.plan_id]
    );
    assert.equal(applied.status, 0, applied.stderr);
    assert.match(applied.stdout, /^Publié : descriptions\/reference\.json/);
    assert.match(applied.stderr, /Lecture tolérante/);
    const written = await readFile(join(root, outputPath));
    assert.equal(sha256(written), shown.output_sha256);
    const context = reviewed.compilation_context.compiler_sources;
    for (const name of [
        'reading',
        'tolerant-adapter',
        'tolerant-document',
        'tolerant-schemas',
    ])
        assert.ok(
            context[
                'tools/generator-platform/adapters/openapi-' + name + '.mjs'
            ]
        );
});

test('a planned document refuses the option and compiles as before without it', async (t) => {
    const { validDocument } =
        await import('./fixtures/openapi-test-document.mjs');
    const { options } = await product(t, [
        [definitionPath, encode(validDocument())],
    ]);
    await assert.rejects(plan(options), /tolerant reading requires reference/);
    const strict = show(await plan({ ...options, openApiReading: undefined }));
    assert.equal(Object.hasOwn(strict, 'reading'), false);
});

// ─── Complément ─────────────────────────────────────────────────────────────

const enrich = (fixture, reading) => {
    refresh(fixture);
    const bytes = encode(fixture.raw);
    return enrichOpenApi(
        overlayJson(bytes),
        overlayJson(encode(fixture.overlay), 'data'),
        sha256(bytes),
        async (proof) =>
            overlayJson(fixture.documents.get(proof.snapshot_uri), 'data'),
        undefined,
        reading
    );
};
const filesOf = ({ raw, overlay, documents }) => [
    [definitionPath, encode(raw)],
    [overlayPath, encode(overlay)],
    ...documents,
];

test('a supplement without a response is useful to the tolerant reading alone', async (t) => {
    const fixture = sample();
    fixture.actions.splice(2);
    delete fixture.raw.info.description;
    fixture.raw.components.schemas.Reading.properties.unit.description = '';
    await assert.rejects(enrich(fixture), /action 3: .*response action count/);
    const { target, changes } = await enrich(fixture, true);
    assert.equal(target, undefined);
    assert.equal(changes.length, 2);
    const { root, options } = await product(t, filesOf(fixture));
    const overlay = { ...options, openApiOverlayPath: overlayPath };
    await assert.rejects(
        plan({ ...overlay, openApiReading: undefined }),
        /response action count/
    );
    const reviewed = await plan(overlay);
    assert.equal(reviewed.contract.operations.length, 1);
    assert.equal(show(reviewed).overlay.changes.length, 2);
    const result = await publish({ ...overlay, planId: reviewed.plan_id });
    assert.equal(result.already_published, false);
    const dry = command(
        root,
        ...flags,
        ...tolerant,
        ...['--openapi-overlay', overlayPath, '--dry-run']
    );
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(JSON.parse(dry.stdout).reading, show(reviewed).reading);
});

test('a completed response stays checked inside an imperfect export', async (t) => {
    const fixture = sample('booking');
    const { raw } = fixture;
    delete raw.info.description;
    raw.components.schemas.Auxiliary.properties.label.description = '';
    raw.paths['/bookings'].put.responses[400] = {
        description: '',
        content: json({
            type: 'object',
            properties: { a: { type: 'string' } },
        }),
    };
    refresh(fixture);
    // Un modèle ajouté reste écrit au complet par son auteur.
    const incomplete = sample('booking');
    const { reference } = incomplete.actions.at(-2).update.Booking.properties;
    delete reference.description;
    await assert.rejects(
        enrich(incomplete, true),
        /action 3: .*field 1 description required/
    );
    const { options } = await product(t, filesOf(fixture));
    const overlay = { ...options, openApiOverlayPath: overlayPath };
    const { contract, reading } = await plan(overlay);
    const [operation] = contract.operations;
    const bodies = operation.responses.map(({ body }) => body.model_id);
    assert.deepEqual(bodies, ['booking', 'put-bookings-400']);
    // `type: object` voisin du nouveau lien ne contredit pas son modèle.
    assert.equal(reading.ignored_keywords.type, undefined);
    raw.paths['/other'] = { get: { responses: { 204: {} } } };
    raw.paths['/bookings'].put.responses[400].headers = { A: {} };
    refresh(fixture);
    for (const [path, bytes] of filesOf(fixture))
        await writeFile(join(options.targetRoot, path), bytes);
    await assert.rejects(
        plan(overlay),
        /action 4: .*completed operation is excluded: response headers/
    );
});

test('a constraint may complete a model whose neighbours are imperfect', async (t) => {
    const fixture = sample();
    const { schemas: models } = fixture.raw.components;
    models.Reading.properties.other = { $ref: '#/components/schemas/Maybe' };
    models.Maybe = {
        type: ['object', 'null'],
        properties: { a: { type: 'string' } },
    };
    await assert.rejects(enrich(fixture), /field 2 description required/);
    const { options } = await product(t, filesOf(fixture));
    const { contract } = await plan({
        ...options,
        openApiOverlayPath: overlayPath,
    });
    const reading = contract.models.find(({ id }) => id === 'reading');
    const [other, unit] = reading.fields;
    assert.equal(other.nullable, true);
    assert.deepEqual(unit.constraints, { min_length: 1 });
});

test('the imperfect export itself accepts a supplement', async (t) => {
    const document = imperfectDocument();
    const contractKey = SIGNATURE.openapiExtension + 'contract';
    const meta = document[contractKey];
    delete document[contractKey];
    delete document.servers[0][keys.environment];
    const { overlay, documents, actions } = sample();
    actions.splice(2);
    actions[0].update = { [contractKey]: meta };
    const url = document.servers[0].url;
    const proof = actions[1][keys.provenance].snapshot_uri;
    const receipt = JSON.parse(documents.get(proof));
    documents.set(proof, encode({ ...receipt, server_url: url }));
    const fixture = { raw: document, overlay, documents, actions };
    refresh(fixture);
    const { options } = await product(t, filesOf(fixture));
    const { contract } = await plan({
        ...options,
        openApiOverlayPath: overlayPath,
    });
    assert.equal(contract.operations.length, 3);
    assert.equal(contract.contract.id, 'releves');
});

// ─── Adoption ───────────────────────────────────────────────────────────────

async function adopted(t, document, openApiReading) {
    const { root, options } = await product(t, [
        [definitionPath, encode(document)],
    ]);
    const reference = await plan({ ...options, openApiReading });
    await publish({ ...options, openApiReading, planId: reference.plan_id });
    const decision = Buffer.from('{"decision":"adopt"}\n');
    const decisionPath = 'descriptions/decision.json';
    await writeFile(join(root, decisionPath), decision);
    const adoption = {
        schema_version: '1.1.0',
        kind: 'backend-contract-definition',
        contract: { ...reference.contract.contract, status: 'planned' },
        source: { id: 'adoption', authority: 'declared' },
        basis: {
            snapshot_uri: outputPath,
            sha256: reference.output_sha256,
        },
        decision: { snapshot_uri: decisionPath, sha256: sha256(decision) },
    };
    const adoptionPath = 'descriptions/adoption.json';
    await writeFile(join(root, adoptionPath), encode(adoption));
    const target = {
        ...options,
        openApiReading: undefined,
        adapter: 'structured',
        adoptReference: true,
        definitionPath: adoptionPath,
        outputPath: 'descriptions/target.json',
    };
    const result = command(
        root,
        ...['--adapter', 'structured', '--adopt-reference'],
        ...['--definition', adoptionPath, '--out', target.outputPath],
        '--dry-run'
    );
    assert.equal(result.status, 0, result.stderr);
    return { reference, plan: await plan(target), result };
}

test('adopting a tolerant reference recalls what its reading admitted', async (t) => {
    const document = imperfectDocument();
    document.paths['/lost'] = { get: { responses: { 302: {} } } };
    const { plan: target, result } = await adopted(t, document, 'tolerant');
    const { basis_reading: basis, plan_id } = show(target);
    assert.deepEqual(basis.operations, {
        declared: 4,
        compiled: 3,
        excluded: 1,
    });
    assert.equal(basis.rules['derived-operation-id'], 1);
    assert.equal(target.contract.contract.status, 'planned');
    const shown = JSON.parse(result.stdout);
    assert.deepEqual(shown.basis_reading, basis);
    assert.equal(shown.plan_id, plan_id);
    assert.match(
        result.stderr,
        /Référence issue d’une lecture tolérante : 3 opérations lues sur 4\. Exclues : 1\./
    );
});

test('adopting a strict reference recalls nothing', async (t) => {
    const document = sample().reference;
    document.paths['/readings'].get.responses[200] = answer({
        $ref: '#/components/schemas/Reading',
    });
    const { plan: target, result } = await adopted(t, document, undefined);
    assert.equal(Object.hasOwn(show(target), 'basis_reading'), false);
    assert.doesNotMatch(result.stderr, /tolérante/);
});
