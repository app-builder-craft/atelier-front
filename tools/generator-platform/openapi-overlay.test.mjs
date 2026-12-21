import assert from 'node:assert/strict';
import test from 'node:test';
import { query, paths as normalizedMatches } from 'jsonpath-rfc9535';
import { sample, keys, encode } from './fixtures/openapi-overlay.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import {
    appendProperties,
    enrichOpenApi,
    overlayBytes,
    overlayJson,
    verifyAddition,
} from './core/openapi-overlay.mjs';
import {
    normalizedPath,
    uniqueTarget,
    inspectTree,
} from './core/openapi-overlay-targets.mjs';

function apply({ raw, overlay, documents }, step) {
    return enrichOpenApi(
        raw,
        overlay,
        sha256(encode(raw)),
        async (ref) => JSON.parse(documents.get(ref.snapshot_uri)),
        step
    );
}

for (const kind of ['reading', 'parcel', 'booking', 'moved']) {
    test('overlay oracle ' + kind, async () => {
        const fixture =
            kind === 'moved' ? sample('reading', true) : sample(kind);
        const { raw, actions, expected, reference } = fixture;
        const before = structuredClone(raw);
        const states = [];
        const enriched = await apply(fixture, (document) =>
            states.push(document)
        );
        compareStates(states, expected, enriched.document, reference);
        assert.equal(enriched.result_sha256, sha256(overlayBytes(reference)));
        const { name, key, route, method, status } = fixture;
        const paths = [
            [],
            ...raw.servers.map((_, i) => ['servers', i]),
            ...(kind === 'booking'
                ? [
                      ['components', 'schemas'],
                      [
                          'paths',
                          route,
                          method,
                          'responses',
                          status,
                          'content',
                          'application/json',
                          'schema',
                      ],
                  ]
                : [['components', 'schemas', name, 'properties', key]]),
        ];
        assert.equal(actions.length, paths.length);
        for (const [i, parts] of paths.entries()) {
            const previous = i === 0 ? raw : expected[i - 1];
            const selected = parts.reduce((node, k) => node[k], previous);
            checkSelection(previous, actions[i].target, selected, parts);
        }
        assert.deepEqual(raw, before);
    });
}
import { withInputBudget } from './core/input-budget-options.mjs';
test('overlay budget grows beyond 32 actions', async () => {
    const fixture = sample('reading', false, 33);
    assert.equal(fixture.actions.length, 35);
    await assert.rejects(
        withInputBudget({ bytes: 40000 }, () => apply(fixture)),
        /cumulative traversal budget/
    );
    assert.deepEqual(
        (await withInputBudget({ bytes: 1000000 }, () => apply(fixture)))
            .document,
        fixture.reference
    );
});
test('overlay stale update digest', async () => {
    const f = sample();
    f.actions.at(-1).update.minLength = 2;
    await assert.rejects(apply(f), /stale evidence/);
});
import { fileURLToPath } from 'node:url';
import { checkLicenses } from '../check-licenses.mjs';

test('oracle outside production closure', () => {
    const { full, production } = checkLicenses(
        fileURLToPath(new URL('../../', import.meta.url))
    );
    assert.ok(full.has('jsonpath-rfc9535@1.3.0'));
    assert.equal(
        [...production.keys()].some((id) => id.startsWith('jsonpath-rfc9535@')),
        false
    );
});

function checkNormalized(matches, target) {
    assert.deepEqual(matches, [target], 'normalized paths');
}

function checkSelection(document, target, node, parts) {
    const matches = query(document, target);
    assert.equal(matches.length, 1, 'selection count');
    assert.equal(matches[0], node, 'node identity');
    checkNormalized(normalizedMatches(document, target), target);
    assert.equal(normalizedPath(parts), target);
}

function compareStates(states, expected, result, reference) {
    assert.deepEqual(states, expected, 'prefix states');
    assert.deepEqual(result, reference, 'final state');
}

test('oracle identity and cardinality', () => {
    const twins = [{}, {}];
    assert.throws(() => checkNormalized(['$[0]'], '$[1]'), /normalized paths/);
    checkSelection(twins, '$[1]', twins[1], [1]);
    assert.throws(
        () => checkSelection(twins, '$[1]', twins[0], [1]),
        /node identity/
    );
    assert.throws(
        () => checkSelection(twins, '$[*]', twins[0], [0]),
        /selection count/
    );
    assert.throws(
        () => checkSelection(twins, '$[2]', twins[0], [0]),
        /selection count/
    );
});
test('oracle detects wrong states', () => {
    assert.throws(
        () => compareStates([{}], [{ a: 1 }], {}, {}),
        /prefix states/
    );
    assert.throws(() => compareStates([{}], [{}], { a: 1 }, {}), /final state/);
});

