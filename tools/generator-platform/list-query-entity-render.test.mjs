// Lot 2, commit 8 (remise de l'étape C, L-8-2 à L-8-7) : le TypeScript RENDU
// d'une lecture étendue, transpilé puis exécuté sous Node, sans Angular :
// décodeur (fiche, liste, page désignée, enveloppes, tous les primitifs lus)
// et chemin de la requête (types, contraintes, règle R0 ; les DEUX profils).
// La source Angular complète est prouvée par la spec de pile
// `list-query-entity.spec.ts`, le typage et le lint par
// `list-query-entity-native.test.mjs`.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { sampleResponse } from './core/list-query-conformance.mjs';
import { compileListQueryV2ExecutionModel } from './core/list-query-v2-compiler.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderAngularListQueryV2 } from './renderers/angular-list-query-v2-renderer.mjs';
import { pascalCase } from './renderers/shared.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';

const SESSION_STUB = `export class InvalidPayloadError extends Error {
    constructor(path, expected) { super(path + ' ' + expected); this.name = 'InvalidPayloadError'; this.path = path; this.expected = expected; }
}
export class ServerResponseError extends Error {
    constructor(message) { super(message); this.name = 'ServerResponseError'; }
}
`;
const transpile = (source) =>
    ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
        reportDiagnostics: false,
    }).outputText;

function compiled(domain) {
    const backend = entityCommandContract(domain);
    const definitions = entityReadDefinitions(backend, domain);
    return Object.fromEntries(
        Object.entries(definitions).map(([role, definition]) => [
            role,
            compileListQueryV2ExecutionModel({
                definition,
                backendContractDocument: backend.document,
                backendContractUri: backend.uri,
                profile: 'external',
            }),
        ])
    );
}

