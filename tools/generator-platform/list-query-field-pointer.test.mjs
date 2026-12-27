import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { validateBackendContract } from './core/backend-contract.mjs';
import {
    fakeSocle,
    json,
    renderedRead,
    settle,
    validInput,
} from './test-support/react-read-harness.mjs';
import { sampleResponse } from './core/list-query-conformance.mjs';
import {
    compileListQueryV2ExecutionModel,
    validateListQueryV2ExecutionModel,
} from './core/list-query-v2-compiler.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderReactExternalListQuery } from './renderers/react-external-list-query.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';
import { loadJson, validateJsonSchema } from './validate-ir.mjs';

const schema = await loadJson(
    new URL('./schemas/list-query-definition-v2.schema.json', import.meta.url)
);
const domain = 'equipment-hire';
const backend = entityCommandContract(domain, undefined, (contract) => {
    const get = (name) =>
        contract.models.find((m) => m.id === domain + '-' + name);
    const field = get('rental-row').fields[1];
    const parent = (name, target, extra = {}) => ({
        ...field,
        name,
        type: { kind: 'model', model_id: domain + '-' + target },
        ...extra,
    });
    contract.models.push({
        ...get('rental-row'),
        id: domain + '-owner',
        fields: [
            {
                ...field,
                constraints: { min_length: 2 },
                allowed_values: ['AB', 'C'],
            },
            { ...field, name: 'alias', required: false, nullable: true },
            {
                ...field,
                name: 'tags',
                type: { kind: 'array', items: field.type },
            },
        ],
    });
    contract.models.push({
        ...get('rental-row'),
        id: domain + '-office',
        fields: [parent('owner', 'owner', { nullable: true })],
    });
    for (const name of ['rental-row', 'rental-sheet']) {
        get(name).fields.push(
            parent('office', 'office', { required: false }),
            parent('main', 'owner'),
            parent('rows', 'items')
        );
    }
});
function definition(
    role = 'browse',
    source = { source_pointer: '/office/owner/label' }
) {
    const value = entityReadDefinitions(backend, domain)[role];
    value.operations[0].read_model.fields = [
        { name: 'ref', source_field: 'ref' },
        { name: 'owner', ...source },
        { name: 'alias', source_pointer: '/office/owner/alias' },
        { name: 'primary', source_pointer: '/main/label' },
    ];
    return value;
}
function compile(value, profile = 'external') {
    return compileListQueryV2ExecutionModel({
        definition: value,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
        profile,
    });
}

test('champ désigné : une seule source, objets déclarés et feuille simple uniquement', async () => {
    const contractSchema = await loadJson(
        new URL('./schemas/backend-contract.schema.json', import.meta.url)
    );
    assert.deepEqual(
        validateBackendContract(backend.contract, contractSchema),
        []
    );
    assert.deepEqual(validateJsonSchema(definition(), schema), []);
    for (const source of [
        {},
        { source_pointer: '/ref', source_field: 'ref' },
        { source_pointer: 'office' },
        { source_pointer: '/bad~2' },
    ]) {
        const value = definition('browse', source);
        assert.ok(validateJsonSchema(value, schema).length);
        assert.throws(() => compile(value));
    }
    for (const source_pointer of [
        '/missing',
        '/ref/x',
        '/office',
        '/main/tags',
        '/main/tags/0',
        '/rows/0/ref',
        '/office/owner/no',
    ]) {
        assert.throws(
            () => compile(definition('browse', { source_pointer })),
            /FIELD_POINTER/,
            source_pointer
        );
    }
    assert.throws(() => compile(definition(), 'internal'), /external profile/);
    for (const change of [
        (q) =>
            q.wire_model.fields
                .find((f) => f.name === '/office/owner/label')
                .steps.pop(),
        (q) => (q.read_model.fields[1].nullable = false),
        (q) => (q.read_model.fields[1].type.name = 'integer'),
    ]) {
        const broken = compile(definition());
        change(broken.queries[0]);
        assert.ok(validateListQueryV2ExecutionModel(broken).length);
        for (const render of renderers)
            assert.throws(() => render(broken, binding), /FIELD_POINTER/);
    }
});

const binding = { module: '../session', token: 'SERVICE' };
const renderers = [
    renderAngularExternalListQuery,
    renderReactExternalListQuery,
];
for (const render of renderers)
    test(`liste, page et fiche : ${render.name}`, async () => {
        for (const role of ['browse', 'history', 'inspect']) {
            const model = compile(definition(role));
            const [query] = model.queries;
            assert.deepEqual(validateListQueryV2ExecutionModel(model), []);
            const { files } = render(model, binding);
            assert.match(
                files['src/models.ts'],
                /"owner"\?: string \| null \| undefined;/
            );
            assert.match(files['src/models.ts'], /"primary": string;/);
            const source = ts
                .transpileModule(files['src/' + query.id + '.decoder.ts'], {
                    compilerOptions: {
                        module: ts.ModuleKind.ESNext,
                        target: ts.ScriptTarget.ES2022,
                    },
                })
                .outputText.replace(
                    /^import .*InvalidPayloadError.*$/m,
                    'class InvalidPayloadError extends Error {} class ServerResponseError extends Error {}'
                );
            const [decode] = Object.values(
                await import(
                    'data:text/javascript;base64,' +
                        Buffer.from(source).toString('base64')
                )
            );
            const payload = sampleResponse(query);
            const row =
                role === 'browse'
                    ? payload[0]
                    : role === 'inspect'
                      ? payload.data
                      : payload.data[0];
            const read = () => {
                const value = decode(payload);
                return role === 'browse'
                    ? value[0]
                    : role === 'inspect'
                      ? value
                      : value.items[0];
            };
            assert.equal(row.office.owner.label, 'AB');
            assert.ok(Object.isFrozen(read()));
            row.office.owner = { label: 'AB', ignored: [], alias: null };
            assert.deepEqual(read(), {
                ref: row.ref,
                owner: 'AB',
                alias: null,
                primary: 'AB',
            });
            delete row.office;
            assert.equal(read().owner, undefined);
            row.office = { owner: null };
            assert.equal(read().owner, null);
            row.office = { owner: { label: 'AB' } };
            assert.equal(read().alias, undefined);
            for (const office of [
                null,
                [],
                42,
                {},
                { owner: [] },
                { owner: {} },
                ...[null, 42, 'C', 'ZZ'].map((label) => ({ owner: { label } })),
            ]) {
                row.office = office;
                assert.throws(read, /office/);
            }
            delete row.office;
            delete row.main;
            assert.throws(read, /main/);
        }
    });

test('React : la façade efface les lignes si une feuille de la réponse suivante est invalide', async (t) => {
    const { Facade, query } = await renderedRead(t, compile(definition()));
    const { socle, calls } = fakeSocle();
    const facade = new Facade(socle);
    const payload = sampleResponse(query);
    facade.load(validInput(query));
    calls[0].resolve(json(payload));
    await settle();
    assert.equal(facade.getSnapshot().items[0].owner, 'AB');
    payload[0].office.owner.label = 42;
    facade.reload();
    calls[1].resolve(json(payload));
    await settle();
    assert.equal(facade.getSnapshot().state, 'error');
    assert.deepEqual(facade.getSnapshot().items, []);
});
