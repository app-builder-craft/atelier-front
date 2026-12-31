import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    mkdir,
    mkdtemp,
    open,
    readFile,
    readdir,
    realpath,
    rm,
    symlink,
    truncate,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { contractReading } from './adapters/openapi-tolerant-adapter.mjs';
import { validateBackendContract } from './core/backend-contract.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { INPUT_BYTES_LIMIT } from './core/input-budget-options.mjs';
import { imperfectDocument } from './fixtures/openapi-imperfect-document.mjs';
import { encode, keys, sample } from './fixtures/openapi-overlay.mjs';
import { refreshOpenApi } from './test-support/session-refresh-fixture.mjs';
import { loadJson } from './validate-ir.mjs';

const script = fileURLToPath(new URL('../read-service.mjs', import.meta.url));
const schema = await loadJson(
    new URL('./schemas/backend-contract.schema.json', import.meta.url)
);

async function fixture(t) {
    const root = await mkdtemp(join(await realpath(tmpdir()), 'read-service-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'exports'));
    const source = join(root, 'exports', 'service fictif.yaml');
    const output = join(root, 'contract.json');
    const paths = ['--openapi', 'exports/service fictif.yaml', '--out', output];
    return {
        root,
        source,
        output,
        paths,
        run: (args = paths) =>
            spawnSync(process.execPath, [script, ...args], {
                cwd: root,
                encoding: 'utf8',
                timeout: 60000,
            }),
        write: (document) =>
            writeFile(
                source,
                stringify(document, { aliasDuplicateObjects: false })
            ),
        contract: async () => JSON.parse(await readFile(output, 'utf8')),
    };
}

test('un YAML fictif hors de l’atelier suffit, sans application', async (t) => {
    const f = await fixture(t);
    await f.write(imperfectDocument());
    const original = await readFile(f.source);
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    const contract = await f.contract();
    assert.deepEqual(validateBackendContract(contract, schema), []);
    assert.equal(contract.contract.status, 'reference');
    assert.equal(contract.operations.length, 3);
    assert.equal(contract.sources[0].sha256, sha256(original));
    assert.deepEqual(await readFile(f.source), original);
    assert.deepEqual((await readdir(f.root)).sort(), [
        'contract.json',
        'exports',
    ]);
});

test('le complément complète le brut depuis un autre dossier', async (t) => {
    const f = await fixture(t);
    const { raw, overlay, documents } = sample();
    const original = encode(raw);
    await writeFile(f.source, original);
    const overlayRoot = join(f.root, 'complement');
    const overlayPath = join(overlayRoot, 'overlay.json');
    for (const [relative, bytes] of documents) {
        const path = join(overlayRoot, relative);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, bytes);
    }
    await writeFile(overlayPath, encode(overlay));
    const result = f.run([...f.paths, '--openapi-overlay', overlayPath]);
    assert.equal(result.status, 0, result.stderr);
    const contract = await f.contract();
    assert.equal(contract.services[0].id, 'service');
    assert.equal(contract.services[0].base_urls[0].environment, 'main0');
    assert.deepEqual(contract.models[0].fields[0].constraints, {
        min_length: 1,
    });
    assert.equal(contract.sources[0].sha256, sha256(original));
    assert.deepEqual(await readFile(f.source), original);
    assert.deepEqual(await readFile(overlayPath), encode(overlay));
});

test('un export standard reçoit son identité de --service', async (t) => {
    const f = await fixture(t);
    const { raw, reference, overlay } = sample('reading', false, 3);
    raw.servers[2][keys.environment] = 'server-1';
    await f.write(raw);
    const original = await readFile(f.source);
    const args = [...f.paths, '--service', 'releves'];
    const result = f.run(args);
    assert.equal(result.status, 0, result.stderr);
    const contract = await f.contract();
    assert.deepEqual(validateBackendContract(contract, schema), []);
    assert.equal(contract.contract.id, 'releves');
    assert.equal(contract.contract.status, 'reference');
    assert.equal(contract.sources[0].id, 'releves');
    assert.equal(contract.sources[0].authority, 'observational');
    assert.equal(contract.sources[0].sha256, sha256(original));
    const [service] = contract.services;
    assert.equal(service.id, 'releves');
    assert.ok(
        service.evidence.some(
            ({ locator }) => locator === 'read:service --service'
        )
    );
    assert.deepEqual(service.base_urls, [
        { environment: 'server-1', url: 'https://main2.example/' },
        { environment: 'server-2', url: 'https://main0.example/' },
        { environment: 'server-3', url: 'https://main1.example/' },
    ]);
    assert.deepEqual(await readFile(f.source), original);

    const missing = f.run();
    assert.match(missing.stderr, /--service <identifiant>.*--openapi-overlay/);
    const overlayPath = join(f.root, 'overlay.json');
    await writeFile(overlayPath, encode(overlay));
    const conflict = f.run([...args, '--openapi-overlay', overlayPath]);
    assert.equal(conflict.status, 1, conflict.stderr);
    assert.match(conflict.stderr, /--service.*complément.*identité/);
    await f.write(reference);
    const declared = f.run(args);
    assert.equal(declared.status, 1, declared.stderr);
    assert.match(declared.stderr, /--service.*export.*identité/);

    for (const [servers, message] of [
        [undefined, /at least one absolute server is required/],
        [[{ url: '/api' }], /server URL must be absolute/],
    ]) {
        await f.write({ ...raw, servers });
        const rejected = f.run(args);
        assert.equal(rejected.status, 1, rejected.stderr);
        assert.match(rejected.stderr, message);
    }
});

test('les états planned et implemented suivent la lecture stricte', async (t) => {
    const f = await fixture(t);
    const { reference } = sample();
    for (const [lifecycle, authority] of [
        ['planned', 'declared'],
        ['implemented', 'authoritative'],
    ]) {
        Object.assign(reference[keys.contract], { lifecycle, authority });
        await f.write(reference);
        const result = f.run();
        assert.equal(result.status, 0, result.stderr);
        const contract = await f.contract();
        assert.equal(contract.contract.status, lifecycle);
        assert.equal(contract.sources[0].authority, authority);
        assert.equal(contractReading(contract), undefined);
        assert.doesNotMatch(result.stderr, /Lecture tolérante/);
    }
});

test('une pièce absente est nommée depuis le dossier du complément', async (t) => {
    const f = await fixture(t);
    const { raw, overlay } = sample();
    await writeFile(f.source, encode(raw));
    const overlayRoot = join(f.root, 'complement');
    const overlayPath = join(overlayRoot, 'overlay.json');
    await mkdir(overlayRoot);
    await writeFile(overlayPath, encode(overlay));
    const result = f.run([...f.paths, '--openapi-overlay', overlayPath]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(
        result.stderr,
        /action 1: .*evidence file unavailable: descriptions\/proof-0\.json \(relative to the Overlay directory\)/
    );
    assert.ok(!result.stderr.includes(f.root));
});

test('le refus d’un export sans identité donne l’aide Overlay du lecteur', async (t) => {
    const f = await fixture(t);
    await f.write(sample().raw);
    const result = f.run();
    assert.equal(result.status, 1, result.stderr);
    assert.match(
        result.stderr,
        /tolerant reading requires reference\. This export does not identify its contract/
    );
    assert.match(
        result.stderr,
        /--openapi-overlay <overlay\.json>.*contract_id, service_id and source_id/
    );
    assert.match(result.stderr, /Guide: docs\/etape-b\/openapi-overlay\.md/);
    await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('le bilan et le contrat identifient l’opération exclue et sa raison', async (t) => {
    const f = await fixture(t);
    const document = imperfectDocument();
    document.paths['/lost'] = {
        get: { callbacks: { done: {} }, responses: { 204: {} } },
    };
    document.paths['/stations'].get.responses[200].headers = {
        'X-Total': { schema: { type: 'integer' } },
    };
    await f.write(document);
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(
        result.stderr,
        /Lecture tolérante : 3 opérations lues sur 4\. Exclues : 1\./
    );
    assert.match(
        result.stderr,
        /GET \/lost .*callbacks are not represented by the canonical contract/
    );
    assert.match(result.stderr, /Mots-clés ignorés : .*headers 1/);
    const contract = await f.contract();
    assert.deepEqual(validateBackendContract(contract, schema), []);
    assert.equal(
        contract.operations.some(({ path }) => path === '/lost'),
        false
    );
    const reading = contractReading(contract);
    assert.deepEqual(reading.operations, {
        declared: 4,
        compiled: 3,
        excluded: 1,
    });
    assert.deepEqual(reading.excluded, [
        {
            operation: 'GET /lost',
            at: '#/paths//lost/get',
            reason: 'callbacks are not represented by the canonical contract',
        },
    ]);
    assert.equal(reading.ignored_keywords.headers, 1);
});

test('la lecture garde le droit de réserver au studio', async (t) => {
    const f = await fixture(t);
    const document = imperfectDocument();
    document.components.securitySchemes = {
        Studio: { type: 'http', scheme: 'bearer' },
    };
    document.paths['/studio'] = {
        post: {
            ...document.paths['/stations'].post,
            operationId: 'reserver',
            security: [{ Studio: ['/studio#reserver'] }],
        },
    };
    await f.write(document);
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    const { operations } = await f.contract();
    const reservation = operations.find(({ path }) => path === '/studio');
    assert.deepEqual(reservation?.access, {
        mode: 'authorized',
        security_scheme_ids: ['studio'],
        permissions: ['/studio#reserver'],
    });
});

test('deux créations et une relance donnent les mêmes octets', async (t) => {
    const f = await fixture(t);
    await f.write(imperfectDocument());
    const other = join(f.root, 'other.json');
    const first = f.run();
    assert.equal(first.status, 0, first.stderr);
    const bytes = await readFile(f.output);
    const second = f.run(f.paths.with(3, other));
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(await readFile(other), bytes);
    const replay = f.run();
    assert.equal(replay.status, 0, replay.stderr);
    assert.deepEqual(await readFile(f.output), bytes);
});

test('une sortie valide du même service est remplacée par un fichier complet', async (t) => {
    const f = await fixture(t);
    const document = imperfectDocument();
    await f.write(document);
    const first = f.run();
    assert.equal(first.status, 0, first.stderr);
    const before = await readFile(f.output);
    const oldFile = await open(f.output);
    try {
        document.info.version = '2.0.0';
        await f.write(document);
        const next = f.run();
        assert.equal(next.status, 0, next.stderr);
        assert.equal((await f.contract()).contract.version, '2.0.0');
        assert.deepEqual(await oldFile.readFile(), before);
    } finally {
        await oldFile.close();
    }
});

test('ni un faux contrat ni le contrat valide d’un autre service ne sont écrasés', async (t) => {
    const f = await fixture(t);
    const document = imperfectDocument();
    const other = imperfectDocument();
    other[keys.contract].service_id = 'autre-service';
    await f.write(other);
    const first = f.run();
    assert.equal(first.status, 0, first.stderr);
    const foreign = await readFile(f.output);
    await f.write(document);
    for (const bytes of [
        foreign,
        encode({ kind: 'backend-contract', services: [{ id: 'releves' }] }),
        Buffer.from('fichier étranger'),
    ]) {
        await writeFile(f.output, bytes);
        const result = f.run();
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /contrat valide du même service/);
        assert.deepEqual(await readFile(f.output), bytes);
    }
});

test('un lien symbolique en entrée, dans le chemin ou en sortie est refusé', async (t) => {
    const f = await fixture(t);
    await f.write(imperfectDocument());
    const link = join(f.root, 'link.yaml');
    await symlink(f.source, link);
    const parent = join(f.root, 'alias');
    await symlink(dirname(f.source), parent, 'dir');
    const target = join(f.root, 'target.json');
    const outputLink = join(f.root, 'output-link.json');
    await symlink(target, outputLink);
    for (const args of [
        f.paths.with(1, link),
        f.paths.with(1, join(parent, 'service fictif.yaml')),
        f.paths.with(3, outputLink),
    ]) {
        const result = f.run(args);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /symbolic path/);
    }
    for (const path of [f.output, target])
        await assert.rejects(readFile(path), { code: 'ENOENT' });
});

test('le budget de taille par défaut et le budget de profondeur bloquent l’écriture', async (t) => {
    const f = await fixture(t);
    await f.write(imperfectDocument());
    const depth = f.run([...f.paths, '--max-input-depth', '2']);
    assert.equal(depth.status, 1, depth.stderr);
    assert.match(
        depth.stderr,
        /INPUT_TOO_DEEP OpenAPI source 3 > 2; --max-input-depth/
    );
    await truncate(f.source, INPUT_BYTES_LIMIT + 1);
    const size = f.run();
    assert.equal(size.status, 1, size.stderr);
    assert.match(
        size.stderr,
        new RegExp(
            `INPUT_TOO_LARGE .* ${INPUT_BYTES_LIMIT + 1} > ${INPUT_BYTES_LIMIT}`
        )
    );
    await assert.rejects(readFile(f.output), { code: 'ENOENT' });
});

test('read:service transmet la relecture au contrat canonique', async (t) => {
    const f = await fixture(t);
    const document = {
        ...refreshOpenApi(),
        info: { title: 'Studio fictif', version: '0.1.0' },
        servers: [{ url: 'https://studio.example' }],
    };
    delete document.paths['/sessions'].post;
    const refresh = document.paths['/sessions'].get['x-session-refresh'];
    const args = [...f.paths, '--service', 'studio'];
    const read = async () => {
        await f.write(document);
        const result = f.run(args);
        assert.equal(result.status, 0, result.stderr);
        const contract = await f.contract();
        assert.deepEqual(validateBackendContract(contract, schema), []);
        return contract;
    };
    const { operations } = await read();
    const relecture = operations.find(({ id }) => id === 'relire-session');
    const signal = operations.find(({ id }) => id === 'signal-session');
    assert.equal(signal.path, '/sessions/signal');
    assert.deepEqual(relecture.session_refresh, {
        poll_interval_seconds: 5,
        signal_operation_id: signal.id,
    });
    for (const session_refresh of [
        {},
        { poll_interval_seconds: 0 },
        { poll_interval_seconds: 0.5 },
        { poll_interval_seconds: 5, signal_operation_id: 'signalSession' },
        { poll_interval_seconds: 5, extra: true },
    ]) {
        const contract = await f.contract();
        contract.operations.find(
            ({ id }) => id === relecture.id
        ).session_refresh = session_refresh;
        assert.ok(
            validateBackendContract(contract, schema).some((error) =>
                error.includes('session_refresh')
            )
        );
    }

    delete refresh.signalOperationId;
    const polling = await read();
    assert.deepEqual(
        polling.operations.find(({ id }) => id === relecture.id)
            .session_refresh,
        {
            poll_interval_seconds: 5,
        }
    );
    const before = await readFile(f.output);
    refresh.signalOperationId = 'inconnu';
    await f.write(document);
    const unknown = f.run(args);
    assert.equal(unknown.status, 1);
    assert.match(
        unknown.stderr,
        /SESSION_REFRESH_BINDING: signalOperationId "inconnu"/
    );
    assert.deepEqual(await readFile(f.output), before);

    document.paths['/autre-relecture'] = structuredClone(
        document.paths['/sessions']
    );
    await f.write(document);
    const duplicate = f.run(args);
    assert.equal(duplicate.status, 1);
    assert.match(
        duplicate.stderr,
        /SESSION_REFRESH_BINDING: expected a single x-session-refresh operation/
    );
    assert.deepEqual(await readFile(f.output), before);
});

test('read:service conserve aussi le flux déclaré en lecture stricte', async (t) => {
    const f = await fixture(t);
    const api = refreshOpenApi();
    const { get: relecture } = api.paths['/sessions'];
    const { get: signal } = api.paths['/sessions/signal'];
    delete api.paths['/sessions'].post;
    const description = 'Studio fictif';
    api.info = { title: description, version: '0.1.0', description };
    api.servers = [
        { url: 'https://studio.example', [keys.environment]: 'demo' },
    ];
    api[keys.contract] = {
        contract_id: 'studio',
        service_id: 'studio',
        source_id: 'studio',
        lifecycle: 'planned',
        authority: 'declared',
    };
    api.components.securitySchemes.Jeton.description = description;
    api.components.schemas = {
        Projection: {
            type: 'object',
            description,
            properties: {
                chemins: {
                    type: 'array',
                    items: { type: 'string' },
                    description,
                },
            },
        },
        Probleme: { type: 'object', description, properties: {} },
    };
    relecture.description = description;
    signal.description = description;
    relecture.parameters[0].description = description;
    relecture.responses[200].content['application/json'].schema = {
        $ref: '#/components/schemas/Projection',
    };
    relecture.responses[401].content['application/problem+json'].schema = {
        $ref: '#/components/schemas/Probleme',
    };
    await f.write(api);
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    const contract = await f.contract();
    const { session_refresh } = contract.operations.find(
        ({ id }) => id === 'relire-session'
    );
    assert.deepEqual(session_refresh, {
        poll_interval_seconds: 5,
        signal_operation_id: 'signal-session',
    });
    const stream = contract.operations.find(
        ({ id }) => id === session_refresh.signal_operation_id
    );
    const body = stream.responses.find(({ status }) => status === 200).body;
    assert.equal(body.media_type, 'text/event-stream');
    assert.match(
        contract.models.find(({ id }) => id === body.model_id).evidence[0]
            .locator,
        /sessions\/signal\/get\/responses\/200\/content\/text\/event-stream\/schema$/
    );
});

const pageMedia = ['application/a2ui+json', 'application/json'];
const pageRoute = '/pages/{page}';
const pageModel = (name) => ({ $ref: '#/components/schemas/' + name });
const card = {
    type: 'object',
    description: 'Carte de la lanterne.',
    properties: {
        titre: { type: 'string', description: 'Titre de la carte.' },
    },
};
const messages = {
    type: 'array',
    description: 'Messages de la lanterne.',
    items: pageModel('Carte'),
};

function pageDocument(schemas, { strict = false, reversed = false } = {}) {
    const { raw, reference } = sample();
    const document = strict ? reference : raw;
    if (strict)
        Object.assign(document[keys.contract], {
            lifecycle: 'implemented',
            authority: 'authoritative',
        });
    const entries = pageMedia.map((media, index) => [
        media,
        { schema: schemas[index] },
    ]);
    document.components.schemas = { Carte: card, Messages: messages };
    document.paths = {
        '/etat': {
            get: {
                operationId: 'etat',
                summary: 'Lire l’état.',
                responses: { 204: { description: 'Prêt.' } },
            },
        },
        [pageRoute]: {
            get: {
                operationId: 'lirePage',
                summary: 'Lire la page de la lanterne.',
                parameters: [
                    {
                        in: 'path',
                        name: 'page',
                        description: 'La page à lire.',
                        required: true,
                        schema: { type: 'string' },
                    },
                ],
                responses: {
                    200: {
                        description: 'Page.',
                        content: Object.fromEntries(
                            reversed ? entries.reverse() : entries
                        ),
                    },
                    406: { description: 'Format indisponible.' },
                },
            },
        },
    };
    return document;
}

async function readPage(f, document, strict) {
    await f.write(document);
    const result = f.run(
        strict ? f.paths : [...f.paths, '--service', 'lanterne']
    );
    assert.equal(result.status, 0, result.stderr);
    const contract = await f.contract();
    assert.deepEqual(
        contract.operations.map(({ id }) => id),
        ['etat', 'lire-page']
    );
    const page = contract.operations[1];
    assert.deepEqual(
        page.request.parameters.map(({ name }) => name),
        ['page']
    );
    assert.deepEqual(
        page.responses.map(({ status }) => status),
        [200, 406]
    );
    assert.equal(Object.hasOwn(page.responses[1], 'body'), false);
    assert.equal(Object.hasOwn(page.responses[1], 'bodies'), false);
    assert.equal(Object.hasOwn(page.responses[0], 'body'), false);
    assert.deepEqual(
        page.responses[0].bodies.map(({ media_type }) => media_type),
        pageMedia
    );
    return { contract, bodies: page.responses[0].bodies };
}

for (const strict of [false, true]) {
    const mode = strict ? 'stricte' : 'tolérante';
    for (const shared of [false, true]) {
        test(`lecture ${mode} des médias avec modèle ${shared ? 'commun' : 'distinct'} et ordre permuté`, async (t) => {
            const f = await fixture(t);
            const names = [shared ? 'Carte' : 'Messages', 'Carte'];
            const read = (reversed) =>
                readPage(
                    f,
                    pageDocument(names.map(pageModel), { strict, reversed }),
                    strict
                );
            const { bodies } = await read(false);
            assert.deepEqual(
                bodies.map(({ model_id }) => model_id),
                names.map((name) => name.toLowerCase())
            );
            for (const [index, body] of bodies.entries()) {
                assert.deepEqual(body.envelope, { kind: 'none' });
                assert.match(
                    body.evidence[0].locator,
                    new RegExp(
                        '/content/' + pageMedia[index].replace('+', '\\+') + '$'
                    )
                );
            }
            assert.deepEqual((await read(true)).bodies, bodies);
        });
    }
    test(`lecture ${mode} d'une seconde référence de média cassée`, async (t) => {
        const f = await fixture(t);
        await f.write(
            pageDocument([pageModel('Messages'), pageModel('Absente')], {
                strict,
            })
        );
        const result = f.run(
            strict ? f.paths : [...f.paths, '--service', 'lanterne']
        );
        assert.match(
            result.stderr,
            /responses\/200\/content\/application\/json\/schema.*unresolved schema Absente/
        );
        if (strict) {
            assert.equal(result.status, 1);
            await assert.rejects(readFile(f.output), { code: 'ENOENT' });
        } else {
            assert.equal(result.status, 0, result.stderr);
            assert.deepEqual(
                (await f.contract()).operations.map(({ id }) => id),
                ['etat']
            );
        }
    });
}

for (const shared of [false, true]) {
    test(`lecture de corps en ligne ${shared ? 'identiques' : 'distincts'} dans les deux ordres`, async (t) => {
        const f = await fixture(t);
        const inlineMessages = { ...messages, items: { type: 'object' } };
        const read = (reversed) =>
            readPage(
                f,
                pageDocument([shared ? card : inlineMessages, card], {
                    reversed,
                }),
                false
            );
        const { contract, bodies } = await read(false);
        assert.deepEqual(
            bodies.map(({ model_id }) => model_id),
            shared
                ? ['get-pages-page-200', 'get-pages-page-200']
                : [
                      'get-pages-page-200-application-a2ui-json',
                      'get-pages-page-200-application-json',
                  ]
        );
        const models = bodies.map(({ model_id }) =>
            contract.models.find(({ id }) => id === model_id)
        );
        assert.deepEqual(
            models.map(({ kind }) => kind),
            [shared ? 'object' : 'array', 'object']
        );
        const reversed = await read(true);
        assert.deepEqual(reversed.bodies, bodies);
        assert.deepEqual(reversed.contract.models, contract.models);
    });
}
