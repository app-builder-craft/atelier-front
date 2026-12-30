// Lot 2, commit 7 (conception v1 § 4.4 point 2 et § 12.14 ligne 3 ; v3 V3.9
// ligne 7 ; remise de l'étape C, L-7-1 à L-7-5) : commandes sur une entité
// existante. Modèle compilé de la définition 2.1.0 ÉTENDUE en place, refus
// NOMMÉS, et validateur du modèle d'exécution.
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';

import {
    compileActionRequestV2ExecutionModel,
    validateActionRequestV2ExecutionModel,
} from './core/action-request-v2-compiler.mjs';
import { isExtendedCommand } from './renderers/action-request-typed-result-renderer.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { bytesOf, digest } from './test-support/session-fixture-contract.mjs';

const primitive = (name) => ({ kind: 'primitive', name });

// Contrat et définitions d'un domaine ; `edit` change le contrat AVANT ses
// octets (la définition suit sa nouvelle empreinte).
function fixture(domain, edit) {
    const base = entityCommandContract(domain);
    const contract = structuredClone(base.contract);
    edit?.(contract);
    const document = bytesOf(contract);
    const backend = { ...base, contract, document, sha256: digest(document) };
    return { backend, definitions: entityCommandDefinitions(backend, domain) };
}

function compile(backend, definition) {
    return compileActionRequestV2ExecutionModel({
        definition,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
    });
}

const operationOf = (contract, domain, role) =>
    contract.operations.find((entry) => entry.id === `${domain}-${role}`);
const modelOf = (contract, id) =>
    contract.models.find((entry) => entry.id === id);

test('L-7-1 à L-7-4 : modifier, supprimer, archiver compilent dans les deux domaines', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { backend, definitions } = fixture(domain);
        for (const role of COMMAND_ROLES) {
            const model = compile(backend, definitions[role]);
            assert.equal(model.schema_version, '1.1.0');
            assert.deepEqual(validateActionRequestV2ExecutionModel(model), []);
            // Déterministe : deux compilations, même modèle.
            assert.deepEqual(compile(backend, definitions[role]), model);
            const [action] = model.actions;
            const operation = operationOf(backend.contract, domain, role);
            assert.ok(isExtendedCommand(action), `${domain} ${role}`);
            // L-7-2 : chaque paramètre est lié à un champ d'entrée, typé comme
            // au contrat ; l'adresse reste le gabarit du contrat.
            assert.equal(action.transport.path, operation.path);
            // La clé n'existe que si elle sert.
            assert.equal(
                Object.hasOwn(action.transport, 'parameters'),
                operation.request.parameters.length > 0
            );
            assert.deepEqual(
                action.transport.parameters ?? [],
                operation.request.parameters.map((parameter) => ({
                    name: parameter.name,
                    in: parameter.in,
                    source_field: definitions[
                        role
                    ].operations[0].input.fields.find(
                        (field) =>
                            field[`${parameter.in}_parameter`] ===
                            parameter.name
                    ).name,
                    required: parameter.required,
                    type: parameter.type,
                    ...(parameter.constraints
                        ? { constraints: parameter.constraints }
                        : {}),
                }))
            );
            for (const parameter of action.transport.parameters ?? []) {
                const input = action.port.input.fields.find(
                    (field) => field.name === parameter.source_field
                );
                assert.deepEqual(input.type, parameter.type);
                assert.equal(input.required, parameter.required);
                assert.equal(input.nullable, false);
                assert.ok(
                    !action.request_model.fields.some(
                        (field) => field.source_field === input.name
                    ),
                    'un paramètre ne va jamais au corps'
                );
            }
            // Sans paramètre ni corps (rafraîchir) : entrée vide.
            assert.equal(
                action.port.input.kind,
                operation.request.parameters.length || operation.request.body
                    ? 'object'
                    : 'none'
            );
            if (role === 'modify') {
                // L-7-3 : corps typé (champs du contrat, sans perte), graphe
                // du corps présent puisqu'il sert, résultat décodé.
                const body = modelOf(
                    backend.contract,
                    operation.request.body.model_id
                );
                assert.deepEqual(
                    action.request_model.fields.map((field) => [
                        field.name,
                        field.type,
                        field.required,
                        field.nullable,
                        field.allowed_values,
                        field.constraints,
                    ]),
                    body.fields.map((field) => [
                        field.name,
                        field.type,
                        field.required,
                        field.nullable,
                        field.allowed_values,
                        field.constraints,
                    ])
                );
                assert.ok(action.request_graph.length > 0);
                assert.equal(action.port.output.kind, 'result');
                assert.equal(
                    action.transport.request_media_type,
                    'application/json'
                );
            } else {
                // L-7-4 et L-7-5 : sans corps, succès sans corps, aucun
                // résultat ; aucune clé qui ne sert pas.
                assert.equal(action.request_model.id, null);
                assert.deepEqual(action.request_model.fields, []);
                assert.equal(Object.hasOwn(action, 'request_graph'), false);
                assert.deepEqual(action.port.output, {
                    kind: 'none',
                    model_id: null,
                });
                assert.equal(action.result_model, null);
                assert.equal(action.response_wire_model, null);
                assert.equal(action.transport.success_response_status, 204);
                assert.equal(action.transport.response_media_type, null);
                assert.equal(action.transport.response_model_id, null);
                assert.equal(action.transport.envelope, null);
            }
        }
    }
});

