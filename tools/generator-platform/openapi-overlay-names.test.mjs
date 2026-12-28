// Exemples fictifs. Un nom choisi par l'auteur du contrat et une donnée
// d'exemple ne sont pas des mots-clés, même quand ils en portent l'écriture.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { inspectSchemaKeywords } from './core/schema-keywords.mjs';
import { enrichOpenApi, overlayJson } from './core/openapi-overlay.mjs';
import { encode, keys, refresh, sample } from './fixtures/openapi-overlay.mjs';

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

// Comme la CLI : les octets des trois sortes de fichiers sont relus.
async function enrich(f) {
    const bytes = encode(f.raw);
    const { document } = await enrichOpenApi(
        overlayJson(bytes),
        overlayJson(encode(f.overlay), 'data'),
        sha256(bytes),
        async (ref) => overlayJson(f.documents.get(ref.snapshot_uri), 'data')
    );
    return document;
}
// Même changement dans le brut et dans le témoin complété à la main.
function edited(edit) {
    const f = sample();
    for (const document of [f.raw, f.reference]) edit(document);
    refresh(f);
    return f;
}
// Le contrat est celui du parcours sans complément, sur le témoin.
async function sameContract(f) {
    const hash = sha256(encode(f.raw));
    const contract = compile(await enrich(f), hash);
    assert.deepEqual(contract, compile(f.reference, hash));
    return contract;
}
const fieldNames = (contract, id) =>
    contract.models.find((m) => m.id === id).fields.map(({ name }) => name);
// Le message entier est fixé. Il ne cite ni nom ni valeur du document.
const refused = (f, reason) =>
    assert.rejects(enrich(f), { message: 'OpenAPI Overlay: ' + reason });
const place = (node, path, value) => {
    for (const key of path.slice(0, -1)) node = node[key] ??= {};
    node[path.at(-1)] = value;
};
const text = { type: 'string', description: 'Texte' };
const auxiliary = ['components', 'schemas', 'Auxiliary'];
const operation = ['paths', '/readings', 'get'];
const media = [...operation, 'responses', '200', 'content', 'application/json'];

const reserved = [
    '$id',
    '$anchor',
    '$dynamicAnchor',
    '$dynamicRef',
    '$recursiveRef',
    '$schema',
    'operationRef',
    'externalValue',
    'mapping',
    'constructor',
    'prototype',
];
const names = reserved.filter((name) => !name.startsWith('$'));

for (const name of names) {
    test('foreign field and model named ' + name, async () => {
        const f = edited(({ components: { schemas } }) => {
            schemas.Auxiliary.properties[name] = text;
            schemas.Auxiliary.required.push(name);
            schemas[name] = { ...text, type: 'integer' };
            schemas.Auxiliary.properties.link = {
                $ref: '#/components/schemas/' + name,
                description: 'Lien',
            };
        });
        const contract = await sameContract(f);
        assert.ok(fieldNames(contract, 'auxiliary').includes(name));
    });

    test('enriched model with a field named ' + name, async () => {
        const f = edited(({ components: { schemas } }) => {
            schemas.Reading.properties[name] = text;
        });
        assert.deepEqual(
            fieldNames(await sameContract(f), 'reading'),
            [name, 'unit'].sort((a, b) => a.localeCompare(b))
        );
    });

    test('new component and field named ' + name, async () => {
        const f = sample('booking');
        const model = f.actions.at(-2).update.Booking;
        model.properties[name] = text;
        f.actions.at(-2).update = { [name]: model };
        f.actions.at(-1).update.$ref = '#/components/schemas/' + name;
        refresh(f);
        const contract = compile(await enrich(f), sha256(encode(f.raw)));
        const { model_id } = contract.operations[0].responses[0].body;
        assert.deepEqual(
            fieldNames(contract, model_id),
            [name, 'reference'].sort((a, b) => a.localeCompare(b))
        );
    });
}

