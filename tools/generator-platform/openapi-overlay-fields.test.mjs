import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { checkProjection } from './core/openapi-overlay-targets.mjs';
import { enrichOpenApi, overlayJson } from './core/openapi-overlay.mjs';
import { sample, keys, encode, refresh } from './fixtures/openapi-overlay.mjs';

const backendContractSchema = JSON.parse(
    await readFile(
        new URL('./schemas/backend-contract.schema.json', import.meta.url)
    )
);

const compile = (document, snapshotSha256) =>
    compileOpenApiBackendContract({
        document,
        snapshotUri: 'descriptions/openapi.json',
        snapshotSha256,
        backendContractSchema,
    });

// Compléter, projeter puis comparer comme la publication. Rend les champs du
// modèle visé, sans les propriétés communes à tous les champs.
async function fieldsOf(f) {
    const snapshotSha256 = sha256(encode(f.raw));
    const { document, target } = await enrichOpenApi(
        f.raw,
        f.overlay,
        snapshotSha256,
        async (ref) => overlayJson(f.documents.get(ref.snapshot_uri))
    );
    const contract = compile(document, snapshotSha256);
    checkProjection(contract, target);
    const { fields } = contract.models.find(
        (m) => m.id === f.name.toLowerCase()
    );
    return Object.fromEntries(
        fields.map(({ name, description, required, evidence, ...rest }) => {
            assert.ok(description && evidence.length === 1);
            assert.equal(required, f.required.includes(name), name);
            return [name, rest];
        })
    );
}
function reading(edit) {
    const f = sample();
    edit(f.schemas.Reading, f);
    f.required = ['unit'];
    refresh(f);
    return f;
}
const withNeighbor = (schema) =>
    reading(({ properties }) => {
        properties.privateScale =
            typeof schema === 'object'
                ? { description: 'privateText', ...schema }
                : schema;
    });
const withTarget = (schema, update = { minLength: 1 }) =>
    reading(({ properties }, { actions }) => {
        properties.unit = { description: 'Indicateur', ...schema };
        actions.at(-1).update = update;
    });
function booking(edit) {
    const f = sample('booking');
    edit(f.actions.at(-2).update.Booking);
    f.required = ['reference'];
    refresh(f);
    return f;
}
const refused = (f, action, reason) =>
    assert.rejects(fieldsOf(f), {
        message:
            'OpenAPI Overlay action ' + action + ': OpenAPI Overlay: ' + reason,
    });

const text = { kind: 'primitive', name: 'string' };
const integer = { kind: 'primitive', name: 'integer' };
const auxiliary = { kind: 'model', model_id: 'auxiliary' };
const ref = { $ref: '#/components/schemas/Auxiliary' };
const plain = { type: text, nullable: false };
const orNull = { type: text, nullable: true };

const annotations = [
    ['title', 'Titre'],
    ['default', 'a'],
    ['example', 'a'],
    ['examples', ['a']],
    ['deprecated', true],
    ['readOnly', true],
    ['$comment', 'Note'],
    ['x-note', { a: 1 }],
];

