// Lot 2, commit 7 (conception v1 § 4.4 point 2, § 6 ; v3 V3.9 ligne 7) :
// commandes sur une ENTITÉ EXISTANTE, ajoutées au contrat CANONIQUE de la
// fixture de session (deux produits fictifs aux structures différentes) :
// modifier (corps typé, paramètre de chemin et de requête, résultat),
// supprimer (succès sans corps), archiver (sans corps, succès sans corps) et
// rafraîchir (ni paramètre ni corps : entrée vide, succès sans corps).
// Commit 7c (décision T-C2) : déplacer, à DEUX paramètres de chemin `string`
// (la règle R0 de valeur y est éprouvée), succès sans corps.
// Le contrat par défaut de la fixture n'est pas touché : l'extension est
// appliquée à une copie, ou par le crochet `edit` de `sessionApp`.
import { createHash } from 'node:crypto';

import {
    bytesOf,
    canonicalFixture,
    declaration,
} from './session-fixture-contract.mjs';
import { addEntityReads, READ_ROLES } from './session-entity-read-fixture.mjs';
import { addEntityFiles, FILE_ROLES } from './session-file-fixture.mjs';

const primitive = (name) => ({ kind: 'primitive', name });
const array = (items) => ({ kind: 'array', items });
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export const COMMAND_ROLES = Object.freeze([
    'modify',
    'remove',
    'archive',
    'refresh',
    'relocate',
]);

// Forme de chaque domaine : noms, gabarits, types des paramètres et champs du
// corps diffèrent (règle de preuve des contrats fictifs indépendants).
function shape(domain) {
    const id = (name) => `${domain}-${name}`;
    const model = (name) => ({ kind: 'model', model_id: id(name) });
    if (domain === 'observatory')
        return {
            resource: '/instruments/{instrument_id}',
            archive: '/instruments/{instrument_id}/archive',
            refresh: '/instruments/refresh',
            relocate: {
                method: 'POST',
                path: '/sites/{site_code}/instruments/{instrument_code}/relocate',
            },
            pathParameter: {
                name: 'instrument_id',
                type: primitive('uuid'),
            },
            textParameters: [
                {
                    name: 'site_code',
                    type: primitive('string'),
                    constraints: { min_length: 1, max_length: 32 },
                },
                {
                    name: 'instrument_code',
                    type: primitive('string'),
                    constraints: { max_length: 64 },
                },
            ],
            modifyQuery: {
                name: 'revision',
                required: true,
                type: primitive('integer'),
                constraints: { minimum: 1 },
            },
            archiveQuery: {
                name: 'reason',
                required: false,
                type: primitive('string'),
                constraints: { max_length: 64 },
            },
            body: [
                [
                    'label',
                    primitive('string'),
                    { constraints: { min_length: 1, max_length: 64 } },
                ],
                [
                    'aperture',
                    primitive('number'),
                    { constraints: { minimum: 0, maximum: 1000 } },
                ],
                [
                    'mode',
                    primitive('string'),
                    { allowed_values: ['survey', 'tracking'] },
                ],
                ['calibrated_on', primitive('date'), { nullable: true }],
                [
                    'tags',
                    array(primitive('string')),
                    { required: false, constraints: { max_items: 4 } },
                ],
                ['mount', model('mount'), {}],
                [
                    'contact',
                    primitive('string'),
                    { required: false, format: 'email' },
                ],
                ['settings', primitive('json'), { required: false }],
            ],
            nested: [
                [
                    'mount',
                    [
                        ['site', primitive('string'), {}],
                        ['slot', primitive('integer'), { nullable: true }],
                    ],
                ],
            ],
            result: [
                ['id', primitive('uuid')],
                ['label', primitive('string')],
                ['revision', primitive('integer')],
            ],
            resultEnvelope: () => ({ kind: 'none' }),
        };
    return {
        resource: '/v1.0/rentals/{rental_ref}',
        archive: '/v1.0/rentals/{rental_ref}/close',
        refresh: '/v1.0/rentals/sync',
        relocate: {
            method: 'DELETE',
            path: '/v1.0/depots/{depot_code}/holds/{hold_label}',
        },
        pathParameter: {
            name: 'rental_ref',
            type: primitive('integer'),
            constraints: { minimum: 1 },
        },
        textParameters: [
            { name: 'depot_code', type: primitive('string') },
            {
                name: 'hold_label',
                type: primitive('string'),
                constraints: { min_length: 2, max_length: 128 },
            },
        ],
        modifyQuery: {
            name: 'notify',
            required: false,
            type: primitive('boolean'),
        },
        archiveQuery: null,
        body: [
            ['returned', primitive('boolean'), {}],
            [
                'quantity',
                primitive('integer'),
                { constraints: { minimum: 0, maximum: 99 } },
            ],
            [
                'note',
                primitive('string'),
                {
                    required: false,
                    nullable: true,
                    constraints: { max_length: 256 },
                },
            ],
            ['window', model('window'), {}],
            [
                'accessories',
                array(model('accessory')),
                { constraints: { max_items: 8 } },
            ],
        ],
        nested: [
            [
                'window',
                [
                    ['from', primitive('datetime'), {}],
                    ['to', primitive('datetime'), { nullable: true }],
                ],
            ],
            [
                'accessory',
                [
                    [
                        'code',
                        primitive('string'),
                        { constraints: { min_length: 2 } },
                    ],
                    [
                        'count',
                        primitive('integer'),
                        { constraints: { minimum: 1 } },
                    ],
                ],
            ],
        ],
        result: [
            ['ref', primitive('integer')],
            ['returned', primitive('boolean')],
        ],
        resultEnvelope: (names) => ({
            kind: 'object',
            error_field: names.error,
            message_field: names.message,
            data_field: 'data',
        }),
    };
}