// Chaque table de noms du profil : le nom passe, le schéma ou l'objet qu'il
// désigne reste contrôlé, et la position du refus donne son rang.
for (const [position, table] of [
    ['components schema 3', ['components', 'schemas']],
    ['components response 1', ['components', 'responses']],
    ['components parameter 1', ['components', 'parameters']],
    ['components example 1', ['components', 'examples']],
    ['components request body 1', ['components', 'requestBodies']],
    ['components header 1', ['components', 'headers']],
    ['components security scheme 1', ['components', 'securitySchemes']],
    ['components link 1', ['components', 'links']],
    ['components callback 1', ['components', 'callbacks']],
    ['components path item 1', ['components', 'pathItems']],
    ['components media type 1', ['components', 'mediaTypes']],
    ['components schema 1 field 2', [...auxiliary, 'properties']],
    ['components schema 1 pattern 1', [...auxiliary, 'patternProperties']],
    ['components schema 1 definition 1', [...auxiliary, '$defs']],
    ['components schema 1 definition 1', [...auxiliary, 'definitions']],
    ['components schema 1 dependency 1', [...auxiliary, 'dependentSchemas']],
    ['components schema 1 dependency 1', [...auxiliary, 'dependencies']],
    ['webhook 1', ['webhooks']],
    ['path 1 get callback 1', [...operation, 'callbacks']],
    [
        'path 1 get response 1 header 1',
        [...operation, 'responses', '200', 'headers'],
    ],
    [
        'path 1 get response 1 link 1',
        [...operation, 'responses', '200', 'links'],
    ],
    ['path 1 get response 1 media type 1 example 1', [...media, 'examples']],
    ['path 1 get response 1 media type 1 encoding 1', [...media, 'encoding']],
    [
        'path 1 get response 1 media type 1 itemSchema field 1',
        [...media, 'itemSchema', 'properties'],
    ],
    [
        'path 1 get requestBody media type 1',
        [...operation, 'requestBody', 'content'],
    ],
    ['path 1 operation 1', ['paths', '/readings', 'additionalOperations']],
    ['servers item 1 variable 1', ['servers', 0, 'variables']],
])
    test('names of ' + position + ' ' + table.at(-1), async () => {
        for (const name of names)
            await enrich(edited((raw) => place(raw, [...table, name], text)));
        for (const [value, reason] of [
            [{ $id: 'privateValue' }, 'keyword $id'],
            [
                { $ref: 'https://private.example' },
                'reference (local reference required)',
            ],
        ])
            await refused(
                edited((raw) => place(raw, [...table, 'mapping'], value)),
                'unsafe ' + reason + ' at ' + position
            );
    });

test('names without a schema: rights and required fields', async () => {
    for (const name of names)
        await enrich(
            edited((raw) => {
                raw.security = [{ [name]: ['privateScope'] }];
                raw.components.securitySchemes = {
                    Access: {
                        flows: { implicit: { scopes: { [name]: 'a' } } },
                    },
                };
                raw.components.schemas.Auxiliary.dependentRequired = {
                    [name]: ['label'],
                };
            })
        );
});

// Une donnée libre n'est jamais lue. Sa référence ne partage aucun modèle.
const hostile = {
    ...Object.fromEntries(reserved.map((name) => [name, { [name]: 1 }])),
    $ref: 'https://private.example/schema',
    list: [{ $ref: '#/components/schemas/Reading' }, { mapping: { a: 1 } }],
};
for (const path of [
    ...['default', 'example', 'const', 'x-note'].map((k) => [...auxiliary, k]),
    [...auxiliary, 'properties', 'label', 'default'],
    [...media, 'example'],
    [...media, 'examples', 'mapping', 'value'],
    [...media, 'x-note'],
    [...operation, 'x-note'],
    [...operation, 'responses', 'x-note'],
    [...operation, 'callbacks', 'a', 'x-note'],
    ['components', 'examples', 'mapping', 'value'],
    ['components', 'examples', 'mapping', 'dataValue'],
    ['components', 'parameters', 'mapping', 'example'],
    ['components', 'links', 'mapping', 'parameters'],
    ['components', 'links', 'mapping', 'requestBody'],
    ['components', 'callbacks', 'a', 'x-note'],
    ['components', 'x-note'],
    ['paths', 'x-note'],
    ['x-note'],
])
    test('data of ' + path.join(' '), async () => {
        const f = edited((raw) => place(raw, path, hostile));
        assert.deepEqual(await enrich(f), f.reference);
    });