// Modules rendus : décodeur exécutable, et `requestPath` extrait de la
// source rendue (ses fonctions pures, de `invalidInput` à la classe).
async function loadRendered(t, model, render = 'external') {
    const [query] = model.queries;
    const files =
        render === 'external'
            ? renderAngularExternalListQuery(model, {
                  module: '@fixture/session',
                  token: 'FIXTURE_SERVICE',
              }).files
            : renderAngularListQueryV2(model, {
                  services: {
                      [query.transport.service_id]: {
                          module: '@fixture/session',
                          token: 'FIXTURE_SERVICE',
                      },
                  },
              }).files;
    const root = await mkdtemp(join(tmpdir(), 'read-render-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(join(root, 'session.mjs'), SESSION_STUB);
    const relink = (text) =>
        text
            .replaceAll("'@fixture/session'", "'./session.mjs'")
            .replace(/from '@[^']+\/shared-domain'/g, "from './session.mjs'");
    const decoderPath = `src/${query.id}.decoder.ts`;
    let decoder;
    if (files[decoderPath]) {
        await writeFile(
            join(root, 'decoder.mjs'),
            relink(transpile(files[decoderPath]))
        );
        decoder = await import(pathToFileURL(join(root, 'decoder.mjs')).href);
    }
    const source = files[`src/${query.id}.source.ts`];
    const start = source.indexOf('function invalidInput(');
    const end = source.indexOf('\n@Service');
    let request;
    // Étape D, reprise D-0 : `requestParams` (paramètres de requête) est
    // exécuté avec un `HttpParams` minimal, immuable comme celui d'Angular.
    const params = source.includes('function requestParams(');
    const path = source.includes('function requestPath(');
    if (start >= 0 && (path || params)) {
        const httpParams = params
            ? `class HttpParams {
    constructor(entries = []) { this.entries = Object.freeze(entries); }
    set(name, value) { return new HttpParams([...this.entries.filter(([key]) => key !== name), [name, value]]); }
}
`
            : '';
        const snippet = `import { InvalidPayloadError } from './session.mjs';\n${httpParams}${source.slice(start, end)}\nexport { ${[path ? 'requestPath' : '', params ? 'requestParams' : ''].filter(Boolean).join(', ')} };\n`;
        await writeFile(join(root, 'request.mjs'), transpile(snippet));
        request = await import(pathToFileURL(join(root, 'request.mjs')).href);
    }
    return {
        query,
        files,
        decode: decoder?.[`decode${pascalCase(query.id)}Response`],
        requestPath: request?.requestPath,
        requestParams: request?.requestParams,
    };
}

const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';
const envelope = (query, data, names) =>
    query.transport.envelope.kind === 'object'
        ? {
              [query.transport.envelope.error_field]: names?.error ?? false,
              [query.transport.envelope.message_field]: names?.message ?? 'OK',
              [query.transport.envelope.data_field]: data,
          }
        : data;
const SHEETS = {
    observatory: {
        id: UUID,
        label: 'Main mirror',
        aperture: 12.5,
        mode: 'survey',
        calibrated_on: '2000-02-29',
        commissioned_at: '2024-03-01T23:59:59.5+02:00',
        active: true,
        settings: { focus: [1, 2, { deep: 'x' }] },
        legacy: null,
        revision: 3,
    },
    'equipment-hire': {
        ref: 7,
        returned: false,
        starts_at: '2025-12-31T00:00:00Z',
        ends_on: null,
        deposit: 99.5,
        code: UUID,
        label: 'Ladder',
        extras: null,
    },
};

test('L-8-4, L-8-5, L-8-6 : fiche décodée, gelée, champs lus seuls, enveloppes none et object', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, decode } = await loadRendered(
            t,
            compiled(domain).inspect
        );
        const sheet = SHEETS[domain];
        const record = decode(envelope(query, { ...sheet, ignored: 1 }));
        assert.ok(Object.isFrozen(record));
        assert.deepEqual(
            Object.keys(record).sort(),
            query.read_model.fields.map((field) => field.name).sort()
        );
        // Copie JSON : un objet décodé n'a pas de prototype.
        for (const field of query.read_model.fields)
            assert.deepEqual(
                JSON.parse(JSON.stringify(record[field.name])),
                sheet[field.source_field],
                field.name
            );
        if (domain === 'observatory') {
            // JSON borné : copie gelée, sans prototype.
            assert.ok(Object.isFrozen(record.settingsRead));
            assert.equal(Object.getPrototypeOf(record.settingsRead), null);
            assert.ok(Object.isFrozen(record.settingsRead.focus[2]));
            // Champ facultatif absent : admis.
            const { settings: _settings, ...without } = sheet;
            void _settings;
            assert.equal(decode(without).settingsRead, undefined);
        } else {
            // Enveloppe object : drapeau d'erreur levé.
            assert.throws(
                () =>
                    decode(
                        envelope(query, sheet, { error: true, message: 'no' })
                    ),
                (error) => error?.name === 'ServerResponseError'
            );
        }
    }
});

test('L-8-6 : chaque primitif lu est jugé, valeur fautive refusée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, decode } = await loadRendered(
            t,
            compiled(domain).inspect
        );
        const sheet = SHEETS[domain];
        const cases =
            domain === 'observatory'
                ? [
                      ['id', 'pas-un-uuid'],
                      ['label', ''],
                      ['label', 'x'.repeat(65)],
                      ['aperture', '1'],
                      ['aperture', Number.NaN],
                      ['aperture', 1001],
                      ['mode', 'other'],
                      ['calibrated_on', '2000-02-30'],
                      ['calibrated_on', '1999-02-29'],
                      ['calibrated_on', '2000-13-01'],
                      ['commissioned_at', '2024-03-01T24:00:00Z'],
                      ['commissioned_at', '2024-03-01T23:59:60Z'],
                      ['commissioned_at', '2024-03-01 23:59:59Z'],
                      ['active', 'true'],
                      [
                          'settings',
                          {
                              deep: Array(501)
                                  .fill(0)
                                  .reduce((acc) => [acc], 0),
                          },
                      ],
                      ['legacy', 'x'],
                      ['legacy', undefined],
                  ]
                : [
                      ['ref', 7.5],
                      ['returned', 0],
                      ['starts_at', '2025-02-29T00:00:00Z'],
                      ['ends_on', '2025-04-31'],
                      ['deposit', 'x'],
                      ['code', UUID.toUpperCase().replace('-', '')],
                      ['label', 'x'.repeat(129)],
                  ];
        if (domain === 'observatory') {
            for (const accepted of [
                'x'.repeat(1000000),
                Array(10000).fill('entry'),
            ]) {
                assert.deepEqual(
                    decode(envelope(query, { ...sheet, settings: accepted }))
                        .settingsRead,
                    accepted
                );
            }
        }
        for (const [name, value] of cases) {
            const payload = { ...sheet, [name]: value };
            if (value === undefined) delete payload[name];
            assert.throws(
                () => decode(envelope(query, payload)),
                (error) => error?.name === 'InvalidPayloadError',
                `${domain} ${name} ${JSON.stringify(value)?.slice(0, 40)}`
            );
        }
        // Le 29 février 0000 est un jour du calendrier (année bissextile).
        if (domain === 'observatory')
            assert.equal(
                decode({ ...sheet, calibrated_on: '0000-02-29' })
                    .calibratedOnRead,
                '0000-02-29'
            );
    }
});