// Ajoute les modèles et les opérations de l'entité au contrat CANONIQUE
// (preuves rattachées à sa première source). Modifie `contract` en place.
export function addEntityCommands(contract, domain) {
    const { names } = declaration(domain);
    const form = shape(domain);
    const sourceId = contract.sources[0].id;
    const id = (name) => `${domain}-${name}`;
    const evidence = (locator) => [{ source_id: sourceId, locator }];
    const field = ([name, type, options = {}], locator) => ({
        name,
        type,
        description: 'Declared fixture field.',
        required: options.required ?? true,
        nullable: options.nullable ?? false,
        ...(options.allowed_values
            ? { allowed_values: options.allowed_values }
            : {}),
        ...(options.constraints ? { constraints: options.constraints } : {}),
        ...(options.format ? { format: options.format } : {}),
        evidence: evidence(locator),
    });
    const object = (name, fields) => {
        const index = contract.models.length;
        const value = {
            id: id(name),
            kind: 'object',
            status: 'planned',
            description: 'Declared fixture model.',
            fields: fields.map((entry, fieldIndex) =>
                field(entry, `/models/${index}/fields/${fieldIndex}`)
            ),
            evidence: evidence(`/models/${index}`),
        };
        contract.models.push(value);
        return value;
    };
    for (const [name, fields] of form.nested) object(name, fields);
    object('entity-update', form.body);
    object('entity', form.result);
    const parameter = (place, entry, locator) => ({
        name: entry.name,
        in: place,
        description: 'Declared fixture parameter.',
        required: place === 'path' ? true : entry.required,
        type: entry.type,
        ...(entry.constraints ? { constraints: entry.constraints } : {}),
        evidence: evidence(locator),
    });
    const errors = (locator) =>
        [
            [400, 'bad-request'],
            [401, 'unauthenticated'],
            [422, 'validation-error'],
        ].map(([status, model], index) => ({
            status,
            outcome: 'error',
            description: 'Declared fixture response.',
            body: {
                media_type: 'application/json',
                model_id: id(model),
                envelope: { kind: 'none' },
                evidence: evidence(`${locator}/${index + 1}/body`),
            },
            evidence: evidence(`${locator}/${index + 1}`),
        }));
    const operation = (
        role,
        method,
        path,
        query,
        body,
        success,
        pathParameters = [form.pathParameter]
    ) => {
        const index = contract.operations.length;
        const locator = `/operations/${index}`;
        // Paramètres de chemin seulement si le gabarit a des segments.
        const parameters = [
            ...(path.includes('{')
                ? pathParameters.map((entry, position) =>
                      parameter(
                          'path',
                          entry,
                          `${locator}/request/parameters/${position}`
                      )
                  )
                : []),
            ...(query
                ? [
                      parameter(
                          'query',
                          query,
                          `${locator}/request/parameters/${pathParameters.length}`
                      ),
                  ]
                : []),
        ];
        contract.operations.push({
            id: id(role),
            service_id: id('service'),
            status: 'planned',
            description: 'Declared fixture operation.',
            method,
            path,
            access: {
                mode: 'authenticated',
                security_scheme_ids: [id('bearer')],
                permissions: [],
            },
            request: {
                parameters,
                ...(body
                    ? {
                          body: {
                              required: true,
                              media_types: ['application/json'],
                              model_id: id(body),
                              evidence: evidence(`${locator}/request/body`),
                          },
                      }
                    : {}),
            },
            responses: [
                {
                    status: success.status,
                    outcome: 'success',
                    description: 'Declared fixture response.',
                    ...(success.model
                        ? {
                              body: {
                                  media_type: 'application/json',
                                  model_id: id(success.model),
                                  envelope: form.resultEnvelope(names),
                                  evidence: evidence(
                                      `${locator}/responses/0/body`
                                  ),
                              },
                          }
                        : {}),
                    evidence: evidence(`${locator}/responses/0`),
                },
                ...errors(`${locator}/responses`),
            ],
            evidence: evidence(locator),
        });
    };
    operation(
        'modify',
        'PUT',
        form.resource,
        form.modifyQuery,
        'entity-update',
        {
            status: 200,
            model: 'entity',
        }
    );
    operation('remove', 'DELETE', form.resource, null, null, { status: 204 });
    operation('archive', 'POST', form.archive, form.archiveQuery, null, {
        status: 204,
    });
    operation('refresh', 'POST', form.refresh, null, null, { status: 204 });
    operation(
        'relocate',
        form.relocate.method,
        form.relocate.path,
        null,
        null,
        { status: 204 },
        form.textParameters
    );
    return contract;
}

