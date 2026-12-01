// Lot 2, commit 9 (conception v1 § 4.4 point 5 ; remise de l'étape C,
// L-9-3) : TÉLÉCHARGEMENT d'un fichier par une lecture list-query v2 au
// profil extérieur (`result: { kind: 'file' }`, aucun `read_model`).
// Définition, modèle compilé, validateur, rendu (cinq fichiers, décodeur
// exécuté sous Node), conformité publiée, refus d'une page qui charge un
// fichier. La source et la façade Angular sont éprouvées par la spec de pile
// `entity-files.spec.ts`, l'enregistrement sous la CSP réelle par la preuve
// navigateur du commit.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import {
    compileListQueryV2ExecutionModel,
    validateListQueryV2ExecutionModel,
} from './core/list-query-v2-compiler.mjs';
import { compilePageExecutionPlan } from './core/page-execution-plan.mjs';
import { externalConformanceFixture } from './list-query-v2-targets.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderListQueryConformanceSpec } from './renderers/angular-list-query-conformance-spec.mjs';
import { pascalCase } from './renderers/shared.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
    sessionArtifact,
} from './test-support/application-session-fixture.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';
import { entityFileDefinitions } from './test-support/session-file-fixture.mjs';

function backendOf(domain, edit = undefined) {
    const { contract, uri } = entityCommandContract(domain);
    edit?.(contract, domain);
    const document = bytesOf(contract);
    return {
        contract,
        document,
        uri,
        sha256: createHash('sha256').update(document).digest('hex'),
    };
}
const retrieveOf = (contract, domain) =>
    contract.operations.find((entry) => entry.id === `${domain}-retrieve`);

function compileFile(backend, domain, edit = undefined, profile = 'external') {
    const definition = entityFileDefinitions(backend, domain).retrieve;
    edit?.(definition.operations[0], backend.contract);
    return compileListQueryV2ExecutionModel({
        definition,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
        profile,
    });
}

test('L-9-3 : le modèle compilé d’une lecture de fichier', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain);
        const model = compileFile(backend, domain);
        const [query] = model.queries;
        const operation = retrieveOf(backend.contract, domain);
        assert.deepEqual(query.port.output, { kind: 'file' });
        assert.deepEqual(query.transport.result, { kind: 'file' });
        assert.equal(
            query.transport.media_type,
            operation.responses[0].body.media_type
        );
        assert.deepEqual(query.transport.envelope, { kind: 'none' });
        assert.equal(query.read_model, null);
        assert.deepEqual(query.wire_model, {
            id: operation.responses[0].body.model_id,
            unknown_fields: 'ignore',
            fields: [],
        });
        assert.equal(query.transport.collection_model_id, query.wire_model.id);
        assert.deepEqual(query.controller.states, [
            'idle',
            'loading',
            'success',
            'error',
        ]);
        assert.deepEqual(query.controller.commands, ['save']);
        assert.deepEqual(validateListQueryV2ExecutionModel(model), []);
    }
});

test('L-9-3 : définitions refusées, nommées', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain);
        const cases = [
            [
                'modèle de lecture déclaré',
                (entry) => {
                    entry.read_model = {
                        id: 'file-projection',
                        description: 'Refused.',
                        fields: [{ name: 'x', source_field: 'x' }],
                    };
                },
                /LIST_QUERY_FILE_READ_MODEL/,
            ],
            [
                'liste d’une réponse binaire',
                (entry) => {
                    delete entry.result;
                    entry.read_model = {
                        id: 'file-projection',
                        description: 'Refused.',
                        fields: [{ name: 'x', source_field: 'x' }],
                    };
                },
                /LIST_QUERY_FILE_RESULT: a binary or non-JSON response is read with result file/,
            ],
            [
                'profil interne',
                undefined,
                /requires (the external profile for its result|unsupported parameters)/,
                'internal',
            ],
        ];
        for (const [label, edit, expected, profile] of cases)
            assert.throws(
                () => compileFile(backend, domain, edit, profile),
                expected,
                `${domain} ${label}`
            );
        const json = entityReadDefinitions(backend, domain).inspect;
        delete json.operations[0].read_model;
        assert.throws(
            () =>
                compileListQueryV2ExecutionModel({
                    definition: json,
                    backendContractDocument: backend.document,
                    backendContractUri: backend.uri,
                    profile: 'external',
                }),
            /LIST_QUERY_FILE_READ_MODEL/,
            `${domain} fiche sans modèle de lecture`
        );
        json.operations[0].result = { kind: 'file' };
        assert.throws(
            () =>
                compileListQueryV2ExecutionModel({
                    definition: json,
                    backendContractDocument: backend.document,
                    backendContractUri: backend.uri,
                    profile: 'external',
                }),
            /LIST_QUERY_FILE_RESULT: a file result requires a scalar binary response model/,
            `${domain} fichier d’une réponse JSON`
        );
    }
});

