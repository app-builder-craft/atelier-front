import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { admitsNull } from './adapters/openapi-null.mjs';
import {
    compileTolerantOpenApi,
    contractReading,
    readingSummary,
    readTolerantOpenApi,
} from './adapters/openapi-tolerant-adapter.mjs';
import { SIGNATURE } from './core/atelier-signature.mjs';
import {
    answer,
    imperfectDocument,
    json,
    operation,
} from './fixtures/openapi-imperfect-document.mjs';

const schema = JSON.parse(
    await readFile(
        new URL('./schemas/backend-contract.schema.json', import.meta.url)
    )
);
const ABSENT = 'Sans description dans la source : ';
const options = (document) => ({
    document,
    snapshotUri: 'descriptions/openapi.json',
    snapshotSha256: 'a'.repeat(64),
    backendContractSchema: schema,
});
const read = (document) => compileTolerantOpenApi(options(document));
const strict = (document) => compileOpenApiBackendContract(options(document));
const modelOf = ({ contract }, id) =>
    contract.models.find((model) => model.id === id);
const fieldOf = (model, name) =>
    model.fields.find((field) => field.name === name);
const string = { type: 'array', items: { kind: 'primitive', name: 'string' } };
const ref = (name) => ({ $ref: '#/components/schemas/' + name });

// Un seul champ à éprouver, lu par une réponse ou envoyé par un corps.
function probe(field, { openapi, sent = false, required = false } = {}) {
    const document = imperfectDocument(openapi);
    document.components.schemas = {
        Holder: {
            type: 'object',
            properties: { probe: field },
            ...(required ? { required: ['probe'] } : {}),
        },
    };
    document.paths = {
        '/probe': {
            post: sent
                ? operation(
                      'probe',
                      { type: 'object' },
                      { requestBody: { content: json(ref('Holder')) } }
                  )
                : operation('probe', ref('Holder')),
        },
    };
    return document;
}
const HOLDER = '#/components/schemas/Holder';
const PROBE = HOLDER + '/properties/probe';
const excludedBy = (document) => {
    const { contract, reading } = readTolerantOpenApi(options(document));
    assert.equal(contract, undefined);
    assert.equal(reading.operations.compiled, 0);
    return reading.excluded;
};

test('an imperfect export is refused strictly and read with every tolerance announced', () => {
    const document = imperfectDocument();
    const before = structuredClone(document);
    assert.throws(() => strict(document), /non-empty text is required/);
    const { contract, reading } = read(document);
    assert.deepEqual(document, before);
    assert.deepEqual(reading.operations, {
        declared: 3,
        compiled: 3,
        excluded: 0,
    });
    assert.deepEqual(reading.excluded, []);
    const station = '#/components/schemas/Station';
    const place = station + '/properties/place';
    const list = '#/paths//stations/get';
    const store = '#/paths//stations/post';
    const remove = '#/paths//stations/{station}/delete';
    const media = '/content/application/json/schema';
    const invalid = '#/components/responses/Invalid' + media;
    // Liste écrite à la main : chaque place où la source se tait.
    assert.deepEqual(reading.rules, {
        'derived-operation-id': [remove],
        'inline-model': [
            invalid,
            invalid + '/properties/errors',
            place,
            place + '/properties/points/items',
            list + '/responses/200' + media,
            store + '/responses/201' + media,
        ].sort(),
        'missing-description': [
            '#/info/description',
            station,
            station + '/properties/name',
            place,
            place + '/properties/town',
            place + '/properties/points',
            place + '/properties/points/items',
            place + '/properties/points/items/properties/x',
            invalid,
            invalid + '/properties/errors',
            list,
            list + '/responses/200' + media,
            store + '/responses/201' + media,
            remove,
            remove + '/parameters/0',
            remove + '/responses/204',
        ].sort(),
        'typed-map': [invalid + '/properties/errors'],
    });
    assert.deepEqual(reading.ignored_keywords, {});
    assert.deepEqual(reading.unused_models, ['Unused']);
    assert.deepEqual(reading.access, {
        undescribed: ['GET /stations', 'DELETE /stations/{station}'],
        undescribed_with_401: ['POST /stations'],
    });
    const labels = JSON.stringify(contract).split(ABSENT).length - 1;
    // Le titre du service est repris par le contrat et par le service. Un
    // objet en ligne donne son libellé au champ et au modèle.
    assert.equal(labels, reading.rules['missing-description'].length + 3);
});