function dataFixture(values) {
    return edited(({ components: { schemas }, paths }) => {
        Object.assign(schemas.Auxiliary, {
            example: hostile,
            examples: [hostile],
            default: hostile,
            const: hostile,
            'x-note': hostile,
        });
        Object.assign(schemas.Reading, { examples: [hostile] });
        schemas.Reading.properties.unit.example = hostile;
        schemas.Auxiliary.properties.list = {
            type: 'array',
            description: 'Liste',
            items: { type: 'string', enum: values },
        };
        const { get } = paths['/readings'];
        get.responses[200].content['application/json'].example = hostile;
        get.responses[404]['x-note'] = hostile;
    });
}

test('data keeps the contract of the common path', async () => {
    const contract = await sameContract(dataFixture(reserved));
    assert.deepEqual(fieldNames(contract, 'auxiliary'), ['label', 'list']);
    const model = contract.models.find((m) => m.id === 'auxiliary');
    assert.deepEqual(model.fields[1].allowed_values, reserved);
});

test('both paths reject an object in a string item enum', async () => {
    const f = dataFixture([hostile]);
    const hash = sha256(encode(f.raw));
    const path = '$.models[0].fields[1].allowed_values[0]';
    for (const document of [f.reference, await enrich(f)])
        assert.throws(() => compile(document, hash), {
            message: [
                'OpenAPI #: canonical projection rejected:',
                path + ': expected scalar value',
                path + ': value does not match string',
            ].join('\n'),
        });
});

// L'inverse : un nom qui s'écrit comme une donnée désigne un vrai schéma.
for (const name of [
    'default',
    'example',
    'examples',
    'enum',
    'const',
    'value',
    'x-note',
]) {
    test('schema under the name ' + name, async () => {
        for (const [table, position] of [
            [[...auxiliary, 'properties'], 'components schema 1 field 2'],
            [['components', 'schemas'], 'components schema 3'],
        ]) {
            await refused(
                edited((raw) => place(raw, [...table, name], { mapping: {} })),
                'unsafe keyword mapping at ' + position
            );
            // La référence y est comptée : le modèle visé devient partagé.
            const shared = edited((raw) =>
                place(raw, [...table, name], {
                    $ref: '#/components/schemas/Reading',
                })
            );
            await assert.rejects(
                enrich(shared),
                /expected one original target/
            );
        }
    });
}

// Chaque place où le parcours commun lit une référence compte un consommateur.
for (const path of [
    [...auxiliary, 'properties', 'other'],
    [...auxiliary, 'properties', 'other', 'items'],
    [...auxiliary, 'properties', 'other', 'items', 'items'],
    [...auxiliary, 'properties', 'other', 'anyOf', 0],
    [...auxiliary, 'oneOf', 0],
    ['components', 'schemas', 'Other', 'items'],
    ['components', 'parameters', 'Other', 'schema'],
    ['components', 'requestBodies', 'Other', 'content', 'a/b', 'schema'],
    ['components', 'responses', 'Other', 'content', 'a/b', 'schema'],
    ['paths', '/readings', 'parameters', 0, 'schema'],
    [...operation, 'parameters', 0, 'schema', 'items'],
    [...operation, 'requestBody', 'content', 'a/b', 'schema'],
    [...operation, 'responses', '404', 'content', 'a/b', 'schema'],
])
    test('counted reference: ' + path.join(' '), async () => {
        const f = edited((raw) => {
            let node = raw;
            for (const [i, key] of path.entries())
                node = node[key] ??= typeof path[i + 1] === 'number' ? [] : {};
            node.$ref = '#/components/schemas/Reading';
        });
        await assert.rejects(enrich(f), /expected one original target/);
    });