test('L-9-3 : un fichier se lit au profil extérieur seulement', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain, (contract) => {
            const operation = retrieveOf(contract, domain);
            operation.path = '/files/latest';
            operation.request.parameters = [];
        });
        assert.throws(
            () =>
                compileFile(
                    backend,
                    domain,
                    (entry) => {
                        delete entry.input;
                    },
                    'internal'
                ),
            /requires the external profile for its result/,
            domain
        );
    }
});

test('L-9-3 : une lecture de liste d’une réponse non JSON est refusée', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain, (contract) => {
            contract.operations.find(
                (entry) => entry.id === `${domain}-browse`
            ).responses[0].body.media_type = 'text/csv';
        });
        assert.throws(
            () =>
                compileListQueryV2ExecutionModel({
                    definition: entityReadDefinitions(backend, domain).browse,
                    backendContractDocument: backend.document,
                    backendContractUri: backend.uri,
                    profile: 'external',
                }),
            /LIST_QUERY_FILE_RESULT: a binary or non-JSON response is read with result file/,
            domain
        );
    }
});

test('L-9-3 : réponse de fichier mal déclarée au contrat, refusée', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const body = (contract) =>
            retrieveOf(contract, domain).responses[0].body;
        for (const [label, edit, expected] of [
            [
                'type de média à paramètre',
                (contract) => {
                    body(contract).media_type += '; q=1';
                },
                /binary media type essence/,
            ],
            [
                'type de média JSON',
                (contract) => {
                    body(contract).media_type = 'application/problem+json';
                },
                /binary media type essence/,
            ],
            [
                'enveloppe',
                (contract) => {
                    body(contract).envelope = {
                        kind: 'object',
                        error_field: 'error',
                        message_field: 'message',
                        data_field: 'data',
                    };
                },
                /a file result has no envelope/,
            ],
            [
                'modèle texte',
                (contract) => {
                    contract.models.find(
                        (entry) => entry.id === body(contract).model_id
                    ).type = { kind: 'primitive', name: 'string' };
                },
                /scalar binary response model/,
            ],
        ])
            assert.throws(
                () => compileFile(backendOf(domain, edit), domain),
                expected,
                `${domain} ${label}`
            );
    }
});

test('L-9-3 : le validateur refuse un modèle de fichier altéré', () => {
    const model = compileFile(backendOf('observatory'), 'observatory');
    const cases = [
        [
            'sortie',
            (query) =>
                (query.port.output = { kind: 'list', item_model_id: 'x' }),
        ],
        [
            'sortie à clé en trop',
            (query) => (query.port.output.item_model_id = 'x'),
        ],
        [
            'résultat à clé en trop',
            (query) => (query.transport.result.items_field = 'x'),
        ],
        ['fil à clé en trop', (query) => (query.wire_model.description = 'x')],
        [
            'type de média non texte',
            (query) => (query.transport.media_type = ['image/png']),
        ],
        [
            'modèle de lecture',
            (query) =>
                (query.read_model = { id: 'x', description: 'x', fields: [] }),
        ],
        [
            'champ du fil',
            (query) => query.wire_model.fields.push({ name: 'x' }),
        ],
        [
            'type JSON',
            (query) => (query.transport.media_type = 'application/json'),
        ],
        [
            'enveloppe',
            (query) => (query.transport.envelope = { kind: 'object' }),
        ],
        [
            'modèle lié',
            (query) => (query.transport.collection_model_id = 'other'),
        ],
        [
            'contrôleur de liste',
            (query) => (query.controller.commands = ['load', 'reload']),
        ],
        [
            'décodeur strict',
            (query) => (query.wire_model.unknown_fields = 'reject'),
        ],
    ];
    for (const [label, edit] of cases) {
        const altered = structuredClone(model);
        edit(altered.queries[0]);
        assert.notDeepEqual(
            validateListQueryV2ExecutionModel(altered),
            [],
            label
        );
        // Le contrôleur est jugé par le validateur seul, comme pour toute
        // lecture ; le rendu juge la forme de la sortie et du transport.
        if (label === 'contrôleur de liste') continue;
        assert.throws(
            () =>
                renderAngularExternalListQuery(altered, {
                    module: '@fixture/session',
                    token: 'FIXTURE_SERVICE',
                }),
            undefined,
            label
        );
    }
});

