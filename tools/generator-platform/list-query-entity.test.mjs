// Lot 2, commit 8 (conception v1 § 4.4 points 3 et 4 ; remise de l'étape C,
// L-8-1 à L-8-7) : lectures ÉTENDUES au profil extérieur. Modèle compilé des
// trois lectures de l'entité dans deux domaines ; refus NOMMÉS, chacun par sa
// forme fautive ; falsifications du modèle refusées par le validateur ; le
// profil interne garde sa forme admise.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
    compileListQueryV2ExecutionModel,
    validateListQueryV2ExecutionModel,
} from './core/list-query-v2-compiler.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import {
    entityReadDefinitions,
    READ_ROLES,
} from './test-support/session-entity-read-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';
import { createHash } from 'node:crypto';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Contrat de l'entité, retouché par `edit` ; les définitions sont écrites
// sur le contrat d'origine, puis liées aux octets retouchés.
function setup(domain, edit) {
    const original = entityCommandContract(domain);
    const definitions = entityReadDefinitions(original, domain);
    if (!edit) return { backend: original, definitions };
    const contract = structuredClone(original.contract);
    edit(contract);
    const document = bytesOf(contract);
    const backend = {
        ...original,
        contract,
        document,
        sha256: sha256(document),
    };
    for (const definition of Object.values(definitions))
        definition.backend_contract.sha256 = backend.sha256;
    return { backend, definitions };
}
const compile = (backend, definition, profile = 'external') =>
    compileListQueryV2ExecutionModel({
        definition,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
        profile,
    });
const operationOf = (contract, domain, role) =>
    contract.operations.find((entry) => entry.id === `${domain}-${role}`);
const modelOf = (contract, domain, name) =>
    contract.models.find((entry) => entry.id === `${domain}-${name}`);

test('L-8-1 à L-8-7 : fiche, liste par chemin et requête, page désignée, deux domaines', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { backend, definitions } = setup(domain);
        const models = Object.fromEntries(
            READ_ROLES.map((role) => [
                role,
                compile(backend, definitions[role]),
            ])
        );
        for (const role of READ_ROLES) {
            assert.deepEqual(
                validateListQueryV2ExecutionModel(models[role]),
                [],
                `${domain} ${role}`
            );
            // Déterministe : même définition, même modèle.
            assert.deepEqual(compile(backend, definitions[role]), models[role]);
        }
        const [inspect] = models.inspect.queries;
        assert.deepEqual(inspect.port.output, {
            kind: 'object',
            item_model_id: inspect.read_model.id,
        });
        assert.deepEqual(inspect.transport.result, { kind: 'object' });
        assert.deepEqual(
            inspect.transport.parameters.map(({ in: place, type }) => [
                place,
                type.name,
            ]),
            [['path', domain === 'observatory' ? 'uuid' : 'integer']]
        );
        const [browse] = models.browse.queries;
        assert.deepEqual(
            browse.transport.parameters.map((entry) => entry.in),
            ['path', 'query']
        );
        assert.equal(browse.port.output.kind, 'list');
        const [history] = models.history.queries;
        assert.equal(history.transport.result.kind, 'page');
        assert.equal(
            history.transport.result.items_pointer,
            domain === 'observatory' ? '/entries' : '/data'
        );
        assert.deepEqual(
            Object.values(history.transport.result.page_pointers).map(
                (entry) => entry.type
            ),
            ['integer', 'integer', 'integer', 'integer']
        );
        // Enveloppes des deux domaines : `none` et `object`, croisées.
        assert.deepEqual(
            READ_ROLES.map(
                (role) => models[role].queries[0].transport.envelope.kind
            ),
            domain === 'observatory'
                ? ['none', 'object', 'object']
                : ['object', 'none', 'none']
        );
        // Tous les primitifs lus de la fiche (sauf le champ non lu).
        assert.deepEqual(
            [...new Set(inspect.wire_model.fields.map((f) => f.type.name))]
                .sort()
                .join(','),
            domain === 'observatory'
                ? 'boolean,date,datetime,json,null,number,string,uuid'
                : 'boolean,date,datetime,integer,number,string,uuid'
        );
    }
});

test('L-8-1 : une lecture de forme ancienne ne gagne aucune clé nouvelle', () => {
    const { backend, definitions } = setup('equipment-hire');
    const plain = structuredClone(definitions.browse);
    // Sans paramètre ni résultat désigné : la forme ancienne d'une liste.
    const contract = structuredClone(backend.contract);
    operationOf(contract, 'equipment-hire', 'browse').path = '/v1.0/rentals';
    operationOf(contract, 'equipment-hire', 'browse').request.parameters = [];
    const document = bytesOf(contract);
    delete plain.operations[0].input;
    plain.backend_contract.sha256 = sha256(document);
    const model = compileListQueryV2ExecutionModel({
        definition: plain,
        backendContractDocument: document,
        backendContractUri: backend.uri,
        profile: 'external',
    });
    const [query] = model.queries;
    assert.deepEqual(query.transport.result, { kind: 'list' });
    assert.deepEqual(query.transport.parameters, []);
    assert.deepEqual(Object.keys(query.port.output).sort(), [
        'item_model_id',
        'kind',
    ]);
});