test('absent, empty and blank descriptions become a recognisable label', () => {
    for (const description of [undefined, '', ' \n ']) {
        const field = { type: 'string', description };
        const { contract, reading } = read(probe(field));
        const { description: label } = contract.models[0].fields[0];
        assert.equal(label, ABSENT + 'probe');
        assert.ok(reading.rules['missing-description'].includes(PROBE));
    }
    const kept = read(probe({ type: 'string', description: 'Fourni.' }));
    assert.equal(kept.contract.models[0].fields[0].description, 'Fourni.');
    assert.ok(!kept.reading.rules['missing-description'].includes(PROBE));
});

test('an empty description gives way to the summary of the source', () => {
    const { contract } = read(imperfectDocument());
    const store = contract.operations.find(({ method }) => method === 'POST');
    assert.equal(store.description, 'Créer une station');
});

test('nested inline objects become models found at their place in the source', () => {
    const result = read(imperfectDocument());
    const station = modelOf(result, 'station');
    const place = fieldOf(station, 'place');
    assert.deepEqual(place.type, { kind: 'model', model_id: 'station-place' });
    const nested = modelOf(result, 'station-place');
    assert.equal(fieldOf(nested, 'town').required, true);
    assert.deepEqual(fieldOf(nested, 'points').type, {
        kind: 'array',
        items: { kind: 'model', model_id: 'station-place-points-item' },
    });
    const at = '#/components/schemas/Station/properties/place';
    assert.equal(nested.evidence[0].locator, at);
    assert.equal(
        fieldOf(nested, 'town').evidence[0].locator,
        at + '/properties/town'
    );
    // Chacun se nomme : le champ par son nom, le modèle par le sien.
    assert.equal(place.description, ABSENT + 'place');
    assert.equal(nested.description, ABSENT + 'station-place');
});

test('a shared error gives one model and keeps its typed map', () => {
    const result = read(imperfectDocument());
    const bodies = result.contract.operations.flatMap(({ responses }) =>
        responses
            .filter(({ status }) => status === 422)
            .map(({ body }) => body.model_id)
    );
    assert.deepEqual(bodies, ['response-invalid', 'response-invalid']);
    const errors = fieldOf(modelOf(result, 'response-invalid'), 'errors');
    const map = modelOf(result, errors.type.model_id);
    assert.deepEqual(map.fields, []);
    assert.deepEqual(map.additional_properties, {
        kind: 'array',
        items: string.items,
    });
    assert.equal(result.contract.schema_version, '1.1.0');
});

test('a component keeps its typed map whatever its name', () => {
    const document = probe({ type: 'string' });
    document.components.schemas['Pair/Text'] = {
        type: 'object',
        additionalProperties: { type: 'string' },
    };
    document.paths['/probe'].post = operation('probe', ref('Pair~1Text'));
    const map = modelOf(read(document), 'pair-text');
    assert.deepEqual(map.additional_properties, string.items);
});

test('a typed map beside declared fields keeps both, down to nested objects', () => {
    const value = { type: 'object', properties: { label: { type: 'string' } } };
    const { contract } = read(
        probe({
            type: 'object',
            properties: { total: { type: 'integer' } },
            additionalProperties: value,
        })
    );
    const map = modelOf({ contract }, 'holder-probe');
    assert.deepEqual(
        map.fields.map(({ name }) => name),
        ['total']
    );
    assert.deepEqual(map.additional_properties, {
        kind: 'model',
        model_id: 'holder-probe-value',
    });
    assert.ok(modelOf({ contract }, 'holder-probe-value'));
});

test('what completes the contract is validated with it', () => {
    const field = {
        type: 'object',
        additionalProperties: { type: 'string', format: 'binary' },
    };
    const [found] = excludedBy(probe(field));
    assert.match(found.reason, /CONTRACT_BINARY_IN_JSON/);
});