// L'autre parcours de schémas de l'atelier place les noms aux mêmes endroits.
test('same positions as the schema keyword reader', async () => {
    const noun = { type: 'string' };
    for (const [schema, errors] of [
        ...['properties', 'patternProperties', '$defs'].flatMap((table) => [
            [{ [table]: { mapping: noun } }, 0],
            [{ [table]: { a: { mapping: noun } } }, 1],
        ]),
        ...['items', 'propertyNames', 'additionalProperties'].flatMap((key) => [
            [{ [key]: noun }, 0],
            [{ [key]: { mapping: noun } }, 1],
        ]),
        ...['oneOf', 'allOf', 'anyOf'].map((key) => [
            { [key]: [noun, { mapping: noun }] },
            1,
        ]),
        ...['default', 'examples', 'const', 'enum'].map((key) => [
            { [key]: [{ mapping: noun }] },
            0,
        ]),
    ]) {
        assert.equal(inspectSchemaKeywords(schema).length, errors);
        const f = edited((raw) =>
            place(raw, ['components', 'schemas', 'Other'], schema)
        );
        if (errors) await assert.rejects(enrich(f), /unsafe keyword mapping/);
        else await enrich(f);
    }
});

test('response named default is a response', async () => {
    await refused(
        edited((raw) =>
            place(raw, [...operation, 'responses', 'default'], {
                description: 'Autre',
                content: { 'a/b': { schema: { $schema: 'privateValue' } } },
            })
        ),
        'unsafe keyword $schema at path 1 get response 3 media type 1 schema'
    );
});

for (const keyword of reserved)
    test('reserved keyword ' + keyword, async () => {
        for (const [path, position] of [
            [auxiliary, 'components schema 1'],
            [[...auxiliary, 'items'], 'components schema 1 items'],
            [operation, 'path 1 get'],
            [['components'], 'components'],
            [['components', 'links', 'mapping'], 'components link 1'],
            [[], 'document root'],
        ])
            await refused(
                edited((raw) => place(raw, [...path, keyword], 'privateValue')),
                'unsafe keyword ' + keyword + ' at ' + position
            );
    });

for (const [label, edit, reason] of [
    [
        'discriminator mapping',
        (schema) => {
            schema.discriminator = { propertyName: 'label', mapping: {} };
        },
        'unsafe keyword mapping at components schema 1 discriminator',
    ],
    [
        'example outside the document',
        (_, raw) => {
            raw.components.examples = { privateName: { externalValue: 'a' } };
        },
        'unsafe keyword externalValue at components example 1',
    ],
    [
        'nested schemas',
        (schema) => {
            schema.properties.label.items = { allOf: [{}, { $anchor: 'a' }] };
        },
        'unsafe keyword $anchor at components schema 1 field 1 items allOf item 2',
    ],
    [
        'parameter schema',
        (_, { paths }) => {
            paths['/readings'].get.parameters = [{}, { schema: { $id: 'a' } }];
        },
        'unsafe keyword $id at path 1 get parameters item 2 schema',
    ],
    [
        'unknown keyword',
        (schema) => {
            schema.privateKey = { $id: 'a' };
        },
        'unsafe keyword $id at components schema 1 entry 6',
    ],
    [
        'unknown keyword named like an inherited method',
        (schema) => {
            schema.toString = { $id: 'a' };
        },
        'unsafe keyword $id at components schema 1 entry 6',
    ],
    [
        'integer name counts first',
        (_, { components: { schemas } }) => {
            schemas[404] = { $id: 'a' };
        },
        'unsafe keyword $id at components schema 1',
    ],
    [
        'distant reference',
        (schema) => {
            schema.properties.privateName = { $ref: 'https://private.example' };
        },
        'unsafe reference (local reference required) at components schema 1 field 2',
    ],
    [
        'reference that is not a text',
        (schema) => {
            schema.$ref = { type: 'string' };
        },
        'unsafe reference (local reference required) at components schema 1',
    ],
    [
        'text',
        (schema) => {
            schema.description = 'private\ud83d';
        },
        'unsafe unicode at components schema 1 description',
    ],
    [
        'name',
        (schema) => {
            schema.properties['private\ud83d'] = text;
        },
        'unsafe unicode in name at components schema 1 field 2',
    ],
    [
        'number',
        (schema) => {
            schema.properties.label.maximum = 2 ** 60;
        },
        'unsafe number at components schema 1 field 1 maximum',
    ],
])
    test('position of a refusal: ' + label, async () => {
        const f = sample();
        edit(f.schemas.Auxiliary, f.raw);
        refresh(f);
        await refused(f, reason);
    });