test('L-8-7 : page désignée par pointeurs, lignes et méta décodées, gelées', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, decode } = await loadRendered(
            t,
            compiled(domain).history
        );
        const row =
            domain === 'observatory'
                ? { at: '2024-01-01T00:00:00Z', message: 'ok', level: 2 }
                : { ref: 1, label: 'A', active: true };
        const body =
            domain === 'observatory'
                ? {
                      entries: [row, row],
                      paging: { page: 1, pages: 3, size: 2, count: 6 },
                  }
                : {
                      data: [row],
                      meta: {
                          current_page: 2,
                          last_page: 2,
                          per_page: 1,
                          total: 2,
                      },
                      links: { next: null },
                  };
        const page = decode(envelope(query, body));
        assert.ok(Object.isFrozen(page) && Object.isFrozen(page.items));
        assert.ok(page.items.every((item) => Object.isFrozen(item)));
        assert.deepEqual(
            [page.currentPage, page.lastPage, page.pageSize, page.totalItems],
            domain === 'observatory' ? [1, 3, 2, 6] : [2, 2, 1, 2]
        );
        assert.equal(page.items.length, domain === 'observatory' ? 2 : 1);
        const meta = domain === 'observatory' ? 'paging' : 'meta';
        const total = domain === 'observatory' ? 'count' : 'total';
        for (const forged of [
            { ...body, [meta]: { ...body[meta], [total]: '6' } },
            { ...body, [meta]: { ...body[meta], [total]: undefined } },
            { ...body, [meta]: null },
            {
                ...body,
                [domain === 'observatory' ? 'entries' : 'data']: {},
            },
        ])
            assert.throws(
                () => decode(envelope(query, forged)),
                (error) => error?.name === 'InvalidPayloadError'
            );
    }
});

test('L-8-2, L-8-3 : chemin typé, contraintes et règle R0, refus sans adresse', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const models = compiled(domain);
        const inspect = await loadRendered(t, models.inspect);
        const browse = await loadRendered(t, models.browse);
        const invalid = (requestPath, input, label) =>
            assert.throws(
                () => requestPath(input),
                (error) => error?.name === 'InvalidPayloadError',
                `${domain} ${label}`
            );
        const [pathBinding] = browse.query.transport.parameters;
        const text = (value) => ({ [pathBinding.source_field]: value });
        for (const value of [
            '',
            '.',
            '..',
            'a/b',
            'a\\b',
            '50%',
            'a;b',
            '％',
            '；',
            'a\tb',
            '\uD800',
        ])
            invalid(browse.requestPath, text(value), JSON.stringify(value));
        for (const value of [
            '+15550100123',
            'agent@example.test',
            "O'Brien",
            'réseau',
        ])
            assert.equal(
                browse.requestPath(text(value)),
                browse.query.transport.path.replace(
                    `{${pathBinding.name}}`,
                    encodeURIComponent(value)
                ),
                value
            );
        const [idBinding] = inspect.query.transport.parameters;
        const id = (value) => ({ [idBinding.source_field]: value });
        if (domain === 'observatory') {
            invalid(inspect.requestPath, id('pas-un-uuid'), 'uuid');
            invalid(inspect.requestPath, id(42), 'uuid nombre');
            assert.equal(inspect.requestPath(id(UUID)), `/instruments/${UUID}`);
        } else {
            invalid(inspect.requestPath, id(1.5), 'entier');
            invalid(inspect.requestPath, id(0), 'minimum');
            invalid(inspect.requestPath, id('7'), 'texte');
            assert.equal(inspect.requestPath(id(7)), '/v1.0/rentals/7');
            // Correction A-2, A-3, B-1 : un entier de chemin est SÛR ; au-delà,
            // aucune adresse (jamais `…992` pour `…993`, ni `1e%2B21`).
            for (const value of [2 ** 53, Number('9007199254740993'), 1e21])
                invalid(
                    inspect.requestPath,
                    id(value),
                    `entier non sûr ${value}`
                );
            assert.equal(
                inspect.requestPath(id(Number.MAX_SAFE_INTEGER)),
                '/v1.0/rentals/9007199254740991'
            );
        }
    }
});