for (const [label, schema, expected] of [
    ['string', { type: 'string' }, plain],
    [
        'bounded string',
        { type: 'string', minLength: 2, maxLength: 4, pattern: '^a' },
        {
            ...plain,
            constraints: { min_length: 2, max_length: 4, pattern: '^a' },
        },
    ],
    [
        'integer',
        { type: 'integer', minimum: -3, maximum: 7 },
        {
            type: { kind: 'primitive', name: 'integer' },
            nullable: false,
            constraints: { minimum: -3, maximum: 7 },
        },
    ],
    [
        'number',
        { type: 'number', minimum: 0.5, maximum: 1.5 },
        {
            type: { kind: 'primitive', name: 'number' },
            nullable: false,
            constraints: { minimum: 0.5, maximum: 1.5 },
        },
    ],
    [
        'boolean',
        { type: 'boolean' },
        { type: { kind: 'primitive', name: 'boolean' }, nullable: false },
    ],
    [
        'format date',
        { type: 'string', format: 'date' },
        { type: { kind: 'primitive', name: 'date' }, nullable: false },
    ],
    [
        'format date-time',
        { type: 'string', format: 'date-time' },
        { type: { kind: 'primitive', name: 'datetime' }, nullable: false },
    ],
    [
        'format uuid',
        { type: 'string', format: 'uuid' },
        { type: { kind: 'primitive', name: 'uuid' }, nullable: false },
    ],
    [
        'enum',
        { type: 'string', enum: ['a', 'b'] },
        { ...plain, allowed_values: ['a', 'b'] },
    ],
    [
        'array',
        {
            type: 'array',
            items: { type: 'string', description: 'Élément' },
            minItems: 1,
            maxItems: 3,
        },
        {
            type: { kind: 'array', items: text },
            nullable: false,
            constraints: { min_items: 1, max_items: 3 },
        },
    ],
    [
        'nullable array',
        { type: 'array', items: { type: 'integer' }, nullable: true },
        { type: { kind: 'array', items: integer }, nullable: true },
    ],
    [
        'array of dates',
        { type: 'array', items: { type: ['string'], format: 'date' } },
        {
            type: {
                kind: 'array',
                items: { kind: 'primitive', name: 'date' },
            },
            nullable: false,
        },
    ],
    [
        'array of references',
        { type: 'array', items: { ...ref, title: 'Titre' } },
        { type: { kind: 'array', items: auxiliary }, nullable: false },
    ],
    [
        'array of arrays',
        { type: 'array', items: { type: 'array', items: { type: 'integer' } } },
        {
            type: { kind: 'array', items: { kind: 'array', items: integer } },
            nullable: false,
        },
    ],
    ['reference', ref, { type: auxiliary, nullable: false }],
    ['nullable', { type: 'string', nullable: true }, orNull],
    ['nullable false', { type: 'string', nullable: false }, plain],
    ['type list', { type: ['string'] }, plain],
    ['type list with null', { type: ['string', 'null'] }, orNull],
    [
        'type list with null first',
        { type: ['null', 'integer'], minimum: 0 },
        { type: integer, nullable: true, constraints: { minimum: 0 } },
    ],
    [
        'anyOf with null',
        {
            anyOf: [{ type: 'string', maxLength: 4 }, { type: 'null' }],
            title: 'Titre',
        },
        { ...orNull, constraints: { max_length: 4 } },
    ],
    [
        'oneOf with null',
        { oneOf: [{ enum: [null] }, { type: 'string' }] },
        orNull,
    ],
    [
        'reference or null',
        { anyOf: [ref, { type: 'null' }] },
        { type: auxiliary, nullable: true },
    ],
    [
        'enum with excluded null',
        { type: 'string', enum: ['a', null] },
        { ...plain, allowed_values: ['a'] },
    ],
    [
        'nullable enum with null',
        { type: ['string', 'null'], enum: ['a', null] },
        { ...orNull, allowed_values: ['a'] },
    ],
    [
        'enum branch or null',
        { anyOf: [{ type: 'string', enum: ['a'] }, { type: 'null' }] },
        { ...orNull, allowed_values: ['a'] },
    ],
    [
        'null only',
        { type: 'null' },
        { type: { kind: 'primitive', name: 'null' }, nullable: true },
    ],
    ...annotations.map(([key, value]) => [
        'annotation ' + key,
        { type: 'string', [key]: value },
        plain,
    ]),
])
    test('neighbor accepted: ' + label, async () => {
        assert.deepEqual(await fieldsOf(withNeighbor(schema)), {
            privateScale: expected,
            unit: { ...plain, constraints: { min_length: 1 } },
        });
    });