test('parameters shared by a path are read once and precede its own', () => {
    const document = imperfectDocument();
    const shared = { name: 'a', in: 'query', schema: { type: 'string' } };
    const get = (name) => ({
        ...operation(name, { type: 'object' }),
        parameters: [{ ...shared, name: 'b' }],
    });
    document.paths = {
        '/shared': { parameters: [shared], get: get('one') },
        '/twice': { parameters: [{ ...shared, name: 'b' }], get: get('two') },
    };
    const { contract, reading } = read(document);
    assert.deepEqual(
        contract.operations[0].request.parameters.map((parameter) => [
            parameter.name,
            parameter.description,
        ]),
        [
            ['a', ABSENT + 'a'],
            ['b', ABSENT + 'b'],
        ]
    );
    const labels = reading.rules['missing-description'];
    assert.ok(labels.includes('#/paths//shared/parameters/0'));
    assert.ok(!labels.includes('#/paths//twice/parameters/0'));
    assert.deepEqual(reading.excluded, [
        {
            operation: 'GET /twice',
            at: '#/paths//twice/get/parameters/1',
            reason: 'duplicate parameter query:b',
        },
    ]);
});

test('names come from the method, the path and the status, never from the exporter', () => {
    const base = read(imperfectDocument());
    const renumbered = imperfectDocument();
    renumbered.paths = {
        '/aaa': { get: operation('aaa.1', { type: 'object' }) },
        ...renumbered.paths,
    };
    renumbered.paths['/stations'].get.operationId = 'stations.index.9';
    const ids = new Set(read(renumbered).contract.models.map(({ id }) => id));
    for (const { id } of base.contract.models) assert.ok(ids.has(id), id);
    assert.ok(ids.has('get-stations-200'));
});

test('places that reduce to the same name are told apart whatever their order', () => {
    const inline = () => ({
        type: 'object',
        properties: { a: { type: 'string', description: 'A.' } },
    });
    const parameters = [
        { name: 'b', in: 'path', required: true, schema: { type: 'string' } },
    ];
    const routes = [
        ['/a/b', { get: operation('one', inline()) }],
        ['/a/{b}', { get: operation('two', inline(), { parameters }) }],
    ];
    const names = [routes, routes.toReversed()].map((entries) => {
        const document = imperfectDocument();
        document.paths = Object.fromEntries(entries);
        const { contract, reading } = read(document);
        assert.equal(reading.rules['name-collision'].length, 2);
        return contract.operations.map(
            ({ path, responses }) => path + ' ' + responses[0].body.model_id
        );
    });
    assert.deepEqual(names[0], names[1]);
    assert.notEqual(names[0][0].split(' ')[1], names[0][1].split(' ')[1]);
    for (const name of names[0])
        assert.match(name, / get-a-b-200-[a-f0-9]{8}$/);
});

test('an inline schema never takes the name of a component', () => {
    const document = imperfectDocument();
    document.components.schemas['get-stations-200'] = {
        type: 'string',
        description: 'Déjà nommé.',
    };
    const { contract } = read(document);
    const list = contract.operations.find(({ method }) => method === 'GET');
    assert.match(
        list.responses[0].body.model_id,
        /^get-stations-200-[a-f0-9]{8}$/
    );
});

test('two media types with one inline schema share a model, two schemas exclude', () => {
    const document = imperfectDocument();
    const body = { type: 'object', properties: { a: { type: 'string' } } };
    const sent = (other) => ({
        ...operation('sent', { type: 'object' }),
        requestBody: {
            content: {
                'application/json': { schema: body },
                'application/x-www-form-urlencoded': { schema: other },
            },
        },
    });
    document.paths = { '/sent': { post: sent(structuredClone(body)) } };
    const { contract } = read(document);
    const { media_types, model_id } = contract.operations[0].request.body;
    assert.equal(media_types.length, 2);
    assert.equal(model_id, 'post-sent-request');
    document.paths = { '/sent': { post: sent({ type: 'object' }) } };
    assert.match(excludedBy(document)[0].reason, /same model/);
});

