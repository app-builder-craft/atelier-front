// Lot 2, commit 9 (conception v1 § 4.4 point 5, § 12.7 ; remise de l'étape
// C, L-9-1 à L-9-3) : FICHIERS d'une entité existante, ajoutés au contrat
// CANONIQUE de la fixture de session (deux produits fictifs aux structures
// différentes) : un envoi `multipart/form-data` (commande) et un
// téléchargement binaire (lecture), protégé dans un domaine et PUBLIC dans
// l'autre. Aucune donnée réelle.
import { EXTERNAL_LIST_QUERY_EXECUTION } from '../core/list-query-external-profile.mjs';
import { declaration } from './session-fixture-contract.mjs';

export const FILE_ROLES = Object.freeze(['attach', 'retrieve']);

const primitive = (name) => ({ kind: 'primitive', name });
const array = (items) => ({ kind: 'array', items });

// Forme de chaque domaine : gabarits, champs, types de média et succès
// diffèrent.
function shape(domain) {
    if (domain === 'observatory')
        return {
            attach: {
                path: '/instruments/{instrument_id}/frames',
                path_parameters: [
                    { name: 'instrument_id', type: primitive('uuid') },
                ],
                fields: [
                    [
                        'frame',
                        primitive('binary'),
                        { constraints: { min_length: 1, max_length: 65536 } },
                    ],
                    [
                        'caption',
                        primitive('string'),
                        { required: false, constraints: { max_length: 128 } },
                    ],
                    [
                        'exposure',
                        primitive('number'),
                        { constraints: { minimum: 0, maximum: 3600 } },
                    ],
                    [
                        'tags',
                        array(primitive('string')),
                        { required: false, constraints: { max_items: 4 } },
                    ],
                    ['taken_on', primitive('date'), { required: false }],
                    ['site_id', primitive('uuid'), { required: false }],
                ],
                success: {
                    status: 201,
                    model: 'frame-receipt',
                    fields: [
                        ['frame_id', primitive('uuid')],
                        ['bytes', primitive('integer')],
                    ],
                },
            },
            retrieve: {
                path: '/instruments/{instrument_id}/frames/{frame_code}',
                path_parameters: [
                    { name: 'instrument_id', type: primitive('uuid') },
                    {
                        name: 'frame_code',
                        type: primitive('string'),
                        constraints: { min_length: 1, max_length: 64 },
                    },
                ],
                query: {
                    name: 'scale',
                    required: false,
                    type: primitive('integer'),
                    constraints: { minimum: 1, maximum: 4 },
                },
                media_type: 'image/png',
                model: 'frame-file',
            },
        };
    return {
        attach: {
            path: '/v1.0/rentals/{rental_ref}/documents',
            path_parameters: [
                {
                    name: 'rental_ref',
                    type: primitive('integer'),
                    constraints: { minimum: 1 },
                },
            ],
            fields: [
                ['scan', primitive('binary')],
                [
                    'annexes',
                    array(primitive('binary')),
                    { required: false, constraints: { max_items: 3 } },
                ],
                [
                    'kind',
                    primitive('string'),
                    { allowed_values: ['contract', 'invoice'] },
                ],
                ['signed', primitive('boolean'), { required: false }],
                ['signed_at', primitive('datetime'), { required: false }],
                [
                    'pages',
                    primitive('integer'),
                    { constraints: { minimum: 1 } },
                ],
            ],
            success: { status: 204 },
        },
        retrieve: {
            path: '/v1.0/rentals/{rental_ref}/documents/{document_no}',
            path_parameters: [
                {
                    name: 'rental_ref',
                    type: primitive('integer'),
                    constraints: { minimum: 1 },
                },
                {
                    name: 'document_no',
                    type: primitive('integer'),
                    constraints: { minimum: 1 },
                },
            ],
            media_type: 'application/pdf',
            model: 'document-file',
            public: true,
        },
    };
}