// OAI Overlay 1.0.0 §4.5.2, première action adaptée à un GET sans description.
// Le résultat dérivé est fixé ici. Le profil public refuse cet emplacement.
test('targeted overlay example', async () => {
    const raw = { paths: { '/foo': { get: {} } } };
    const parts = ['paths', '/foo', 'get'];
    const target = "$['paths']['/foo']['get']";
    const update = { description: 'This is the new description' };
    const expected = {
        paths: {
            '/foo': { get: { description: 'This is the new description' } },
        },
    };
    checkSelection(raw, target, raw.paths['/foo'].get, parts);
    const result = appendProperties(raw, parts, update);
    assert.deepEqual(result, expected);
    verifyAddition(raw, result, parts, update);
    const f = sample();
    f.raw.paths['/foo'] = raw.paths['/foo'];
    f.overlay[keys['source-sha256']] = sha256(encode(f.raw));
    Object.assign(f.actions.at(-1), { target, update });
    await assert.rejects(apply(f), /one original target/);
});

test('normalized paths RFC 9535 and CTS 05f6cac', () => {
    // jsonpath-standard/jsonpath-compliance-test-suite@05f6cac, cts.json.
    // result_paths des cas basic et name selector. Licence BSD-2 dans
    // fixtures/jsonpath-cts-LICENSE.txt. Autres vecteurs issus de la RFC §2.7.
    for (const [parts, path] of [
        [[], '$'],
        [['a'], "$['a']"],
        [['☺'], "$['☺']"],
        [['a', 'b', 'c'], "$['a']['b']['c']"],
        [[1], '$[1]'],
        [[' '], "$[' ']"],
        [['\u007f'], "$['\u007f']"],
        [['\ud834\udd1e'], "$['\ud834\udd1e']"],
        [['"'], "$['\"']"],
        [['\\'], "$['\\\\']"],
        [['/'], "$['/']"],
        [['\b'], "$['\\b']"],
        [['\f'], "$['\\f']"],
        [['\n'], "$['\\n']"],
        [['\r'], "$['\\r']"],
        [['\t'], "$['\\t']"],
        [['\u263a'], "$['\u263a']"],
        [['\ud83d\ude00'], "$['\ud83d\ude00']"],
        [['\ud7ff\ud7ff'], "$['\ud7ff\ud7ff']"],
        [['\ue000\ue000'], "$['\ue000\ue000']"],
        [["'"], "$['\\'']"],
        [[''], "$['']"],
        [["a'b"], "$['a\\'b']"],
        [['\u0000\u001a\b\t\n\f\r'], "$['\\u0000\\u001a\\b\\t\\n\\f\\r']"],
        [['é'], "$['é']"],
        [['e\u0301'], "$['e\u0301']"],
        [['🪁'], "$['🪁']"],
        [[10, '10'], "$[10]['10']"],
    ]) {
        const leaf = {};
        const document = parts.reduceRight((node, key) => {
            const parent =
                typeof key === 'number' ? Array(key + 1).fill(null) : {};
            parent[key] = node;
            return parent;
        }, leaf);
        checkSelection(document, path, leaf, parts);
    }
});

test('unique occurrence', () => {
    const match = {};
    assert.throws(() => uniqueTarget([match, match]), /one original target/);
    assert.throws(() => uniqueTarget([]), /one original target/);
});
test('unexpected difference', () => {
    assert.throws(
        () => verifyAddition({ a: 1 }, { a: 2, b: 1 }, [], { b: 1 }),
        /unexpected difference/
    );
    assert.throws(
        () => verifyAddition({ a: 1 }, { a: 1, b: 2 }, [], { b: 1 }),
        /unexpected update/
    );
});
test('invalid JSON or unsafe references', () => {
    for (const bad of [
        '{"k":0,"k":1}',
        '{"k":0,"\\u006b":1}',
        '{"__proto__":{}}',
        'a: b',
        '{"$ref":"https://schema.example/"}',
        '{"$id":"a"}',
    ])
        assert.throws(() => overlayJson(Buffer.from(bad)), /unsafe/);
    assert.throws(() => inspectTree({ a: [1] }, 2), /traversal/);
});