// Refus nommés, chacun par sa forme fautive (contrat retouché).
const REFUSALS = [
    [
        'paramètre de chemin à motif',
        'inspect',
        (contract, domain) => {
            const [parameter] = operationOf(contract, domain, 'inspect').request
                .parameters;
            parameter.type = { kind: 'primitive', name: 'string' };
            parameter.constraints = { pattern: '^[0-9]+$' };
        },
        /LIST_QUERY_EXTERNAL_PATH_PARAMETER: \w+ declares a pattern/,
    ],
    [
        'paramètre de chemin tableau',
        'inspect',
        (contract, domain) => {
            const [parameter] = operationOf(contract, domain, 'inspect').request
                .parameters;
            parameter.type = {
                kind: 'array',
                items: { kind: 'primitive', name: 'string' },
            };
            delete parameter.constraints;
        },
        /LIST_QUERY_EXTERNAL_PATH_PARAMETER: \w+ must be a required string, uuid, integer, number or boolean path parameter/,
    ],
    [
        'contrainte non admise sur un paramètre de chemin',
        'browse',
        (contract, domain) => {
            const [parameter] = operationOf(contract, domain, 'browse').request
                .parameters;
            parameter.constraints = { minimum: 1 };
        },
        /LIST_QUERY_EXTERNAL_PATH_PARAMETER: \w+ has unsupported constraint minimum/,
    ],
    [
        'fiche sur un modèle tableau',
        'inspect',
        (contract, domain) => {
            operationOf(
                contract,
                domain,
                'inspect'
            ).responses[0].body.model_id =
                domain === 'observatory'
                    ? `${domain}-readings`
                    : `${domain}-rental-rows`;
        },
        /LIST_QUERY_EXTERNAL_OBJECT_RESULT: an object result requires an object response model/,
    ],
    [
        'pointeur des lignes vers un entier',
        'history',
        (contract, domain) => {
            const page = modelOf(
                contract,
                domain,
                domain === 'observatory' ? 'log-page' : 'rental-history'
            );
            page.fields[0].type = { kind: 'primitive', name: 'integer' };
        },
        /LIST_QUERY_EXTERNAL_PAGE_POINTER: items pointer \/\w+: items field must be an array or an array model/,
    ],
    [
        'pointeur de méta vers un texte',
        'history',
        (contract, domain) => {
            const meta = modelOf(
                contract,
                domain,
                domain === 'observatory' ? 'paging' : 'history-meta'
            );
            meta.fields[3].type = { kind: 'primitive', name: 'string' };
        },
        /LIST_QUERY_EXTERNAL_PAGE_POINTER: totalItems pointer \/\w+\/\w+ must reach a required non-null integer/,
    ],
    [
        'pointeur qui traverse un objet nullable',
        'history',
        (contract, domain) => {
            const page = modelOf(
                contract,
                domain,
                domain === 'observatory' ? 'log-page' : 'rental-history'
            );
            page.fields[1].nullable = true;
        },
        /LIST_QUERY_EXTERNAL_PAGE_POINTER: currentPage pointer \/\w+\/\w+ crosses \w+, not a required object field/,
    ],
    [
        'champ lu binaire',
        'inspect',
        (contract, domain) => {
            const sheet = modelOf(
                contract,
                domain,
                domain === 'observatory' ? 'instrument-sheet' : 'rental-sheet'
            );
            sheet.fields[1].type = { kind: 'primitive', name: 'binary' };
            delete sheet.fields[1].constraints;
        },
        /LIST_QUERY_EXTERNAL_READ_TYPE: read field \w+ has type primitive:binary without a socle decoder/,
    ],
];

test('refus nommés : chaque forme fautive, deux domaines', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [label, role, edit, message] of REFUSALS) {
            const { backend, definitions } = setup(domain, (contract) =>
                edit(contract, domain)
            );
            assert.throws(
                () => compile(backend, definitions[role]),
                message,
                `${domain} : ${label}`
            );
        }
});

test('pointeurs de la définition : syntaxe, distinction, résolution', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { backend, definitions } = setup(domain);
        const base = definitions.history;
        for (const [label, edit, message] of [
            [
                'pointeur relatif',
                (result) => (result.items_pointer = 'entries'),
                /is not a JSON pointer/,
            ],
            [
                'deux méta au même pointeur',
                (result) =>
                    (result.page_pointers.lastPage =
                        result.page_pointers.currentPage),
                /pointers must be distinct/,
            ],
            [
                'pointeur de méta absent',
                (result) => delete result.page_pointers.pageSize,
                /items and four page pointers are required/,
            ],
            [
                'champ inexistant',
                (result) =>
                    (result.page_pointers.totalItems = `${result.page_pointers.totalItems}x`),
                /totalItems pointer .* must reach a required non-null integer/,
            ],
        ]) {
            const definition = structuredClone(base);
            edit(definition.operations[0].result);
            assert.throws(
                () => compile(backend, definition),
                new RegExp(
                    `LIST_QUERY_EXTERNAL_PAGE_POINTER: .*${message.source}`
                ),
                `${domain} : ${label}`
            );
        }
    }
});