// Ajoute les modèles et les deux opérations de fichiers au contrat CANONIQUE
// (preuves rattachées à sa première source). Modifie `contract` en place.
export function addEntityFiles(contract, domain) {
    const form = shape(domain);
    const sourceId = contract.sources[0].id;
    const id = (name) => `${domain}-${name}`;
    const evidence = (locator) => [{ source_id: sourceId, locator }];
    const field = ([name, type, options = {}], locator) => ({
        name,
        type,
        description: 'Declared fixture field.',
        required: options.required ?? true,
        nullable: false,
        ...(options.allowed_values
            ? { allowed_values: options.allowed_values }
            : {}),
        ...(options.constraints ? { constraints: options.constraints } : {}),
        evidence: evidence(locator),
    });
    const object = (name, fields) => {
        const index = contract.models.length;
        contract.models.push({
            id: id(name),
            kind: 'object',
            status: 'planned',
            description: 'Declared fixture model.',
            fields: fields.map((entry, position) =>
                field(entry, `/models/${index}/fields/${position}`)
            ),
            evidence: evidence(`/models/${index}`),
        });
    };
    object('file-upload', form.attach.fields);
    if (form.attach.success.model)
        object(form.attach.success.model, form.attach.success.fields);
    const fileIndex = contract.models.length;
    contract.models.push({
        id: id(form.retrieve.model),
        kind: 'scalar',
        status: 'planned',
        description: 'Declared fixture file.',
        type: primitive('binary'),
        evidence: evidence(`/models/${fileIndex}`),
    });
    const parameter = (place, entry, locator) => ({
        name: entry.name,
        in: place,
        description: 'Declared fixture parameter.',
        required: place === 'path' ? true : entry.required,
        type: entry.type,
        ...(entry.constraints ? { constraints: entry.constraints } : {}),
        evidence: evidence(locator),
    });
    const parameters = (entries, query, locator) => [
        ...entries.map((entry, position) =>
            parameter(
                'path',
                entry,
                `${locator}/request/parameters/${position}`
            )
        ),
        ...(query
            ? [
                  parameter(
                      'query',
                      query,
                      `${locator}/request/parameters/${entries.length}`
                  ),
              ]
            : []),
    ];
    const error = (status, model, locator) => ({
        status,
        outcome: 'error',
        description: 'Declared fixture response.',
        body: {
            media_type: 'application/json',
            model_id: id(model),
            envelope: { kind: 'none' },
            evidence: evidence(`${locator}/body`),
        },
        evidence: evidence(locator),
    });
    const operation = (role, method, request, responses) => {
        const index = contract.operations.length;
        const locator = `/operations/${index}`;
        contract.operations.push({
            id: id(role),
            service_id: id('service'),
            status: 'planned',
            description: 'Declared fixture operation.',
            method,
            path: form[role].path,
            access: form[role].public
                ? { mode: 'public', security_scheme_ids: [], permissions: [] }
                : {
                      mode: 'authenticated',
                      security_scheme_ids: [id('bearer')],
                      permissions: [],
                  },
            request: request(locator),
            responses: responses(`${locator}/responses`),
            evidence: evidence(locator),
        });
    };
    const { attach, retrieve } = form;
    operation(
        'attach',
        'POST',
        (locator) => ({
            parameters: parameters(attach.path_parameters, null, locator),
            body: {
                required: true,
                media_types: ['multipart/form-data'],
                model_id: id('file-upload'),
                evidence: evidence(`${locator}/request/body`),
            },
        }),
        (locator) => [
            {
                status: attach.success.status,
                outcome: 'success',
                description: 'Declared fixture response.',
                ...(attach.success.model
                    ? {
                          body: {
                              media_type: 'application/json',
                              model_id: id(attach.success.model),
                              envelope: { kind: 'none' },
                              evidence: evidence(`${locator}/0/body`),
                          },
                      }
                    : {}),
                evidence: evidence(`${locator}/0`),
            },
            error(400, 'bad-request', `${locator}/1`),
            error(401, 'unauthenticated', `${locator}/2`),
            error(422, 'validation-error', `${locator}/3`),
        ]
    );
    operation(
        'retrieve',
        'GET',
        (locator) => ({
            parameters: parameters(
                retrieve.path_parameters,
                retrieve.query,
                locator
            ),
        }),
        (locator) => [
            {
                status: 200,
                outcome: 'success',
                description: 'Declared fixture response.',
                body: {
                    media_type: retrieve.media_type,
                    model_id: id(retrieve.model),
                    envelope: { kind: 'none' },
                    evidence: evidence(`${locator}/0/body`),
                },
                evidence: evidence(`${locator}/0`),
            },
            ...(retrieve.public
                ? []
                : [error(401, 'unauthenticated', `${locator}/1`)]),
        ]
    );
    return contract;
}