for (const [label, schema, update, expected] of [
    [
        'type list with null',
        { type: ['string', 'null'] },
        { minLength: 1 },
        { ...orNull, constraints: { min_length: 1 } },
    ],
    [
        'nullable',
        { type: 'string', nullable: true },
        { maxLength: 9 },
        { ...orNull, constraints: { max_length: 9 } },
    ],
    [
        'type list',
        { type: ['integer'] },
        { minimum: -2 },
        { type: integer, nullable: false, constraints: { minimum: -2 } },
    ],
    [
        'integer',
        { type: 'integer', minimum: 1 },
        { maximum: 5 },
        {
            type: integer,
            nullable: false,
            constraints: { minimum: 1, maximum: 5 },
        },
    ],
    ...annotations.map(([key, value]) => [
        'annotation ' + key,
        { type: 'string', [key]: value },
        { minLength: 1 },
        { ...plain, constraints: { min_length: 1 } },
    ]),
])
    test('enriched field accepted: ' + label, async () => {
        assert.deepEqual(await fieldsOf(withTarget(schema, update)), {
            unit: expected,
        });
    });

for (const [label, extra] of [
    ['type list', { type: ['object'] }],
    ['nullable false', { nullable: false }],
    ...annotations.map(([key, value]) => [
        'annotation ' + key,
        { [key]: value },
    ]),
])
    test('model accepted: ' + label, async () => {
        assert.deepEqual(
            await fieldsOf(reading((model) => Object.assign(model, extra))),
            { unit: { ...plain, constraints: { min_length: 1 } } }
        );
        assert.deepEqual(
            await fieldsOf(booking((model) => Object.assign(model, extra))),
            { reference: plain }
        );
    });

for (const [label, schema, expected] of [
    ['type list', { type: ['integer'] }, { type: integer, nullable: false }],
    ['type list with null', { type: ['string', 'null'] }, orNull],
    ['nullable', { type: 'string', nullable: true }, orNull],
    ['union', { anyOf: [{ type: 'string' }, { type: 'null' }] }, orNull],
    ['annotation', { type: 'string', title: 'Titre' }, plain],
])
    test('new component field accepted: ' + label, async () => {
        const f = booking(({ properties }) => {
            properties.reference = { description: 'Référence', ...schema };
        });
        assert.deepEqual(await fieldsOf(f), { reference: expected });
    });

// Un modèle neuf se limite à des champs simples. Chaque mot-clé que le modèle
// existant admet en plus est refusé ici, un par un.
for (const [keyword, schema] of [
    ['minLength', { type: 'string', minLength: 1 }],
    ['maxLength', { type: 'string', maxLength: 9 }],
    ['pattern', { type: 'string', pattern: '^privateValue$' }],
    ['enum', { type: 'string', enum: ['privateValue'] }],
    ['minimum', { type: 'integer', minimum: 1 }],
    ['maximum', { type: 'number', maximum: 9 }],
    ['items', { type: 'array', items: { type: 'string' } }],
    ['minItems', { type: 'array', minItems: 1 }],
    ['maxItems', { type: 'array', maxItems: 9 }],
    ['$ref', ref],
])
    test('new component field refused: ' + keyword, async () => {
        await refused(
            booking(({ properties }) => {
                properties.privateScale = {
                    description: 'privateText',
                    ...schema,
                };
            }),
            3,
            'unsupported component field 2 constraint: ' + keyword
        );
    });