// ─── Valeur nulle ───────────────────────────────────────────────────────────

const nullable = {
    '3.0.3': { type: 'object', nullable: true },
    '3.1.2': { type: ['object', 'null'] },
};
for (const [openapi, shape] of Object.entries(nullable)) {
    const target = { ...shape, properties: { a: { type: 'string' } } };
    const withTarget = (field, more) => {
        const document = probe(field, { openapi, ...more });
        document.components.schemas.Target = target;
        return document;
    };
    test('a plain reference follows the null of its model ' + openapi, () => {
        const { contract, reading } = read(withTarget(ref('Target')));
        const holder = modelOf({ contract }, 'holder');
        assert.equal(fieldOf(holder, 'probe').nullable, true);
        assert.deepEqual(reading.rules['null-through-reference'], [PROBE]);
        const direct = structuredClone(withTarget(ref('Target')));
        direct.components.schemas.Target = { type: 'object', properties: {} };
        assert.equal(
            fieldOf(modelOf(read(direct), 'holder'), 'probe').nullable,
            false
        );
    });
    test(
        'a null the contract cannot say excludes a response, not a request ' +
            openapi,
        () => {
            const cases = [
                [
                    { type: 'array', items: ref('Target') },
                    '/items',
                    'array items',
                ],
                [
                    { type: 'object', additionalProperties: ref('Target') },
                    '/additionalProperties',
                    'map values',
                ],
            ];
            for (const [field, path, where] of cases) {
                assert.deepEqual(excludedBy(withTarget(field)), [
                    {
                        operation: 'POST /probe',
                        at: PROBE + path,
                        reason: 'null value inside ' + where,
                    },
                ]);
                const { reading } = read(withTarget(field, { sent: true }));
                assert.deepEqual(reading.rules['null-not-sent'], [
                    PROBE + path,
                ]);
            }
            const document = withTarget({ type: 'string' });
            document.paths['/probe'].post = operation('probe', target);
            assert.equal(
                excludedBy(document)[0].reason,
                'null value inside body'
            );
            document.paths['/probe'].post = operation('probe', ref('Target'));
            assert.equal(
                excludedBy(document)[0].reason,
                'null value inside body'
            );
        }
    );
}

test('a null admitted beyond the source is announced', () => {
    const cases = [
        [{ type: ['string', 'null'], enum: ['a'] }, '3.1.2'],
        [{ type: 'string', nullable: true, enum: ['a'] }, '3.0.3'],
        [{ type: 'string', nullable: true }, '3.1.2'],
        [{ ...ref('Holder'), nullable: true }, '3.0.3'],
    ];
    for (const [field, openapi] of cases) {
        const { contract, reading } = read(probe(field, { openapi }));
        const { probe: found } = Object.fromEntries(
            contract.models[0].fields.map((entry) => [entry.name, entry])
        );
        assert.equal(found.nullable, true);
        assert.deepEqual(reading.rules['null-wider'], [PROBE]);
    }
    for (const [field, openapi] of [
        [{ type: ['string', 'null'], enum: ['a', null] }, '3.1.2'],
        [{ type: 'string', nullable: true }, '3.0.3'],
        [
            { anyOf: [{ type: 'string', enum: ['a'] }, { type: 'null' }] },
            '3.1.2',
        ],
    ])
        assert.equal(
            read(probe(field, { openapi })).reading.rules['null-wider'],
            undefined
        );
});

test('a parameter that admits null is announced, and never sent null', () => {
    for (const schemaOf of [
        { anyOf: [{ type: 'string' }, { type: 'null' }] },
        ref('Maybe'),
    ]) {
        const document = probe({ type: 'string' });
        document.components.schemas.Maybe = { type: ['string', 'null'] };
        document.paths['/probe'].post.parameters = [
            { name: 'q', in: 'query', schema: schemaOf },
        ];
        const { reading } = read(document);
        assert.deepEqual(reading.ignored_keywords, {
            nullable: ['#/paths//probe/post/parameters/0/schema'],
        });
    }
});