// Le parcours commun lit aussi ce champ comme un nom, puis refuse le nom.
test('field named like a reference', async () => {
    const f = edited(({ components: { schemas } }) => {
        schemas.Auxiliary.properties.$ref = text;
    });
    const document = await enrich(f);
    const hash = 'a'.repeat(64);
    let common;
    assert.throws(
        () => compile(f.reference, hash),
        (error) => {
            common = error.message;
            return /fields\[0\]\.name: does not match/.test(common);
        }
    );
    assert.throws(() => compile(document, hash), { message: common });
});

test('no name can change a prototype', async () => {
    const before = Reflect.ownKeys(Object.prototype);
    const own = (value) => ({ ['__proto__']: value });
    const payload = { constructor: { prototype: { polluted: true } } };
    await sameContract(
        edited(({ components: { schemas } }) => {
            schemas.Auxiliary.example = payload;
            schemas.Auxiliary.properties.constructor = {
                ...text,
                default: payload,
            };
        })
    );
    for (const [edit, position] of [
        [
            (schema) => Object.assign(schema, { example: own(payload) }),
            'components schema 1 example entry 1',
        ],
        [
            (schema) => {
                schema.properties = { a: text, ...own(text) };
            },
            'components schema 1 field 2',
        ],
        [
            (_, raw) => {
                raw.components.schemas = {
                    ...own(text),
                    ...raw.components.schemas,
                };
            },
            'components schema 1',
        ],
        [
            (_, raw) => {
                raw.components.examples = own({ value: 1 });
            },
            'components example 1',
        ],
    ]) {
        const f = sample();
        edit(f.schemas.Auxiliary, f.raw);
        refresh(f);
        await refused(f, 'unsafe name __proto__ at ' + position);
        // Sans relecture d'octets, le moteur garde le même refus.
        await assert.rejects(
            enrichOpenApi(f.raw, f.overlay, sha256(encode(f.raw)), () => {
                throw new Error('unread');
            }),
            { message: 'OpenAPI Overlay: unsafe name __proto__ at ' + position }
        );
    }
    const added = sample('booking');
    added.actions.at(-2).update = own(added.actions.at(-2).update.Booking);
    refresh(added);
    await refused(
        added,
        'unsafe name __proto__ at entry 4 item 3 entry 2 entry 1'
    );
    await assert.rejects(
        enrichOpenApi(
            added.raw,
            added.overlay,
            sha256(encode(added.raw)),
            async (ref) => JSON.parse(added.documents.get(ref.snapshot_uri))
        ),
        /action 3: .*one new schema required/
    );
    const f = sample();
    const { snapshot_uri } = f.actions.at(-1)[keys.provenance];
    f.documents.set(
        snapshot_uri,
        encode({ ...own(1), ...JSON.parse(f.documents.get(snapshot_uri)) })
    );
    f.actions.at(-1)[keys.provenance].sha256 = 'a'.repeat(64);
    await assert.rejects(enrich(f), {
        message:
            'OpenAPI Overlay action 3: OpenAPI Overlay: ' +
            'unsafe name __proto__ at entry 1',
    });
    assert.deepEqual(Reflect.ownKeys(Object.prototype), before);
    assert.equal({}.polluted, undefined);
});

// Le complément et une pièce ne sont pas des schémas. Leur forme est fixée.
test('annotation and evidence keys are data', async () => {
    const f = sample('booking');
    f.actions.at(-2).update.Booking.example = hostile;
    refresh(f);
    assert.deepEqual(
        (await enrich(f)).components.schemas.Booking.example,
        hostile
    );
    const g = sample();
    const { snapshot_uri } = g.actions.at(-1)[keys.provenance];
    const piece = JSON.parse(g.documents.get(snapshot_uri));
    g.documents.set(snapshot_uri, encode({ ...piece, mapping: 1 }));
    refresh(g);
    await assert.rejects(enrich(g), {
        message: 'OpenAPI Overlay action 3: OpenAPI Overlay: evidence level',
    });
});