// Une seule contrainte non projetée suffit. Le rang remplace le nom.
for (const [label, schema, reason] of [
    ['const', { type: 'string', const: 'privateValue' }, 'constraint: const'],
    [
        'minProperties',
        { ...ref, minProperties: 1 },
        'constraint: minProperties',
    ],
    ['allOf', { type: 'string', allOf: [{}] }, 'constraint: allOf'],
    ['not', { type: 'string', not: {} }, 'constraint: not'],
    ['writeOnly', { type: 'string', writeOnly: true }, 'constraint: writeOnly'],
    [
        'unknown',
        { type: 'string', privateKey: 1 },
        'constraint: unknown keyword',
    ],
    [
        'near extension',
        { type: 'string', xprivate: 1 },
        'constraint: unknown keyword',
    ],
    [
        'uniqueItems',
        { type: 'array', items: { type: 'string' }, uniqueItems: true },
        'constraint: uniqueItems',
    ],
    ['format email', { type: 'string', format: 'email' }, 'format'],
    ['format binary', { type: 'string', format: 'binary' }, 'format'],
    ['format int64', { type: 'integer', format: 'int64' }, 'format'],
    ['several types', { type: ['string', 'integer'] }, 'type'],
    ['several types and null', { type: ['string', 'integer', 'null'] }, 'type'],
    ['empty type list', { type: [] }, 'type'],
    ['free object', { type: 'object' }, 'type'],
    ['null with extension', { type: 'null', 'x-note': 1 }, 'type'],
    [
        'union of types',
        { anyOf: [{ type: 'string' }, { type: 'integer' }] },
        'constraint: anyOf',
    ],
    [
        'union of three',
        { oneOf: [{ type: 'string' }, { type: 'integer' }, { type: 'null' }] },
        'constraint: oneOf',
    ],
    [
        'constrained union',
        { anyOf: [{ type: 'string' }, { type: 'null' }], minLength: 1 },
        'constraint: anyOf',
    ],
    [
        'union with extension',
        { anyOf: [{ type: 'string' }, { type: 'null' }], 'x-note': 1 },
        'constraint: anyOf',
    ],
    [
        'union with const',
        {
            anyOf: [
                { type: 'string', const: 'privateValue' },
                { type: 'null' },
            ],
        },
        'constraint: const',
    ],
    ['null and foreign enum', { type: 'null', enum: ['privateValue'] }, 'enum'],
    ['nullable reference', { ...ref, nullable: true }, 'nullable'],
    ['nullable text', { type: 'string', nullable: 'true' }, 'nullable'],
    [
        'contradictory nullable',
        { type: ['string'], nullable: true },
        'nullable',
    ],
    [
        'nullable enum without null',
        { type: ['string', 'null'], enum: ['privateValue'] },
        'enum',
    ],
    ['enum of null', { type: 'string', nullable: true, enum: [null] }, 'enum'],
    ...[
        ['minLength', { minLength: 2 }],
        ['maxLength', { maxLength: 2 }],
        ['pattern', { pattern: '^privateValue$' }],
        ['enum', { enum: ['privateValue'] }],
        ['const', { const: 'privateValue' }],
        ['minimum', { type: 'integer', minimum: 1 }],
        ['maximum', { type: 'integer', maximum: 1 }],
        ['minItems', { type: 'array', items: { type: 'string' }, minItems: 1 }],
        ['maxItems', { type: 'array', items: { type: 'string' }, maxItems: 1 }],
    ].map(([key, items]) => [
        'items ' + key,
        { type: 'array', items: { type: 'string', ...items } },
        'items constraint: ' + key,
    ]),
    [
        'items format',
        { type: 'array', items: { type: 'string', format: 'email' } },
        'items format',
    ],
    [
        'nullable items',
        { type: 'array', items: { type: 'string', nullable: true } },
        'items nullable',
    ],
    [
        'items or null',
        { type: 'array', items: { type: ['string', 'null'] } },
        'items nullable',
    ],
    [
        'union items',
        {
            type: 'array',
            items: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
        'items nullable',
    ],
])
    test('neighbor refused: ' + label, async () => {
        await refused(withNeighbor(schema), 3, 'unsupported field 2 ' + reason);
    });

test('field refusals give the rank, never the name', async () => {
    const f = reading(({ properties }) => {
        properties.privateScale = {
            type: 'string',
            description: 'privateText',
        };
        properties.privateLast = { type: 'string', const: 'privateValue' };
    });
    await refused(f, 3, 'unsupported field 3 constraint: const');
    for (const schema of [{ description: ' ' }, { description: 1 }])
        await refused(
            withNeighbor({ type: 'string', ...schema }),
            3,
            'field 2 description required'
        );
    for (const limits of [
        { type: 'string', minLength: 3, maxLength: 2 },
        { type: 'integer', minimum: 3, maximum: 2 },
        { type: 'array', items: ref, minItems: 3, maxItems: 2 },
    ])
        await refused(withNeighbor(limits), 3, 'field 2 contradictory limits');
    await refused(withNeighbor(true), 3, 'expected field 2');
    await refused(
        withNeighbor({ $ref: '#/components/responses/Private' }),
        3,
        'unsupported field 2 reference'
    );
    await refused(
        withNeighbor({ $ref: '#/components/schemas/_' }),
        3,
        'no canonical id from field 2 reference'
    );
    await refused(
        booking(({ properties }) => {
            properties.privateScale = {
                type: 'string',
                description: 'privateText',
                format: 'date',
            };
        }),
        3,
        'unsupported component field 2 constraint: format'
    );
});

test('enriched field refusals', async () => {
    for (const [schema, update, reason] of [
        [{ type: 'string', const: 'a' }, undefined, ' constraint: const'],
        [{ type: ['string', 'integer'] }, undefined, ' type'],
        // La borne voisine de l’union serait refusée par le parcours commun.
        [
            { anyOf: [{ type: 'string' }, { type: 'null' }] },
            undefined,
            ' constraint: anyOf',
        ],
        [{ type: 'string', enum: ['a'] }, undefined, ' constraints'],
        [{ type: ['string', 'null'], pattern: 'a' }, undefined, ' constraints'],
    ])
        await refused(
            withTarget(schema, update),
            3,
            'unsupported field 1' + reason
        );
    await refused(
        withTarget({ type: ['string', 'null'] }, { minimum: 1 }),
        3,
        'field 1 constraint type'
    );
});

// Ces refus suivent le parcours sans complément. S'il les admet un jour, ce
// test échoue et la liste du complément est à élargir.
test('the common path refuses the same writings', () => {
    const orNullUnion = { anyOf: [{ type: 'string' }, { type: 'null' }] };
    for (const [schema, reason] of [
        [{ type: 'string', format: 'binary' }, /CONTRACT_BINARY_IN_JSON/],
        [{ ...orNullUnion, minLength: 1 }, /anyOf is not representable/],
        [{ ...orNullUnion, 'x-note': 1 }, /anyOf is not representable/],
    ]) {
        const { reference } = sample();
        reference.components.schemas.Reading.properties.unit = {
            description: 'Indicateur',
            ...schema,
        };
        assert.throws(() => compile(reference, 'a'.repeat(64)), reason);
    }
});

test('nullable model refusals', async () => {
    for (const [extra, reason] of [
        [{ type: ['object', 'null'] }, 'nullable'],
        [{ nullable: true }, 'nullable'],
        [{ writeOnly: true }, 'constraint: writeOnly'],
        [{ privateKey: 1 }, 'constraint: unknown keyword'],
    ])
        for (const make of [reading, booking])
            await refused(
                make((model) => Object.assign(model, extra)),
                3,
                'unsupported non-null object ' + reason
            );
});

test('unreadable evidence keeps its cause', async () => {
    for (const bytes of [
        '{"privateKey": ',
        '{"privateKey":1,"privateKey":2}',
    ]) {
        const f = reading(() => undefined);
        const { snapshot_uri } = f.actions.at(-1)[keys.provenance];
        f.documents.set(snapshot_uri, Buffer.from(bytes));
        await refused(f, 3, 'invalid, unsafe or ambiguous JSON');
    }
    // La cause détaillée reste sur l'erreur interne, hors du message.
    assert.throws(
        () => overlayJson(Buffer.from('{"privateKey": ')),
        ({ message, cause }) =>
            message === 'OpenAPI Overlay: invalid, unsafe or ambiguous JSON' &&
            cause instanceof SyntaxError
    );
});

test('foreign schema name without canonical id', async () => {
    for (const make of [reading, booking]) {
        const f = make(() => undefined);
        f.schemas['_9'] = { type: 'string', description: 'Autre' };
        refresh(f);
        await refused(
            f,
            3,
            'no canonical id from schema ' + (make === reading ? 3 : 2)
        );
    }
});

for (const [kind, removed, rank] of [
    ['parcel', 0, 1],
    ['parcel', 1, 2],
    ['parcel', 2, 3],
    ['reading', 1, 2],
    ['booking', 1, 2],
])
    test('missing action ' + rank + ' in ' + kind, async () => {
        const f = sample(kind);
        f.actions.splice(removed, 1);
        refresh(f);
        await refused(f, rank, 'unexpected target or order');
    });