function refresh(f) {
    const hash = sha256(encode(f.raw));
    f.overlay[keys['source-sha256']] = hash;
    for (const a of f.actions) {
        const p = a[keys.provenance];
        const receipt = JSON.parse(f.documents.get(p.snapshot_uri));
        const bytes = encode({
            ...receipt,
            target: a.target,
            source_sha256: hash,
            update_sha256: sha256(overlayBytes(a.update)),
        });
        p.sha256 = sha256(bytes);
        f.documents.set(p.snapshot_uri, bytes);
    }
}

for (const [name, mutate, reason, kind] of [
    [
        'absent',
        (f) => {
            delete f.schemas.Reading.properties.unit;
        },
        /one original target/,
    ],
    [
        'wildcard',
        (f) => {
            f.actions.at(-1).target = "$['components']['schemas'][*]";
        },
        /one original target/,
    ],
    [
        'union',
        (f) => {
            f.actions.at(-1).target = "$['unit','unit']";
        },
        /one original target/,
    ],
    [
        'duplicate',
        (f) => {
            f.actions.push(f.actions.at(-1));
        },
        /repeated target at action 4/,
    ],
    [
        'collision',
        (f) => {
            f.schemas.Reading.properties.unit.minLength = 1;
        },
        /existing property/,
    ],
    [
        'const zero',
        (f) => {
            Object.assign(f.schemas.Reading.properties.unit, {
                type: 'integer',
                const: 0,
            });
            f.actions.at(-1).update = { minimum: 1 };
        },
        /unsupported field/,
    ],
    [
        'old path',
        (f) => {
            f.actions.at(-1).target =
                "$['components']['schemas']['Reading']['properties']['scale']";
        },
        /one original target/,
    ],
    [
        'order',
        (f) => {
            f.actions.splice(0, 2, f.actions[1], f.actions[0]);
        },
        /target or order/,
    ],
    [
        'array',
        (f) => {
            f.actions[0].update.servers = [];
        },
        /contract extension/,
    ],
    [
        'promote',
        (f) => {
            f.actions[0].update[keys.contract].authority = 'declared';
        },
        /promotion forbidden/,
    ],
    [
        'servers',
        (f) => {
            f.raw.servers.reverse();
        },
        /server mismatch/,
        'parcel',
    ],
    [
        'server collision',
        (f) => {
            f.raw.servers[0][keys.environment] = 'main0';
        },
        /server extension/,
    ],
    [
        'server duplicate',
        (f) => {
            f.actions[2].update[keys.environment] = 'west';
        },
        /environment/,
        'parcel',
    ],
    [
        'unsupported version',
        (f) => {
            f.overlay.overlay = '1.1.0';
        },
        /Overlay 1.0/,
    ],
    [
        'extends',
        (f) => {
            f.overlay.extends = 'elsewhere';
        },
        /Overlay 1.0/,
    ],
    [
        'shared',
        (f) => {
            f.schemas.Auxiliary.properties.extra = {
                $ref: '#/components/schemas/Reading',
            };
        },
        /one original target/,
    ],
    [
        'remote',
        (f) => {
            f.schemas.Auxiliary.properties.extra = { $ref: 'external.json' };
        },
        /local reference/,
    ],
    [
        'dialect',
        (f) => {
            f.raw.jsonSchemaDialect = 'other';
        },
        /dialect/,
        'booking',
    ],
    [
        'version',
        (f) => {
            f.raw.openapi = '3.0.3';
        },
        /dialect/,
        'booking',
    ],
    [
        'nullable',
        (f) => {
            f.actions.at(-2).update.Booking.nullable = true;
        },
        /non-null/,
        'booking',
    ],
    [
        'alias',
        (f) => {
            f.actions.at(-2).update.Booking = {
                $ref: '#/components/schemas/Auxiliary',
            };
        },
        /non-null/,
        'booking',
    ],
    [
        'neighbor',
        (f) => {
            f.operation.responses[200].content[
                'application/json'
            ].schema.title = 'a';
        },
        /adjacent/,
        'booking',
    ],
    [
        'dangling',
        (f) => {
            f.schemas.Auxiliary.properties.other = {
                $ref: '#/components/schemas/Booking',
            };
        },
        /dangling/,
        'booking',
    ],
    [
        'incomplete',
        (f) => {
            f.actions.pop();
        },
        /one original target/,
        'booking',
    ],
    [
        'union lost',
        (f) => {
            f.actions.at(-2).update.Booking.oneOf = [{}];
        },
        /non-null/,
        'booking',
    ],
    [
        'component id',
        (f) => {
            f.schemas.booking = { type: 'object' };
        },
        /id collision/,
        'booking',
    ],
]) {
    test('refuse ' + name, async () => {
        const f = sample(kind);
        mutate(f);
        refresh(f);
        await assert.rejects(apply(f), reason);
    });
}
test('missing proof metadata', async () => {
    const f = sample();
    delete f.actions[1][keys.provenance];
    await assert.rejects(apply(f), /invalid action 2/);
});
test('valid observed and corroborated evidence', async () => {
    for (const level of ['observed', 'corroborated']) {
        const f = sample();
        const action = f.actions.at(-1);
        action[keys['niveau-verifie']] = level;
        const path = action[keys.provenance].snapshot_uri;
        const receipt = JSON.parse(f.documents.get(path));
        if (level === 'observed') {
            delete receipt.repository;
            delete receipt.file;
            delete receipt.lines;
        }
        Object.assign(receipt, {
            level,
            scenario: 'lecture fictive',
            date: '2026-01-01T00:00:00.000Z',
        });
        f.documents.set(path, encode(receipt));
        refresh(f);
        assert.deepEqual((await apply(f)).document, f.reference);
        delete receipt.fact;
        f.documents.set(path, encode(receipt));
        refresh(f);
        await assert.rejects(apply(f), /evidence level/);
    }
});
test('refuse same-named action on another target', async () => {
    const f = sample();
    f.actions[1].target = "$['servers'][1]";
    refresh(f);
    await assert.rejects(apply(f), /unexpected target/);
});
test('refuse single action with empty update', async () => {
    const f = sample();
    f.actions.at(-1).update = {};
    refresh(f);
    await assert.rejects(apply(f), /one representable constraint/);
});
test('refuse source without overlay binding', async () => {
    const f = sample();
    f.raw.info.title = 'Changed';
    await assert.rejects(apply(f), /source digest/);
});
import { checkProjection } from './core/openapi-overlay-targets.mjs';
test('projected constraint cannot disappear', async () => {
    const { target } = await apply(sample());
    const contract = {
        operations: [
            {
                path: '/readings',
                method: 'GET',
                responses: [{ status: 200, body: { model_id: 'reading' } }],
            },
        ],
        models: [
            {
                id: 'reading',
                kind: 'object',
                fields: [
                    {
                        name: 'unit',
                        type: { kind: 'primitive', name: 'string' },
                        required: true,
                        nullable: false,
                        constraints: { min_length: 2 },
                    },
                ],
            },
        ],
    };
    assert.throws(
        () => checkProjection(contract, target),
        /constraint projection mismatch/
    );
});
test('new links cannot acquire a second consumer', async () => {
    const f = sample('booking');
    f.operation.requestBody = {
        content: {
            'application/json': {
                schema: { $ref: '#/components/schemas/Booking' },
            },
        },
    };
    refresh(f);
    await assert.rejects(apply(f), /shared or dangling/);
});
test('refuse indirect sharing through a request', async () => {
    const f = sample();
    f.schemas.Auxiliary.properties.item = {
        $ref: '#/components/schemas/Reading',
    };
    f.operation.requestBody = {
        content: {
            'application/json': {
                schema: { $ref: '#/components/schemas/Auxiliary' },
            },
        },
    };
    refresh(f);
    await assert.rejects(apply(f), /one original target/);
});
test('refuse added access and fields in a closed update', async () => {
    for (const change of [{ security: [] }, { paths: {} }, { servers: [] }]) {
        const f = sample();
        Object.assign(f.actions[0].update, change);
        refresh(f);
        await assert.rejects(apply(f), /contract extension/);
    }
});
test('server index is not a mutable array', async () => {
    const f = sample('parcel');
    f.actions[1].target = "$['servers']";
    refresh(f);
    await assert.rejects(apply(f), /unexpected target/);
});
test('explicit document budgets', () => {
    const raw = encode({ a: { b: { c: [1] } } });
    assert.throws(
        () => withInputBudget({ depth: 2 }, () => overlayJson(raw)),
        /max-input-depth/
    );
    assert.throws(
        () =>
            withInputBudget({ bytes: raw.length - 1 }, () => overlayJson(raw)),
        /max-input-bytes/
    );
    assert.deepEqual(
        withInputBudget({ bytes: 10000, depth: 20 }, () => overlayJson(raw)),
        JSON.parse(raw)
    );
});