test('admitsNull reads types, unions and enumerations', () => {
    const text = { type: 'string' };
    for (const [value, expected] of [
        [{ type: ['string', 'null'] }, true],
        [{ ...text, nullable: true }, true],
        [{ type: 'null' }, true],
        [{ enum: [null] }, true],
        [{ anyOf: [{ ...text, enum: ['a'] }, { type: 'null' }] }, true],
        [{ ...text, nullable: true, enum: ['a'] }, false],
        [{ ...text, nullable: true, enum: ['a', null] }, true],
        [text, false],
        [{ anyOf: [text, { type: 'integer' }] }, false],
        [undefined, false],
    ])
        assert.equal(admitsNull(value), expected, JSON.stringify(value));
});

test('an old null type keeps its diagnostic once', () => {
    const diagnostics = [];
    compileTolerantOpenApi({
        ...options(probe({ type: 'null' }, { openapi: '3.0.3' })),
        diagnostics,
    });
    assert.deepEqual(diagnostics, [
        { code: 'OPENAPI_30_NULL_TYPE', path: PROBE },
    ]);
});

// ─── Pertes annoncées ───────────────────────────────────────────────────────

test('every keyword the contract does not carry is announced at its place', () => {
    const cases = [
        [{ type: 'string', const: 'a' }, { const: [PROBE] }],
        [{ type: 'string', format: 'email' }, { format: [PROBE] }],
        [{ type: 'integer', format: 'int64' }, { format: [PROBE] }],
        [
            { type: 'array', items: { type: 'string', maxLength: 3 } },
            { maxLength: [PROBE + '/items'] },
        ],
        [
            { type: 'array', items: { type: 'integer', enum: [1] } },
            { enum: [PROBE + '/items'] },
        ],
        [
            { type: 'object', minProperties: 1, required: ['a'] },
            { minProperties: [PROBE], required: [PROBE] },
        ],
        [
            {
                type: 'object',
                properties: { a: { type: 'string' } },
                additionalProperties: false,
                required: ['a', 'absent'],
            },
            { additionalProperties: [PROBE], required: [PROBE] },
        ],
        [{ ...ref('Holder'), minProperties: 1 }, { minProperties: [PROBE] }],
        [{ type: 'integer', required: true }, { required: [PROBE] }],
        [{ type: 'string', enum: { a: 'A' } }, { enum: [PROBE] }],
    ];
    for (const [field, expected] of cases)
        assert.deepEqual(
            read(probe(field)).reading.ignored_keywords,
            expected,
            JSON.stringify(field)
        );
    for (const field of [
        { type: 'string', minLength: 1, maxLength: 3, pattern: '^a' },
        { type: 'string', format: 'uuid', title: 'T', 'x-rank': 1 },
        { type: 'array', items: { type: 'integer' }, minItems: 1 },
        { type: 'integer', minimum: 1, enum: [1, 2], example: 1 },
    ])
        assert.deepEqual(read(probe(field)).reading.ignored_keywords, {});
});

test('losses outside schemas are announced too', () => {
    const document = imperfectDocument();
    document.components.schemas.Station.properties = {
        id: { type: 'integer' },
    };
    document.components.securitySchemes = {
        Key: { type: 'apiKey', in: 'header', name: 'X-Key' },
    };
    document.webhooks = { arrival: { post: {} } };
    document.info.version = '2026-09-30.a';
    const { get } = document.paths['/stations'];
    get.security = [{ Key: [] }];
    get.parameters = [
        {
            name: 'filter',
            in: 'query',
            style: 'deepObject',
            explode: true,
            schema: { type: 'string', enum: ['a'] },
        },
        { name: 'q', in: 'query', style: 'form', schema: { type: 'string' } },
    ];
    get.responses[200].content['application/json'].encoding = {};
    const { contract, reading } = read(document);
    const at = '#/paths//stations/get';
    const key = '#/components/securitySchemes/Key';
    assert.deepEqual(reading.ignored_keywords, {
        encoding: [at + '/responses/200/content/application/json'],
        enum: [at + '/parameters/0/schema'],
        explode: [at + '/parameters/0'],
        in: [key],
        name: [key],
        style: [at + '/parameters/0'],
    });
    assert.deepEqual(reading.rules.webhook, ['#/webhooks/arrival']);
    assert.deepEqual(reading.rules['unusable-version'], ['#/info/version']);
    assert.equal(contract.contract.version, '0.0.0');
    assert.ok(!reading.access.undescribed.includes('GET /stations'));
});