const SESSION_STUB = `export class InvalidPayloadError extends Error {
    constructor(path, expected) { super(path + ' ' + expected); this.name = 'InvalidPayloadError'; }
}
`;

test('L-9-3 : cinq fichiers rendus ; décodeur exécuté : statut, type de média, nom, gel', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain);
        const model = compileFile(backend, domain);
        const [query] = model.queries;
        const { files, queryId } = renderAngularExternalListQuery(model, {
            module: '@fixture/session',
            token: 'FIXTURE_SERVICE',
        });
        assert.deepEqual(
            Object.keys(files).sort(),
            [
                'src/index.ts',
                'src/models.ts',
                `src/${queryId}.decoder.ts`,
                `src/${queryId}.facade.ts`,
                `src/${queryId}.source.ts`,
            ].sort()
        );
        const source = files[`src/${queryId}.source.ts`];
        assert.match(source, /responseType: 'blob'/);
        assert.match(source, /observe: 'response'/);
        assert.match(source, /pathParameterValueAdmitted/);
        assert.match(
            files[`src/${queryId}.facade.ts`],
            /link\.download = file\.fileName \?\? /
        );
        const root = await mkdtemp(join(tmpdir(), 'file-read-'));
        t.after(() => rm(root, { recursive: true, force: true }));
        await writeFile(join(root, 'session.mjs'), SESSION_STUB);
        const { outputText } = ts.transpileModule(
            files[`src/${queryId}.decoder.ts`],
            {
                compilerOptions: {
                    module: ts.ModuleKind.ESNext,
                    target: ts.ScriptTarget.ES2022,
                },
                reportDiagnostics: false,
            }
        );
        await writeFile(
            join(root, 'decoder.mjs'),
            outputText.replace('"@fixture/session"', "'./session.mjs'")
        );
        const decode = (
            await import(pathToFileURL(join(root, 'decoder.mjs')).href)
        )[`decode${pascalCase(query.id)}Response`];
        const media = query.transport.media_type;
        const headers = (values) => ({ get: (name) => values[name] ?? null });
        const blob = new Blob(['%'], { type: media });
        const file = decode({
            status: 200,
            body: blob,
            headers: headers({
                'Content-Type': `${media.toUpperCase()}; charset=binary`,
                'Content-Disposition':
                    "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.bin",
            }),
        });
        assert.equal(file.blob, blob);
        assert.equal(file.fileName, 'résumé.bin');
        assert.ok(Object.isFrozen(file));
        assert.equal(
            decode({
                status: 200,
                body: blob,
                headers: headers({ 'Content-Type': media }),
            }).fileName,
            null
        );
        for (const [label, response] of [
            [
                'autre type',
                {
                    status: 200,
                    body: blob,
                    headers: headers({ 'Content-Type': 'text/html' }),
                },
            ],
            ['sans type', { status: 200, body: blob, headers: headers({}) }],
            [
                'autre statut',
                {
                    status: 203,
                    body: blob,
                    headers: headers({ 'Content-Type': media }),
                },
            ],
            [
                'sans corps',
                {
                    status: 200,
                    body: null,
                    headers: headers({ 'Content-Type': media }),
                },
            ],
            [
                'corps texte',
                {
                    status: 200,
                    body: '%',
                    headers: headers({ 'Content-Type': media }),
                },
            ],
        ])
            assert.throws(
                () => decode(response),
                (error) => error.name === 'InvalidPayloadError',
                `${domain} ${label}`
            );
        const spec = renderListQueryConformanceSpec(
            query,
            externalConformanceFixture(query, backend.contract)
        );
        assert.match(spec, new RegExp(`decode${pascalCase(query.id)}Response`));
        assert.match(
            spec,
            /un autre type de média, un autre statut ou un corps absent est refusé/
        );
    }
});