const camel = (name) =>
    name.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());

// Définitions des deux opérations de fichiers, liées au contrat `backend`
// ({ contract, uri, sha256 }) : action-request 2.1.0 (`multipart`) et
// list-query 2.0.0 (résultat `file`, profil extérieur).
export function entityFileDefinitions(backend, domain) {
    const { contract } = backend;
    const { names } = declaration(domain);
    const operationOf = (role) =>
        contract.operations.find((entry) => entry.id === `${domain}-${role}`);
    const reference = {
        uri: backend.uri,
        id: contract.contract.id,
        version: contract.contract.version,
        sha256: backend.sha256,
    };
    const feature = (operation, name) => ({
        id: `${operation.id}-feature`,
        name,
        description: 'Synthetic fixture, not a live API.',
    });
    const attach = operationOf('attach');
    const success = attach.responses.find(
        (entry) => entry.outcome === 'success'
    );
    const upload = contract.models.find(
        (entry) => entry.id === attach.request.body.model_id
    );
    const result = contract.models.find(
        (entry) => entry.id === success.body?.model_id
    );
    const rules = (required) => (required ? [{ kind: 'required' }] : []);
    const retrieve = operationOf('retrieve');
    return {
        attach: {
            schema_version: '2.1.0',
            kind: 'action-request',
            feature: feature(attach, 'Fixture file upload'),
            backend_contract: reference,
            operations: [
                {
                    id: attach.id,
                    operation_ref: { operation_id: attach.id },
                    success_response_status: success.status,
                    request_body: 'multipart',
                    input: {
                        fields: [
                            ...attach.request.parameters.map((parameter) => ({
                                name: camel(parameter.name),
                                path_parameter: parameter.name,
                                validations: rules(true),
                            })),
                            ...upload.fields.map((entry) => ({
                                name: `${camel(entry.name)}Value`,
                                body_field: entry.name,
                                validations: rules(entry.required),
                            })),
                        ],
                    },
                    ...(result
                        ? {
                              result_model: {
                                  id: `${attach.id}-projection`,
                                  description: 'Decoded fixture result.',
                                  fields: result.fields.map((entry) => ({
                                      name: `${camel(entry.name)}Read`,
                                      source_field: entry.name,
                                  })),
                              },
                          }
                        : {}),
                    error_presentations: attach.responses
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
        },
        retrieve: {
            schema_version: '2.0.0',
            kind: 'list-query',
            feature: feature(retrieve, 'Fixture file download'),
            backend_contract: reference,
            operations: [
                {
                    id: retrieve.id,
                    operation_ref: { operation_id: retrieve.id },
                    success_response_status: 200,
                    result: { kind: 'file' },
                    execution: structuredClone(EXTERNAL_LIST_QUERY_EXECUTION),
                    input: {
                        fields: retrieve.request.parameters.map((entry) => ({
                            name: camel(entry.name),
                            parameter_ref: { name: entry.name, in: entry.in },
                        })),
                    },
                },
            ],
        },
    };
}