test('direction keywords of OpenAPI 3.0 never make a response too strict', () => {
    const field = { type: 'string', writeOnly: true };
    const old = { openapi: '3.0.3', required: true };
    assert.equal(
        excludedBy(probe(field, old))[0].reason,
        'required write-only field in a response'
    );
    const sent = read(probe(field, { ...old, sent: true })).reading;
    assert.equal(sent.rules['null-not-sent'], undefined);
    read(probe(field, { openapi: '3.0.3' }));
    read(probe(field, { required: true }));
    const { reading } = read(probe({ type: 'string', readOnly: true }, old));
    assert.deepEqual(reading.ignored_keywords, { readOnly: [PROBE] });
});

test('response headers and links are announced, and the operation stays', () => {
    const document = imperfectDocument();
    const { get } = document.paths['/stations'];
    const before = read(structuredClone(document)).contract;
    get.responses[200].headers = { 'X-Total': { schema: { type: 'integer' } } };
    get.responses[200].links = { suite: { operationId: 'stations.store' } };
    const { contract, reading } = read(document);
    const at = ['#/paths//stations/get/responses/200'];
    assert.deepEqual(reading.ignored_keywords, { headers: at, links: at });
    assert.deepEqual(contract.operations, before.operations);
    assert.deepEqual(contract.models, before.models);
});

// ─── Exclusions ─────────────────────────────────────────────────────────────

test('an operation that cannot be represented is excluded by name, the others stay', () => {
    const base = '#/paths//lost';
    const link = '/responses/200';
    const text = { type: 'string' };
    const cases = [
        [{ responses: { 302: {} } }, '/responses', /success response/],
        [
            { responses: { 200: {}, default: {} } },
            '/responses/default',
            /exact/,
        ],
        [{ callbacks: { a: {} } }, '', /callbacks/],
        [{ servers: [] }, '', /operation-level servers/],
        [
            { responses: { 200: { content: { 'text/plain': {} } } } },
            link + '/content/text/plain',
            /without a schema/,
        ],
        [{ security: [{ A: [] }, { B: [] }] }, '/security', /alternatives/],
        [
            {
                responses: {
                    200: answer({ oneOf: [text, { type: 'integer' }] }),
                },
            },
            link + '/content/application/json/schema',
            /oneOf/,
        ],
        [
            { responses: { 200: answer({ $id: 'x', type: 'object' }) } },
            link + '/content/application/json/schema',
            /\$id/,
        ],
        [
            { parameters: [{ name: 'a b', in: 'query', schema: text }] },
            '/parameters/0/name',
            /does not match/,
        ],
        [
            {
                responses: {
                    200: answer({ type: 'object', properties: { '+1': text } }),
                },
            },
            link + '/content/application/json/schema/properties/+1',
            /does not match/,
        ],
        [{ operationId: 'stations.index.7' }, '/operationId', /same id/],
    ];
    for (const [change, at, reason] of cases) {
        const document = imperfectDocument();
        document.paths['/lost'] = {
            get: { ...operation('lost', { type: 'object' }), ...change },
        };
        const { contract, reading } = read(document);
        const found = reading.excluded.find((e) => e.operation === 'GET /lost');
        assert.ok(found, JSON.stringify(change));
        assert.equal(found.at, base + '/get' + at);
        assert.match(found.reason, reason);
        assert.ok(contract.operations.every(({ path }) => path !== '/lost'));
        // Un identifiant porté deux fois n'en désigne aucune.
        const lost = change.operationId ? 2 : 1;
        assert.deepEqual(reading.operations, {
            declared: 4,
            compiled: 4 - lost,
            excluded: lost,
        });
    }
});

