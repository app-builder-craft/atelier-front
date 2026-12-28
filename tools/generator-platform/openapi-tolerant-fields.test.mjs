// Un champ de réponse dont le type ne se représente pas est laissé de côté ;
// le même champ envoyé garde son refus.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readTolerantOpenApi } from './adapters/openapi-tolerant-adapter.mjs';
import {
    imperfectDocument,
    json,
    operation,
} from './fixtures/openapi-imperfect-document.mjs';

const schema = JSON.parse(
    await readFile(
        new URL('./schemas/backend-contract.schema.json', import.meta.url)
    )
);
const read = (document) =>
    readTolerantOpenApi({
        document,
        snapshotUri: 'descriptions/openapi.json',
        snapshotSha256: 'a'.repeat(64),
        backendContractSchema: schema,
    });
const ref = (name) => ({ $ref: '#/components/schemas/' + name });
const PROBE = '#/components/schemas/Holder/properties/probe';
const posted = (id, sent) =>
    sent
        ? operation(
              id,
              { type: 'object' },
              { requestBody: { content: json(ref('Holder')) } }
          )
        : operation(id, ref('Holder'));

// Un seul champ à éprouver, lu par une réponse ou envoyé par un corps.
function probe(field, { sent = false } = {}) {
    const document = imperfectDocument();
    document.components.schemas = {
        Holder: {
            type: 'object',
            properties: { probe: field },
            required: ['probe'],
        },
    };
    document.paths = { '/probe': { post: posted('probe', sent) } };
    return document;
}
const excludedBy = (document) => {
    const { contract, reading } = read(document);
    assert.equal(contract, undefined);
    return reading.excluded;
};

// Un champ illisible à côté d'un champ lisible, dans une réponse ou un corps.
const beside = (field, schemas = {}, options = {}) => {
    const document = probe(field, options);
    document.components.schemas.Holder.properties.kept = { type: 'string' };
    document.components.schemas.Holder.required.push('kept');
    Object.assign(document.components.schemas, schemas);
    return document;
};
const mixed = { oneOf: [{ type: 'string' }, { type: 'integer' }] };
const unreadable = [
    ['sans type', {}],
    ['à deux types', { type: ['object', 'string'] }],
    ['à union', mixed],
    ['composé', { allOf: [{ type: 'object' }] }],
    ['liste sans type', { type: 'array', items: {} }],
    ['carte sans type', { type: 'object', additionalProperties: mixed }],
    ['cité', ref('Shape'), { Shape: mixed }],
    [
        'objet sans rien de lisible',
        { type: 'object', properties: { a: {}, b: mixed } },
    ],
    [
        'liste de modèles sans rien de lisible',
        { type: 'array', items: ref('Shape') },
        { Shape: { type: 'object', properties: { a: {} } } },
    ],
    [
        'objet qui cite deux fois le même modèle illisible',
        { type: 'object', properties: { a: ref('Shape'), b: ref('Shape') } },
        { Shape: mixed },
    ],
];
for (const [name, field, schemas] of unreadable) {
    test('une réponse se lit sans son champ illisible : ' + name, () => {
        const { contract, reading } = read(beside(field, schemas));
        const holder = contract.models.find(({ id }) => id === 'holder');
        assert.deepEqual(
            holder.fields.map((entry) => [entry.name, entry.required]),
            [['kept', true]]
        );
        assert.deepEqual(reading.rules['unread-field'], [PROBE]);
        assert.deepEqual(reading.excluded, []);
        assert.equal(reading.ignored_keywords.required, undefined);
    });
    test('une requête garde son refus pour ce champ : ' + name, () => {
        const [found, ...others] = excludedBy(
            beside(field, schemas, { sent: true })
        );
        assert.deepEqual(others, []);
        assert.match(
            found.reason,
            /unsupported primitive|exactly one non-null|without loss/
        );
        assert.ok(
            found.at.startsWith(schemas ? '#/components/schemas/' : PROBE)
        );
    });
}

test('un modèle commun se lit dans la réponse et se refuse dans la requête', () => {
    const document = beside({});
    document.paths['/sent'] = { post: posted('sent', true) };
    const { contract, reading } = read(document);
    assert.deepEqual(
        contract.operations.map(({ path }) => path),
        ['/probe']
    );
    assert.deepEqual(
        reading.excluded.map(({ operation, at }) => [operation, at]),
        [['POST /sent', PROBE]]
    );
});

test('un formulaire annonce la valeur nulle que l’application n’enverra pas', () => {
    const at = '#/components/schemas/Holder/properties/';
    const document = probe({ type: ['integer', 'null'] }, { sent: true });
    const { requestBody } = document.paths['/probe'].post;
    const { schema: cited } = requestBody.content['application/json'];
    const { operations, rules } = read(document).reading;
    assert.equal(operations.compiled, 1);
    assert.equal(rules['null-not-sent'], undefined);
    const { properties } = document.components.schemas.Holder;
    properties.file = { type: 'string', format: 'binary' };
    requestBody.content = { 'multipart/form-data': { schema: cited } };
    assert.deepEqual(read(document).reading.rules['null-not-sent'], [
        at + 'probe',
    ]);
    const inline = structuredClone(document.components.schemas.Holder);
    requestBody.content['multipart/form-data'].schema = inline;
    assert.deepEqual(read(document).reading.rules['null-not-sent'], [
        '#/paths//probe/post/requestBody/content/multipart/form-data/schema/properties/probe',
    ]);
});

test('une réponse dont rien ne se lit reste exclue', () => {
    for (const document of [
        probe({}),
        // Le champ laissé de côté passerait pour une valeur de la carte.
        (() => {
            const open = beside({});
            open.components.schemas.Holder.additionalProperties = {
                type: 'string',
            };
            return open;
        })(),
    ])
        assert.deepEqual(excludedBy(document), [
            {
                operation: 'POST /probe',
                at: PROBE,
                reason: 'unsupported primitive schema type undefined',
            },
        ]);
});

test('un modèle qui se cite lui-même reste lisible, une référence perdue non', () => {
    const child = { child: { type: 'array', items: ref('Tree') } };
    const tree = { Tree: { type: 'object', properties: child } };
    for (const document of [beside(ref('Holder')), beside(ref('Tree'), tree)])
        assert.equal(read(document).reading.rules['unread-field'], undefined);
    const [lost] = excludedBy(beside(ref('Nowhere')));
    assert.match(lost.reason, /unresolved schema Nowhere/);
});

test('un formulaire résout une énumération référencée comme sur place', () => {
    for (const nullable of [false, true]) {
        const choice = { type: 'string', enum: ['small', 'large'] };
        const field = (value) =>
            nullable ? { anyOf: [value, { type: 'null' }] } : value;
        const document = probe(field(ref('Choice')), { sent: true });
        const { Holder } = document.components.schemas;
        document.components.schemas.Choice = choice;
        Holder.properties.file = { type: 'string', format: 'binary' };
        const { requestBody } = document.paths['/probe'].post;
        for (const schema of [ref('Holder'), Holder]) {
            requestBody.content = { 'multipart/form-data': { schema } };
            const { contract, reading } = read(document);
            assert.equal(reading.operations.compiled, 1);
            const model = contract.models.find(
                (m) => m.id === contract.operations[0].request.body.model_id
            );
            const value = model.fields.find((f) => f.name === 'probe');
            assert.deepEqual(value.type, { kind: 'primitive', name: 'string' });
            assert.deepEqual(value.allowed_values, choice.enum);
            assert.equal(value.nullable, nullable);
            assert.equal(Boolean(reading.rules['null-not-sent']), nullable);
        }
    }
});