// Correction après les relecteurs A et B (B9-09 ; ADR 0109 § 4) : l'aide
// d'enregistrement RENDUE révoque son URL `blob:` après 40 secondes, jamais
// avant. Éprouvée ici, hors du banc de pile (qui remplace
// `URL.revokeObjectURL` par une fonction vide) : la fonction rendue est
// transpilée puis exécutée sous Node, minuterie simulée, document réduit au
// lien.
test('ADR 0109 § 4 : l’aide d’enregistrement révoque l’URL blob: après 40 secondes, jamais avant', async (t) => {
    const original = {
        create: URL.createObjectURL,
        revoke: URL.revokeObjectURL,
        document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    };
    t.after(() => {
        URL.createObjectURL = original.create;
        URL.revokeObjectURL = original.revoke;
        if (original.document)
            Object.defineProperty(globalThis, 'document', original.document);
        else delete globalThis.document;
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { files, queryId } = renderAngularExternalListQuery(
            compileFile(backendOf(domain), domain),
            { module: '@fixture/session', token: 'FIXTURE_SERVICE' }
        );
        const facade = files[`src/${queryId}.facade.ts`];
        const start = facade.indexOf('export function saveDownloadedFile(');
        const end = facade.indexOf('\n}\n', start);
        assert.ok(start >= 0 && end > start, `${domain} : aide rendue`);
        const { outputText } = ts.transpileModule(
            facade.slice(start, end + 3),
            {
                compilerOptions: {
                    module: ts.ModuleKind.ESNext,
                    target: ts.ScriptTarget.ES2022,
                },
            }
        );
        const { saveDownloadedFile } = await import(
            `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
        );
        const events = [];
        const url = `blob:fixture/${domain}`;
        URL.createObjectURL = (blob) => {
            events.push(['create', blob.type]);
            return url;
        };
        URL.revokeObjectURL = (value) => events.push(['revoke', value]);
        globalThis.document = {
            createElement: (tag) => {
                events.push(['element', tag]);
                return {
                    click() {
                        events.push(['click', this.href, this.download]);
                    },
                };
            },
        };
        saveDownloadedFile(
            { blob: new Blob(['%']), fileName: 'résumé.bin' },
            queryId
        );
        assert.deepEqual(events, [
            ['create', 'application/octet-stream'],
            ['element', 'a'],
            ['click', url, 'résumé.bin'],
        ]);
        const revoked = () => events.filter(([kind]) => kind === 'revoke');
        t.mock.timers.tick(39_999);
        assert.deepEqual(revoked(), [], `${domain} : révoquée avant 40 s`);
        t.mock.timers.tick(1);
        assert.deepEqual(
            revoked(),
            [['revoke', url]],
            `${domain} : révocation à 40 s`
        );
    }
});

test('L-9-3 : une page ne charge jamais un fichier (PAGE_FILE_LOAD)', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const data = await createApplicationSessionFixture({ domain });
        t.after(() => rm(data.root, { recursive: true, force: true }));
        const page = [...data.pages.values()].find(
            (entry) => entry.page.loads.length
        );
        const contract = JSON.parse(page.artifact.document.toString('utf8'));
        contract.page.loads[0].operation_ref.operation_id = `${domain}-retrieve`;
        const model = compileFile(entityCommandContract(domain), domain);
        assert.throws(
            () =>
                compilePageExecutionPlan({
                    pageContract: sessionArtifact(page.artifact.uri, contract),
                    actionRequestModels: [...data.actions.values()].map(
                        (entry) => entry.artifact
                    ),
                    listQueryModels: [
                        sessionArtifact(
                            `generated/${domain}-retrieve.json`,
                            model
                        ),
                    ],
                    applicationDesignSchema: data.schemas['application-design'],
                    pageExecutionPlanSchema:
                        data.schemas['page-execution-plan'],
                }),
            new RegExp(
                `PAGE_FILE_LOAD: page load ${contract.page.loads[0].id} reads a file`
            ),
            domain
        );
    }
});