test('décision 3 : le chemin du profil INTERNE passe aussi par R0', async (t) => {
    const definition = JSON.parse(
        await readFile(
            new URL(
                './fixtures/request-action-types.v2.definition.json',
                import.meta.url
            ),
            'utf8'
        )
    );
    const document = await readFile(
        new URL(
            './fixtures/request-action-types.backend-contract.json',
            import.meta.url
        )
    );
    const model = compileListQueryV2ExecutionModel({
        definition,
        backendContractDocument: document,
        backendContractUri: definition.backend_contract.uri,
    });
    const { query, requestPath } = await loadRendered(t, model, 'internal');
    const [binding] = query.transport.parameters;
    for (const value of ['..', '.', 'a/b', '%2e%2e', '；'])
        assert.throws(
            () => requestPath({ [binding.source_field]: value }),
            (error) => error?.name === 'InvalidPayloadError',
            value
        );
    assert.equal(
        requestPath({ [binding.source_field]: 'a b' }),
        query.transport.path.replace(`{${binding.name}}`, 'a%20b')
    );
});

// Étape D, reprise D-0 (validation de l'étape C, réserve (c) ; ADR 0108) : un
// paramètre de REQUÊTE entier est un entier SÛR. La lecture « history » des
// deux domaines a un entier de requête facultatif borné en bas seulement
// (`minimum: 1`) : seule la règle de l'entier sûr refuse `2^53` et au-delà,
// que `String` enverrait sous une autre valeur (`…993` → `…992`, `1e+21`).
test('D-0 : un paramètre de requête entier est un entier sûr, sinon refusé sans paramètre', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, requestParams } = await loadRendered(
            t,
            compiled(domain).history
        );
        const [binding] = query.transport.parameters.filter(
            (parameter) => parameter.in === 'query'
        );
        assert.equal(binding.type.name, 'integer', domain);
        assert.equal(binding.constraints.maximum, undefined, domain);
        const sent = (value) => [
            ...requestParams({ [binding.source_field]: value }).entries,
        ];
        assert.deepEqual(
            [...requestParams({}).entries],
            [],
            `${domain} : facultatif absent, rien d'envoyé`
        );
        for (const value of [1, 3, Number.MAX_SAFE_INTEGER])
            assert.deepEqual(
                sent(value),
                [[binding.name, String(value)]],
                `${domain} : entier de requête sûr ${value} admis`
            );
        for (const value of [
            2 ** 53,
            Number('9007199254740993'),
            1e21,
            Number.MAX_SAFE_INTEGER + 2,
        ])
            assert.throws(
                () => sent(value),
                (error) =>
                    error?.name === 'InvalidPayloadError' &&
                    error.expected === 'integer',
                `${domain} : entier de requête non sûr ${value} refusé`
            );
    }
});

// La réponse d'exemple de la composition (spec de contrat d'une page) se
// décode, pour chaque forme étendue et chaque enveloppe.
test('exemple de réponse de la composition : décodé pour chaque lecture étendue', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [role, model] of Object.entries(compiled(domain))) {
            const { query, decode } = await loadRendered(t, model);
            const decoded = decode(sampleResponse(query));
            assert.ok(Object.isFrozen(decoded), `${domain} ${role}`);
            if (query.transport.result.kind === 'page')
                assert.equal(decoded.items.length, 1, `${domain} ${role}`);
        }
});