test('profil interne : fiche, page désignée et chemin typé refusés', () => {
    const { backend, definitions } = setup('observatory');
    assert.throws(
        () => compile(backend, definitions.inspect, 'internal'),
        /requires an unsupported parameter; only the proven path or typed query shapes are accepted/
    );
    const { backend: other, definitions: plain } = setup('equipment-hire');
    assert.throws(
        () => compile(other, plain.history, 'internal'),
        /requires the external profile for its result/
    );
    assert.throws(
        () => compile(other, plain.browse, 'internal'),
        /requires unsupported parameters/
    );
});

test('validateur du modèle : falsifications des formes étendues refusées', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { backend, definitions } = setup(domain);
        const inspect = compile(backend, definitions.inspect);
        const history = compile(backend, definitions.history);
        const browse = compile(backend, definitions.browse);
        for (const [label, model, forge, message] of [
            [
                'fiche à clé de plus',
                inspect,
                (query) => (query.transport.result.extra = true),
                /port.output: does not match read model/,
            ],
            [
                'sortie liste d’un résultat objet',
                inspect,
                (query) => (query.port.output.kind = 'list'),
                /port.output: does not match read model/,
            ],
            [
                'pointeurs confondus',
                history,
                (query) =>
                    (query.transport.result.page_pointers.lastPage.pointer =
                        query.transport.result.items_pointer),
                /port.output: does not match read model/,
            ],
            [
                'méta non entière',
                history,
                (query) =>
                    (query.transport.result.page_pointers.pageSize.type =
                        'string'),
                /port.output: does not match read model/,
            ],
            [
                'paramètre de chemin tableau',
                browse,
                (query) => {
                    const type = {
                        kind: 'array',
                        items: { kind: 'primitive', name: 'string' },
                    };
                    query.transport.parameters[0].type = type;
                    query.port.input.fields[0].type = structuredClone(type);
                },
                /invalid path binding/,
            ],
            [
                'gabarit au paramètre non lié (O-C5a-2)',
                browse,
                (query) =>
                    (query.transport.path = query.transport.path.replace(
                        /\{\w+\}/,
                        '{other}'
                    )),
                /LIST_QUERY_EXTERNAL_PATH_NOT_CANONICAL/,
            ],
            [
                'champ lu binaire',
                inspect,
                (query) =>
                    (query.wire_model.fields[0].type = {
                        kind: 'primitive',
                        name: 'binary',
                    }),
                /LIST_QUERY_EXTERNAL_READ_TYPE/,
            ],
        ]) {
            const forged = structuredClone(model);
            forge(forged.queries[0]);
            assert.match(
                validateListQueryV2ExecutionModel(forged).join('\n'),
                message,
                `${domain} : ${label}`
            );
        }
    }
});

// La garde du rendu refuse aussi une forme étendue falsifiée (défense en
// profondeur, après le validateur du modèle).
test('garde du rendu : formes étendues falsifiées refusées', () => {
    const { backend, definitions } = setup('observatory');
    const binding = { module: '@fixture/session', token: 'FIXTURE_SERVICE' };
    const inspect = compile(backend, definitions.inspect);
    const browse = compile(backend, definitions.browse);
    for (const [label, model, forge, message] of [
        [
            'paramètre de chemin tableau',
            browse,
            (query) => {
                const type = {
                    kind: 'array',
                    items: { kind: 'primitive', name: 'string' },
                };
                query.transport.parameters[0].type = type;
                query.port.input.fields[0].type = structuredClone(type);
            },
            /requires the proven single non-empty string path input or typed query parameters/,
        ],
        [
            'fiche à clé de plus',
            inspect,
            (query) => (query.transport.result.extra = true),
            /uses an unsupported result shape/,
        ],
        [
            'enveloppe à statut',
            inspect,
            (query) => (query.transport.envelope = { kind: 'status-object' }),
            /requires the proven JSON object envelope/,
        ],
        [
            'champ lu de type inconnu',
            inspect,
            (query) =>
                (query.wire_model.fields[0].type = {
                    kind: 'primitive',
                    name: 'binary',
                }),
            /LIST_QUERY_EXTERNAL_READ_TYPE|unsupported wire primitive/,
        ],
    ]) {
        const forged = structuredClone(model);
        forge(forged.queries[0]);
        assert.throws(
            () => renderAngularExternalListQuery(forged, binding),
            message,
            label
        );
    }
});
