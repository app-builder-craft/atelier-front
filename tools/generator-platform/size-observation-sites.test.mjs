import { commandRequestGraph } from './core/action-request-command.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
    realpath,
    readFile,
    writeFile,
    mkdtemp,
    rm,
    mkdir,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    withInputBudget,
    resolveInputBudget,
} from './core/input-budget-options.mjs';
import { parseContractGraph } from './core/backend-contract-reader.mjs';
import {
    parsePageArtifact,
    readBoundedPageFile,
    parsePageDocument,
} from './core/page-session-binding.mjs';
import {
    actionGraphSnapshotReader,
    readActionRequestDefinition,
    projectActionResultGraph,
} from './core/action-request-result-graph.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import {
    observationInputPrimitives as io,
    resolveObservationPointer,
    inspectRuntimeObservations,
} from './core/runtime-observation-evidence.mjs';
import { observationFixture } from './test-support/observation-evidence-fixture.mjs';
import {
    observedBackendFixture,
    scalar,
    arrayShape,
} from './test-support/runtime-observation-backend-fixture.mjs';
import { loadObservedBackendInputs } from './core/runtime-observation-backend-inputs.mjs';
import { compileRuntimeObservationBackend } from './adapters/runtime-observation-backend-adapter.mjs';

const budget = (bytes, work) =>
    withInputBudget(resolveInputBudget({ bytes }), work);