test('L-7-1 : une commande de forme ancienne compile sans aucune clé nouvelle', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const data = await createApplicationSessionFixture({ domain });
        t.after(() => rm(data.root, { recursive: true, force: true }));
        assert.ok(data.actions.size >= 3);
        for (const [id, { model }] of data.actions) {
            const [action] = model.actions;
            assert.equal(isExtendedCommand(action), false, id);
            assert.equal(Object.hasOwn(action.transport, 'parameters'), false);
            assert.equal(Object.hasOwn(action, 'request_graph'), false);
            assert.equal(action.port.output.kind, 'result');
            assert.ok(action.result_model && action.response_wire_model);
        }
    }
});

// Chaque refus nommé, avec la forme fautive qui le provoque (définition ou
// contrat). Le code est celui que rend la validation de la définition.
const REFUSALS = [
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre de chemin requis non lié',
        role: 'remove',
        definition: (definition) => {
            definition.operations[0].input.fields = [];
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre de requête requis non lié',
        role: 'modify',
        contract: (contract, domain) => {
            // L'équipement n'a qu'un paramètre de requête facultatif : il
            // devient requis.
            const query = operationOf(contract, domain, 'modify').request
                .parameters[1];
            query.required = true;
        },
        definition: (definition) => {
            const fields = definition.operations[0].input.fields;
            definition.operations[0].input.fields = fields.filter(
                (field) => field.query_parameter === undefined
            );
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre lié deux fois',
        role: 'remove',
        definition: (definition) => {
            const [field] = definition.operations[0].input.fields;
            definition.operations[0].input.fields.push({
                ...structuredClone(field),
                name: 'again',
            });
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'champ lié à un paramètre inconnu',
        role: 'remove',
        definition: (definition) => {
            definition.operations[0].input.fields.push({
                name: 'unknown',
                query_parameter: 'unknown',
                validations: [],
            });
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre lié au mauvais emplacement',
        role: 'remove',
        definition: (definition) => {
            const [field] = definition.operations[0].input.fields;
            field.query_parameter = field.path_parameter;
            delete field.path_parameter;
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre requis sans la règle « required »',
        role: 'remove',
        definition: (definition) => {
            definition.operations[0].input.fields[0].validations = [];
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre avec une règle de courriel',
        role: 'remove',
        definition: (definition) => {
            definition.operations[0].input.fields[0].validations.push({
                kind: 'format',
                format: 'email',
            });
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre de type tableau au contrat',
        role: 'archive',
        contract: (contract, domain) => {
            const [parameter] = operationOf(contract, domain, 'archive').request
                .parameters;
            parameter.in = 'query';
            parameter.required = true;
            parameter.type = { kind: 'array', items: primitive('string') };
            delete parameter.constraints;
            // Le segment disparaît du gabarit ; la définition, dérivée du
            // contrat modifié, lie le paramètre de requête.
            const operation = operationOf(contract, domain, 'archive');
            operation.path = operation.path.replace(/\/\{[^}]+\}/, '');
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'paramètre à motif (expression du contrat)',
        role: 'remove',
        contract: (contract, domain) => {
            const [parameter] = operationOf(contract, domain, 'remove').request
                .parameters;
            parameter.type = primitive('string');
            parameter.constraints = { pattern: '^[a-z]+$' };
        },
    },
    {
        code: 'AR_GRAPH_PARAMETER',
        label: 'en-tête requis au contrat',
        role: 'remove',
        contract: (contract, domain) => {
            const operation = operationOf(contract, domain, 'remove');
            const header = structuredClone(operation.request.parameters[0]);
            delete header.constraints;
            operation.request.parameters.push({
                ...header,
                name: 'X-Trace',
                in: 'header',
                type: primitive('string'),
            });
        },
    },
    {
        code: 'AR_GRAPH_RESULT',
        label: 'succès sans corps attendu avec un résultat',
        role: 'remove',
        definition: (definition) => {
            definition.operations[0].result_model = {
                id: 'phantom-projection',
                description: 'Impossible result.',
                fields: [{ name: 'phantom', source_field: 'phantom' }],
            };
        },
    },
    {
        code: 'AR_GRAPH_RESULT',
        label: 'succès à corps sans résultat',
        role: 'modify',
        definition: (definition) => {
            delete definition.operations[0].result_model;
        },
    },
    // Commit 9 : un binaire attendu en JSON est refusé par le CONTRAT
    // (`CONTRACT_BINARY_IN_JSON`), avant la commande.
    {
        code: 'AR_GRAPH_BACKEND',
        label: 'champ binaire au corps JSON',
        role: 'modify',
        contract: (contract, domain) => {
            const body = modelOf(contract, `${domain}-entity-update`);
            body.fields[0].type = primitive('binary');
            delete body.fields[0].constraints;
            delete body.fields[0].allowed_values;
        },
    },
    {
        code: 'AR_GRAPH_BACKEND',
        label: 'champ binaire dans un modèle imbriqué du corps JSON',
        role: 'modify',
        contract: (contract, domain) => {
            const nested = modelOf(
                contract,
                domain === 'observatory'
                    ? `${domain}-mount`
                    : `${domain}-window`
            );
            nested.fields[0].type = primitive('binary');
        },
    },
    {
        code: 'AR_GRAPH_BODY',
        label: 'corps facultatif au contrat',
        role: 'modify',
        contract: (contract, domain) => {
            operationOf(contract, domain, 'modify').request.body.required =
                false;
        },
    },
    {
        code: 'AR_GRAPH_BODY',
        label: 'corps de type tableau',
        role: 'modify',
        contract: (contract, domain) => {
            const index = contract.models.length;
            contract.models.push({
                id: `${domain}-entity-list`,
                kind: 'array',
                status: 'planned',
                description: 'Declared fixture model.',
                items: { kind: 'model', model_id: `${domain}-entity-update` },
                evidence: [
                    {
                        source_id: contract.sources[0].id,
                        locator: `/models/${index}`,
                    },
                ],
            });
            operationOf(contract, domain, 'modify').request.body.model_id =
                `${domain}-entity-list`;
        },
    },
];

test('refus nommés : paramètre, résultat, corps (v1 § 12.14 ligne 3)', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const refusal of REFUSALS) {
            const { backend, definitions } = fixture(domain, (contract) =>
                refusal.contract?.(contract, domain)
            );
            const definition = definitions[refusal.role];
            refusal.definition?.(definition, domain);
            assert.throws(
                () => compile(backend, definition),
                (error) =>
                    error.message.endsWith(
                        `invalid definition\n${refusal.code}`
                    ),
                `${domain} : ${refusal.label}`
            );
        }
});

test('le corps d’un refus accepte les types JSON, le succès exige application/json', () => {
    const compileWith = (status, media) => {
        const { backend, definitions } = fixture('observatory', (contract) => {
            operationOf(contract, 'observatory', 'modify').responses.find(
                (response) => response.status === status
            ).body.media_type = media;
        });
        return compile(backend, definitions.modify);
    };
    for (const media of [
        'application/json',
        'application/problem+json',
        'application/vnd.fixture+json',
    ])
        assert.deepEqual(
            validateActionRequestV2ExecutionModel(compileWith(422, media)),
            []
        );
    for (const media of ['text/plain', 'text/html', 'application/pdf'])
        assert.throws(() => compileWith(422, media), /AR_GRAPH_ERRORMEDIA/);
    assert.throws(
        () => compileWith(200, 'application/problem+json'),
        /AR_GRAPH_BINDING/
    );
});

// Le validateur du modèle d'exécution refuse un modèle compilé falsifié,
// chaque fois par la garde qui le nomme.
test('validateur du modèle : falsifications refusées et nommées', () => {
    const { backend, definitions } = fixture('observatory');
    const modify = compile(backend, definitions.modify);
    const remove = compile(backend, definitions.remove);
    const cases = [
        [
            'AR_GRAPH_PARAMETER',
            'type de paramètre dérivé de son champ',
            modify,
            (action) => {
                action.transport.parameters[0].type = primitive('string');
            },
        ],
        [
            'AR_GRAPH_PARAMETER',
            'segment du gabarit sans paramètre',
            remove,
            (action) => {
                action.transport.path += '/{other}';
            },
        ],
        [
            'AR_GRAPH_PARAMETER',
            'paramètre de chemin facultatif',
            remove,
            (action) => {
                action.transport.parameters[0].required = false;
                action.port.input.fields[0].required = false;
                action.port.input.fields[0].validations = [];
            },
        ],
        [
            'AR_GRAPH_PARAMETER',
            'champ au corps ET en paramètre',
            modify,
            (action) => {
                action.request_model.fields[0].source_field =
                    action.transport.parameters[0].source_field;
            },
        ],
        [
            'AR_GRAPH_REQUESTPROJECTION',
            'graphe du corps avec un modèle que le corps n’atteint pas',
            modify,
            (action) => {
                action.request_graph.push({
                    ...structuredClone(action.request_graph[0]),
                    id: 'unreached-model',
                });
            },
        ],
        [
            'AR_GRAPH_EMPTYPARAMETERS',
            'liste de paramètres vide',
            remove,
            (action) => {
                action.transport.parameters = [];
            },
        ],
        [
            'AR_GRAPH_RESULT',
            'sortie « none » qui garde un modèle de résultat',
            remove,
            (action) => {
                action.transport.envelope = { kind: 'none' };
            },
        ],
    ];
    for (const [code, label, model, mutate] of cases) {
        const changed = structuredClone(model);
        mutate(changed.actions[0]);
        const errors = validateActionRequestV2ExecutionModel(changed);
        assert.ok(errors.includes(code), `${label} : ${errors.join(', ')}`);
    }
});

test('un corps JSON facultatif exige des champs tous facultatifs', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { backend, definitions } = fixture(domain, (contract) => {
            const { body } = operationOf(contract, domain, 'modify').request;
            body.required = false;
            for (const field of modelOf(contract, body.model_id).fields)
                field.required = false;
        });
        const model = compile(backend, definitions.modify);
        assert.equal(model.actions[0].request_model.optional, true);
        model.actions[0].request_model.fields[0].required = true;
        assert.match(
            validateActionRequestV2ExecutionModel(model).join(' '),
            /AR_GRAPH_BODY/
        );
    }
});

test('le service vérifie le motif du corps, qui reste lisible', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const pattern = '^x$';
        const { backend, definitions } = fixture(domain, (contract) => {
            const body = modelOf(contract, domain + '-entity-update');
            const field = body.fields.find(
                (entry) => entry.type.name === 'string' && !entry.allowed_values
            );
            field.constraints = { ...field.constraints, pattern };
        });
        const [action] = compile(backend, definitions.modify).actions;
        assert.ok(
            action.request_model.fields.some(
                (field) => field.constraints?.pattern === pattern
            )
        );
    }
});