test('moved field rejects previous target', async () => {
    const moved = sample('reading', true);
    moved.actions.at(-1).target = sample().actions.at(-1).target;
    refresh(moved);
    await assert.rejects(apply(moved), /one original target/);
});

test('stable UTF-8 result preserves Unicode and sorts all object keys', () => {
    const input = { z: [{ 2: 2, 10: 10 }], é: 1, 'e\u0301': 2, a: false };
    assert.deepEqual(
        overlayBytes(input),
        Buffer.from('{"a":false,"e\u0301":2,"z":[{"10":10,"2":2}],"é":1}')
    );
});

test('refuse invalid absolute server URLs', async () => {
    for (const url of [
        '//host.example',
        'https://user@host.example',
        'https://host.example/{region}',
        'https://host.example/?',
        'https://host.example/#',
    ]) {
        const f = sample();
        f.raw.servers[0].url = url;
        refresh(f);
        await assert.rejects(apply(f), /server URL/);
    }
});

for (const [label, index] of [
    ['negative', -1],
    ['fractional', 1.5],
    ['unsafe', Number.MAX_SAFE_INTEGER + 1],
]) {
    test('invalid index ' + label, () => {
        assert.throws(() => normalizedPath([index]), /invalid index/);
    });
}

test('normalized names reject lone surrogates and preserve pairs', () => {
    const key = '\ud83d\ude80';
    const path = normalizedPath([key]);
    assert.equal(path, "$['🚀']");
    const node = {};
    assert.equal(query({ [key]: node }, path)[0], node);
    assert.equal(normalizedPath(['\ud834\udd1e']), "$['𝄞']");
    for (const unit of ['\ud83d', '\ude80', '\ud834', '\udd1e']) {
        assert.throws(() => normalizedPath(['a' + unit + 'b']), /unicode/);
        assert.throws(() => overlayJson(encode({ [unit]: 1 })), /unsafe/);
    }
});