const encode = (value) => Buffer.from(JSON.stringify(value));
const list = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
async function temporary(t) {
    const root = await mkdtemp(join(tmpdir(), 'limits-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    return realpath(root);
}
test('T1 T6 T12 T19 : les pièces sur disque et en mémoire ont le même budget', async (t) => {
    const root = await temporary(t);
    const path = join(root, 'piece.json');
    for (const length of [65537, 524289, 1048577]) {
        const document = Buffer.from('{"end":42}'.padEnd(length));
        await writeFile(path, document);
        const artifact = {
            document,
            uri: 'piece.json',
            sha256: sha256(document),
        };
        const read = [
            () => parseContractGraph(document).end,
            () => parsePageDocument(readBoundedPageFile(path)).end,
            () => parsePageDocument(document).end,
            () => parsePageArtifact(artifact, 'page', () => []).value.end,
            ...[undefined, document].map(
                (buffer) => async () =>
                    (await readActionRequestDefinition(path, buffer)).definition
                        .end
            ),
        ];
        for (const run of read) {
            assert.equal(await budget(length, run), 42);
            await assert.rejects(
                async () => budget(length - 1, run),
                /INPUT_TOO_LARGE/
            );
        }
        assert.throws(
            () =>
                parsePageArtifact(
                    { ...artifact, sha256: '0'.repeat(64) },
                    'page',
                    () => []
                ),
            /sha256/
        );
        const contract = { sources: list(17, (i) => ({ id: 'source-' + i })) };
        const reader = actionGraphSnapshotReader(contract, root);
        await budget(length * 2, async () => {
            assert.deepEqual(await reader(path), document);
            assert.deepEqual(await reader(path), document);
            await assert.rejects(reader(path), /AR_GRAPH_LIMIT/);
        });
    }
});
test('T7 T8 T9 T10 T20 : une racine atteint 211 modèles et la dernière valeur longue', () => {
    const id = (i) => 'model-' + String(i).padStart(130, '0');
    const values = list(599, (i) => 'é'.repeat(130) + i);
    const field = { required: true, nullable: false, name: 'f'.repeat(257) };
    const models = list(212, (i) => ({
        id: id(i),
        kind: 'object',
        fields:
            i < 210
                ? [{ ...field, type: { kind: 'model', model_id: id(i + 1) } }]
                : [
                      {
                          ...field,
                          type: { kind: 'primitive', name: 'string' },
                          allowed_values: values,
                      },
                  ],
    }));
    const result = projectActionResultGraph(models, [id(0)]);
    const body = commandRequestGraph(
        { models },
        { fields: [{ type: { kind: 'model', model_id: id(0) } }] }
    );
    assert.deepEqual(body.request_graph, result);
    assert.equal(result.length, 211);
    assert.ok(!result.some((m) => m.id === id(211)));
    assert.deepEqual(
        result.find((m) => m.id === id(210)).fields[0].allowed_values,
        values
    );
});
test('N2 T2–T5 : jetons, largeurs objet et tableau, schéma et pointeur', () => {
    const key = 'k'.repeat(513);
    const long = '\\n'.repeat(8193) + 'fin';
    const doc = encode({
        [key]: long,
        plain: 'é'.repeat(8193),
        object: Object.fromEntries(list(2049, (i) => ['k' + i, i])),
        array: list(2049, (i) => i),
        tokens: list(65537, (i) => 'x' + i),
    });
    for (const parse of [io.parse, io.parseSchema]) {
        const value = parse(doc);
        assert.equal(resolveObservationPointer(value, '/' + key), long);
        assert.equal(value.plain.length, 8193);
        assert.equal(value.object.k2048, 2048);
        assert.equal(value.array[2048], 2048);
        assert.equal(value.tokens[65536], 'x65536');
    }
    const deep = Buffer.from('{"a":'.repeat(33) + '1' + '}'.repeat(33));
    for (const parse of [io.parse, io.parseSchema]) {
        assert.ok(
            withInputBudget(resolveInputBudget({ depth: 33 }), () =>
                parse(deep)
            )
        );
        assert.throws(
            () =>
                withInputBudget(resolveInputBudget({ depth: 32 }), () =>
                    parse(deep)
                ),
            /INPUT_TOO_DEEP/
        );
    }
});
test('N2 E : neuf sources, chemin long et dernière forme à 33 éléments', async (t) => {
    const fixture = await observationFixture(t);
    const { selection, projections } = fixture.documents;
    const dir = 'd'.repeat(145);
    await mkdir(join(fixture.root, dir, dir), { recursive: true });
    for (let i = selection.sources.length; i < 9; i++) {
        const id = 'extra-' + i;
        const source = {
            ...selection.sources[0],
            id,
            path: dir + '/' + dir + '/' + id + '.json',
        };
        const projection = structuredClone(projections[0]);
        projection.source_id = id;
        const entry = projection.operations[0].cases[0];
        entry.shape = {
            kind: 'array',
            length: 33,
            items: list(33, () => ({ kind: 'null' })),
        };
        entry.shape.items[0] = list(9, (i) => i).reduce(
            (child) => ({ kind: 'array', length: 1, items: [child] }),
            { kind: 'null' }
        );
        selection.sources.push(source);
        projections.push(projection);
    }
    await fixture.write();
    const run = () =>
        inspectRuntimeObservations({
            targetRoot: fixture.root,
            selectionPath: fixture.selectionPath,
        });
    const selectionPath = join(fixture.root, fixture.selectionPath);
    const source = selection.sources.at(-1);
    const file = join(fixture.root, source.path);
    const padded = Buffer.from((await readFile(file, 'utf8')).padEnd(65537));
    await writeFile(file, padded);
    source.sha256 = sha256(padded);
    await writeFile(selectionPath, JSON.stringify(selection).padEnd(65537));
    const result = await run();
    assert.equal(result.sources.at(-1).bytes, 65537);
    assert.equal(result.sources.at(-1).id, 'extra-8');
    projections.at(-1).operations[0].cases[0].shape.items[32] = {
        kind: 'absent',
    };
    await fixture.write();
    await assert.rejects(run, /OBS_SCHEMA/);
});

test('N2 I : sélection de 65 références et vérification du dernier schéma', async (t) => {
    const f = await observedBackendFixture(t);
    const schemas = f.documents.openapi.components.schemas;
    for (let i = 0; i < 65; i++) {
        schemas['Item' + i] = { type: 'string', minLength: i };
        schemas.DispatchInput.properties['field' + i] = {
            $ref: '#/components/schemas/Item' + i,
        };
    }
    await f.write();
    const input = await loadObservedBackendInputs(f.options);
    assert.equal(input.selected.components.schemas.Item64.minLength, 64);
    delete schemas.Item64;
    await f.write();
    await assert.rejects(loadObservedBackendInputs(f.options), /OBS_POINTER/);
});

test('N2 I A : derniers modèles, valeurs, fragments, preuves et opérations', async (t) => {
    const f = await observedBackendFixture(t);
    const { openapi, annotations: a, observation: o } = f.documents;
    const main = a.models[0];
    const shape = o.cases[0].shape;
    const map = shape.fields.find((field) => field.name === 'labels').shape;
    map.entries = 129;
    map.values = list(129, () => arrayShape([scalar('string')]));
    map.values[128] = arrayShape(
        list(129, () => scalar('string')),
        129,
        129
    );
    for (let i = 0; i < 33; i++) {
        const name = 'nested' + i;
        const id = 'nested-' + i;
        main.fields.push({
            ...main.fields[0],
            name,
            type: { kind: 'model', model_id: id },
        });
        a.models.push({
            ...a.models[1],
            id,
            additional_properties: { kind: 'primitive', name: 'number' },
        });
        shape.fields.push({
            name,
            shape: {
                kind: 'map',
                entries: 1,
                coverage: 'all',
                values: [scalar('number')],
            },
        });
        a.fragments.push({ ...a.fragments[0], id: 'proof-' + i });
    }
    main.evidence = list(17, (i) => ({
        source_id: 'proof-' + i,
        locator: 'L1-L2',
    }));
    let child = shape.fields.at(-1).shape;
    for (let i = 0; i < 26; i++) {
        const childModel = a.models.at(-1);
        const id = 'deep-' + i;
        const nested = {
            ...a.models[1],
            id,
            additional_properties: { kind: 'primitive', name: 'number' },
        };
        a.models.push(nested);
        childModel.additional_properties = { kind: 'model', model_id: id };
        child.values[0] = {
            kind: 'map',
            entries: 1,
            coverage: 'all',
            values: [scalar('number')],
        };
        child = child.values[0];
    }
    for (let i = 1; i < 9; i++) {
        const id = 'dispatch-' + i,
            source_path = '/dispatches-' + i,
            path = '/api' + source_path;
        openapi.paths[source_path] = {
            post: { ...openapi.paths['/dispatches'].post, operationId: id },
        };
        a.operations.push({ ...a.operations[0], id, path });
        o.sources.push({ ...o.sources[0], id: 'source-' + i });
        o.cases.push({ ...o.cases[0], id: 'case-' + i, path });
        f.definition.operations.push({
            ...f.definition.operations[0],
            id,
            path,
            source_path,
            case_id: 'case-' + i,
            shape_pointer: '/cases/' + i,
        });
    }
    for (let i = 9; i < 17; i++)
        o.cases.push({ ...o.cases[0], id: 'case-' + i });
    await f.write();
    const input = await loadObservedBackendInputs(f.options);
    assert.equal(input.claims.fragments.at(-1).id, 'proof-32');
    assert.equal(input.claims.models[0].evidence.at(-1).source_id, 'proof-16');
    assert.equal(input.witnesses.sources.at(-1).id, 'source-8');
    assert.equal(input.witnesses.cases.at(-1).id, 'case-16');
    const { contract } = await compileRuntimeObservationBackend(f.options);
    assert.ok(contract.operations.some((op) => op.id === 'dispatch-8'));
    assert.ok(contract.models.some((m) => m.id === 'nested-32'));
    map.values[128].items[128] = scalar('boolean');
    await f.write();
    await assert.rejects(
        compileRuntimeObservationBackend(f.options),
        /OBS_CONFLICT/
    );
});
import { stableStringify } from './core/generation-manifest.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { loadObservationModelInputs } from './core/runtime-observation-evidence.mjs';
import { observationModelFixture } from './test-support/observation-evidence-fixture.mjs';
test('N2 E : 129 fichiers, empreinte du dernier, seuil individuel et cumul possédé', async (t) => {
    const f = await observationFixture(t);
    const path = join(f.root, SIGNATURE_FILES.workspaceManifest);
    const { workspace_id, ...marker } = JSON.parse(await readFile(path));
    assert.ok(workspace_id);
    const large = Buffer.alloc(1048577, 'x');
    for (let i = 0; i < 129; i++) {
        const data = i < 9 ? large : Buffer.from(String(i));
        const name = 'extra-' + i + '.txt';
        marker.files.push({
            path: name,
            bytes: data.length,
            sha256: sha256(data),
        });
        await writeFile(join(f.root, name), data);
    }
    const manifest = {
        ...marker,
        workspace_id: sha256(stableStringify(marker)),
    };
    const bytes = Buffer.from(JSON.stringify(manifest).padEnd(524289));
    await writeFile(path, bytes);
    const sum = marker.files.reduce((n, item) => n + item.bytes, 0);
    const run = () => io.context(f.root);
    assert.equal((await budget(sum, run)).markerHash, sha256(bytes));
    await assert.rejects(budget(sum - 1, run), /OBS_LIMIT/);
    await writeFile(join(f.root, 'extra-128.txt'), '127');
    await assert.rejects(run, /OBS_ROOT/);
});
test('N2 E : fragment de 121 lignes et sélection au-delà de 64 Kio', async (t) => {
    const f = await observationModelFixture(t);
    const { annotations, mapping, inspection } = f.documents;
    const fragment = annotations.provenance.fragment;
    f.documents.fragment = 'é'.repeat(65537) + '\nligne'.repeat(120);
    fragment.last_line = 121;
    for (let i = 1; i <= 65; i++) {
        const fact = { ...inspection.facts[0], id: 'extra-' + i };
        inspection.facts.push(fact);
        mapping.bindings.push({ ...mapping.bindings[0], fact_id: fact.id });
    }

    await f.write();
    const path = join(f.root, f.mappingPath);
    await writeFile(path, (await readFile(path, 'utf8')).padEnd(65537));
    const run = () =>
        loadObservationModelInputs({
            targetRoot: f.root,
            mappingPath: f.mappingPath,
        });
    const input = await run();
    assert.equal(input.selection.bindings.at(-1).fact_id, 'extra-65');
    assert.equal(input.annotations.provenance.fragment.last_line, 121);
    fragment.last_line = 122;
    await f.write();
    await assert.rejects(run, /OBS_COMPLEMENT/);
});

test('N2 I : budgets des quatre sources, du fragment et du dernier témoin', async (t) => {
    const f = await observedBackendFixture(t);
    const { definition, documents, privateRoot, options } = f;
    const paths = ['openapi', 'binding', 'annotations', 'observation'];
    const source = 'é'.repeat(524289) + '\nligne'.repeat(120);
    const fragment = documents.annotations.fragments[0];
    fragment.end_line = 121;
    fragment.sha256 = sha256(source);
    documents.observation.sources[0].sha256 = fragment.sha256;
    const schemas = documents.openapi.components.schemas;
    const wide = Object.fromEntries(list(2049, (i) => ['k' + i, 'v' + i]));
    schemas.Unselected = {
        wide,
        tokens: list(65537, (i) => 's' + i),
        long: 'é'.repeat(8193),
        deep: list(33, (i) => i).reduce((x) => ({ x }), 0),
    };

    await f.write();
    await writeFile(join(privateRoot, fragment.path), source);
    let total = 0;
    for (const key of paths) {
        const ref = definition[key];
        const path = join(privateRoot, ref.path);
        const bytes = Buffer.from(
            (await readFile(path, 'utf8')).padEnd(
                key === 'openapi' ? 2097153 : 65537
            )
        );
        await writeFile(path, bytes);
        if (key === 'openapi') ref.bytes = bytes.length;
        ref.sha256 = sha256(bytes);
        total += bytes.length;
    }
    definition.openapi.profile.bytes = definition.openapi.bytes;
    const file = join(f.root, f.definitionPath);
    await writeFile(file, JSON.stringify(definition).padEnd(65537));
    const run = () => loadObservedBackendInputs(options);
    const sum = total + 2 * Buffer.byteLength(source);
    const result = await budget(sum, run);
    assert.equal(result.definitionBytes.length, 65537);
    assert.equal(result.claims.fragments[0].sha256, fragment.sha256);
    assert.equal(result.witnesses.sources[0].sha256, fragment.sha256);
    assert.equal(
        JSON.parse(result.snapshots[0].content).source_bytes,
        definition.openapi.bytes
    );
    for (const limit of [
        sum - 1,
        total + Buffer.byteLength(source) - 1,
        total - 1,
    ])
        await assert.rejects(budget(limit, run), /INPUT_TOO_LARGE/);
});

import { observationRootPath } from './core/runtime-observation-evidence.mjs';
test('N2 E : racine logique de 1 025 caractères sans traversée', () => {
    const path = ('/' + 'a'.repeat(127)).repeat(8) + 'z';
    assert.equal(path.length, 1025);
    assert.equal(observationRootPath(path), true);
    assert.equal(observationRootPath(path + '/../other'), false);
    assert.equal(observationRootPath('/'), false);
});