test('operations the strict reading would drop in silence are excluded by name', () => {
    const document = imperfectDocument();
    const { get } = document.paths['/stations'];
    document.paths['/traced'] = { trace: { ...get, operationId: 'traced' } };
    document.paths['/elsewhere'] = {
        servers: [{ url: 'https://other.example' }],
        get: { ...get, operationId: 'elsewhere' },
    };
    document.paths['/aliased'] = { $ref: '#/components/pathItems/A' };
    document.paths['/copied'] = { additionalOperations: { COPY: get } };
    const { reading } = read(document);
    assert.deepEqual(
        reading.excluded.map(({ operation: name }) => name),
        ['* /aliased', 'COPY /copied', 'GET /elsewhere', 'TRACE /traced']
    );
});

test('two components with one identifier exclude what reaches them, in any order', () => {
    const document = imperfectDocument();
    const text = { type: 'string', description: 'Texte.' };
    Object.assign(document.components.schemas, {
        UserName: text,
        user_name: text,
    });
    document.paths['/one'] = { get: operation('one', ref('UserName')) };
    document.paths['/two'] = { get: operation('two', ref('user_name')) };
    const { reading } = read(document);
    assert.deepEqual(
        reading.excluded.map(({ operation: name }) => name),
        ['GET /one', 'GET /two']
    );
    for (const { reason } of reading.excluded)
        assert.equal(
            reason,
            'names normalize to the same id: UserName, user_name'
        );
});

test('a defect of the whole document stays a refusal', () => {
    const document = imperfectDocument();
    document.servers = [];
    assert.throws(() => read(document), /#\/servers: at least one/);
    const nothing = imperfectDocument();
    nothing.paths = { '/x': { get: { responses: { 302: {} } } } };
    assert.throws(
        () => read(nothing),
        /no operation can be read\. Excluded: 1 × at least one success/
    );
});

test('only a reference may be read with tolerance', () => {
    for (const [lifecycle, authority] of [
        ['planned', 'declared'],
        ['implemented', 'authoritative'],
        [undefined, undefined],
    ]) {
        const document = imperfectDocument();
        Object.assign(document[SIGNATURE.openapiExtension + 'contract'], {
            lifecycle,
            authority,
        });
        assert.throws(() => read(document), /requires reference/);
    }
});

test('the contract remembers its reading', () => {
    const { contract, reading } = read(imperfectDocument());
    const summary = contractReading(contract);
    assert.deepEqual(summary, readingSummary(reading));
    assert.equal(summary.operations.compiled, 3);
    assert.equal(summary.rules['typed-map'], 1);
    assert.equal(summary.access_undescribed, 3);
    assert.equal(contractReading({ services: [{ evidence: [] }] }), undefined);
});

test('a clean document gives the same operations and models as the strict reading', async () => {
    const { validDocument, CONTRACT } =
        await import('./fixtures/openapi-test-document.mjs');
    const document = validDocument();
    Object.assign(document[CONTRACT], {
        lifecycle: 'reference',
        authority: 'observational',
    });
    const { contract, reading } = read(document);
    const expected = strict(document);
    assert.deepEqual(contract.operations, expected.operations);
    assert.deepEqual(contract.models, expected.models);
    // Son formulaire admet une valeur nulle, qu'il ne sait pas envoyer.
    assert.deepEqual(reading.rules, {
        'null-not-sent': ['#/components/schemas/CreateReport/properties/photo'],
    });
    assert.deepEqual(reading.excluded, []);
});

test('tableau de textes libres ou énumérés avec éléments nuls', () => {
    for (const items of [
        { type: ['string', 'null'] },
        { type: 'string', nullable: true },
        { anyOf: [{ type: 'string' }, { type: 'null' }] },
        { type: ['string', 'null'], enum: ['a', null] },
    ]) {
        const data = read(
            probe(
                { type: 'array', items },
                { openapi: items.nullable ? '3.0.3' : '3.1.2' }
            )
        );
        const field = fieldOf(modelOf(data, 'holder'), 'probe');
        assert.deepEqual(field.type, {
            kind: 'array',
            items: { kind: 'primitive', name: 'string' },
            items_nullable: true,
        });
        assert.equal(field.nullable, false);
        if (items.enum) assert.deepEqual(field.allowed_values, ['a']);
    }
});