for (const [name, kind, index, mutate, reason] of [
    [
        'missing',
        'reading',
        3,
        (f) => {
            delete f.schemas.Reading.properties.unit;
        },
        /one original target/,
    ],
    [
        'noncanonical',
        'parcel',
        4,
        (f) => {
            f.actions.at(-1).target = '$.privateTarget';
        },
        /one original target/,
    ],
    [
        'direct',
        'reading',
        3,
        (f) => {
            f.operation.responses[201] = structuredClone(
                f.operation.responses[200]
            );
        },
        /one original target/,
    ],
    [
        'indirect',
        'reading',
        3,
        (f) => {
            f.schemas.Auxiliary.properties.privateField = {
                $ref: '#/components/schemas/Reading',
            };
        },
        /one original target/,
    ],
    [
        'component',
        'booking',
        3,
        (f) => {
            f.actions.at(-2).update.Booking.minProperties = 1;
        },
        /minProperties/,
    ],
    [
        'new field',
        'booking',
        3,
        (f) => {
            f.actions.at(-2).update.Booking.properties.reference.const =
                'privateValue';
        },
        /field.*const/,
    ],
    [
        'link',
        'booking',
        4,
        (f) => {
            f.actions.at(-1).target = '$.privateTarget';
        },
        /one original target/,
    ],
    [
        'reference parent',
        'reading',
        3,
        (f) => {
            f.operation.responses[200].content[
                'application/json'
            ].schema.minProperties = 2;
        },
        /response schema.*minProperties/,
    ],
    [
        'media',
        'booking',
        4,
        (f) => {
            f.operation.responses[200].content[
                'application/json'
            ].schema.minProperties = 1;
        },
        /adjacent/,
    ],
]) {
    test('action location ' + name, async () => {
        const f = sample(kind);
        mutate(f);
        refresh(f);
        await assert.rejects(apply(f), ({ message }) => {
            assert.ok(
                message.startsWith('OpenAPI Overlay action ' + index + ':')
            );
            assert.match(message, reason);
            assert.doesNotMatch(
                message,
                /private|proof-|Booking|Reading|model\.ts/
            );
            return true;
        });
    });
}

test('action location hides private reader errors', async () => {
    const { raw, overlay } = sample();
    await assert.rejects(
        enrichOpenApi(raw, overlay, sha256(encode(raw)), async () => {
            throw new Error('private-path');
        }),
        { message: 'OpenAPI Overlay action 1: invalid target or evidence' }
    );
});