// Contrat canonique de la fixture d'un domaine, ÉTENDU (commandes, et
// lectures de l'entité au commit 8, fichiers au commit 9), et ses octets.
export function entityCommandContract(
    domain,
    uri = `contracts/${domain}.backend.json`,
    edit = () => undefined
) {
    const declared = declaration(domain);
    const { names: _names, ...source } = declared;
    void _names;
    const sourceUri = `fixtures/${domain}.declared.json`;
    const contract = addEntityFiles(
        addEntityReads(
            addEntityCommands(
                canonicalFixture(declared, sourceUri, bytesOf(source), domain),
                domain
            ),
            domain
        ),
        domain
    );
    edit(contract);
    const document = bytesOf(contract);
    return { contract, document, uri, sha256: sha256(document) };
}

// Définitions 2.1.0 des trois commandes, liées au contrat `backend`
// ({ contract, uri, sha256 }). Les noms d'entrée diffèrent des noms du fil.
export function entityCommandDefinitions(backend, domain) {
    const { contract } = backend;
    const { names } = declaration(domain);
    const operationOf = (role) =>
        contract.operations.find((entry) => entry.id === `${domain}-${role}`);
    const camel = (name) =>
        name.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());
    const rules = (required, email = false) => [
        ...(required ? [{ kind: 'required' }] : []),
        ...(email ? [{ kind: 'format', format: 'email' }] : []),
    ];
    const definition = (role) => {
        const operation = operationOf(role);
        const success = operation.responses.find(
            (entry) => entry.outcome === 'success'
        );
        const body = contract.models.find(
            (entry) => entry.id === operation.request.body?.model_id
        );
        const result = contract.models.find(
            (entry) => entry.id === success.body?.model_id
        );
        const fields = [
            // Une définition ne lie jamais un en-tête (aucune cible).
            ...operation.request.parameters
                .filter((parameter) => parameter.in !== 'header')
                .map((parameter) => ({
                    name: camel(parameter.name),
                    [`${parameter.in}_parameter`]: parameter.name,
                    validations: rules(parameter.required),
                })),
            ...(body?.fields ?? []).map((entry) => ({
                name: `${camel(entry.name)}Value`,
                body_field: entry.name,
                validations: rules(entry.required, entry.format === 'email'),
            })),
        ];
        return {
            schema_version: '2.1.0',
            kind: 'action-request',
            feature: {
                id: `${operation.id}-feature`,
                name: 'Fixture entity command',
                description: 'Synthetic fixture, not a live API.',
            },
            backend_contract: {
                uri: backend.uri,
                id: contract.contract.id,
                version: contract.contract.version,
                sha256: backend.sha256,
            },
            operations: [
                {
                    id: operation.id,
                    operation_ref: { operation_id: operation.id },
                    success_response_status: success.status,
                    request_body: body ? 'json' : 'none',
                    input: { fields },
                    ...(result
                        ? {
                              result_model: {
                                  id: `${operation.id}-projection`,
                                  description: 'Decoded fixture result.',
                                  fields: result.fields.map((entry) => ({
                                      name: `${camel(entry.name)}Read`,
                                      source_field: entry.name,
                                  })),
                              },
                          }
                        : {}),
                    error_presentations: operation.responses
                        .filter((entry) => entry.outcome === 'error')
                        .map((entry) => ({
                            status: entry.status,
                            message_pointer: '/' + names.message,
                            ...(entry.status === 400
                                ? {
                                      status_pointer: '/statusCode',
                                      error_flag_pointer: '/' + names.error,
                                  }
                                : {}),
                            ...(entry.status === 422
                                ? { fields_pointer: '/errors' }
                                : {}),
                        })),
                    execution: {
                        concurrency: 'reject-while-pending',
                        retry: { mode: 'none' },
                        idempotency: { mode: 'none' },
                        invalidation: { mode: 'none' },
                        post_success: { mode: 'none' },
                    },
                },
            ],
        };
    };
    return Object.fromEntries(
        COMMAND_ROLES.map((role) => [role, definition(role)])
    );
}

// Commit 7c (décision T-C2) : les opérations de l'entité, toutes protégées,
// sous la forme d'une couverture `session.protected_operations` ; commit 8 :
// lectures comprises ; commit 9 : fichiers compris, sauf un téléchargement
// public.
export function entityProtectedOperations(contract, domain) {
    return [...COMMAND_ROLES, ...READ_ROLES, ...FILE_ROLES].flatMap((role) => {
        const operation = contract.operations.find(
            (entry) => entry.id === `${domain}-${role}`
        );
        if (operation.access.mode === 'public') return [];
        return {
            contract_id: contract.contract.id,
            service_id: operation.service_id,
            operation_id: operation.id,
            method: operation.method,
            path: operation.path,
            security_scheme_id: operation.access.security_scheme_ids[0],
        };
    });
}
