// Lot 2, commit 8 (conception v1 § 4.4 points 3 et 4, § 6) : LECTURES d'une
// entité existante, ajoutées au contrat CANONIQUE de la fixture de session
// (deux produits fictifs aux structures différentes) : fiche par identifiant
// (résultat objet), liste par paramètre de chemin texte et paramètre de
// requête, page désignée par pointeurs JSON. Tous les primitifs lus. Aucune
// donnée réelle.
import { EXTERNAL_LIST_QUERY_EXECUTION } from '../core/list-query-external-profile.mjs';
import { declaration } from './session-fixture-contract.mjs';

export const READ_ROLES = Object.freeze(['inspect', 'browse', 'history']);

const primitive = (name) => ({ kind: 'primitive', name });
const array = (items) => ({ kind: 'array', items });

// Forme de chaque domaine : gabarits, types, enveloppes et pages diffèrent.
function shape(domain) {
    const id = (name) => `${domain}-${name}`;
    const model = (name) => ({ kind: 'model', model_id: id(name) });
    if (domain === 'observatory')
        return {
            inspect: {
                path: '/instruments/{instrument_id}',
                path_parameters: [
                    { name: 'instrument_id', type: primitive('uuid') },
                ],
                envelope: 'none',
                model: 'instrument-sheet',
            },
            browse: {
                path: '/sites/{site_code}/readings',
                path_parameters: [
                    {
                        name: 'site_code',
                        type: primitive('string'),
                        constraints: { min_length: 1, max_length: 32 },
                    },
                ],
                query: {
                    name: 'limit',
                    required: false,
                    type: primitive('integer'),
                    constraints: { minimum: 1, maximum: 100 },
                },
                envelope: 'object',
                model: 'readings',
            },
            history: {
                path: '/instruments/{instrument_id}/log',
                path_parameters: [
                    { name: 'instrument_id', type: primitive('uuid') },
                ],
                query: {
                    name: 'page',
                    required: false,
                    type: primitive('integer'),
                    constraints: { minimum: 1 },
                },
                envelope: 'object',
                model: 'log-page',
                pointers: {
                    items_pointer: '/entries',
                    page_pointers: {
                        currentPage: '/paging/page',
                        lastPage: '/paging/pages',
                        pageSize: '/paging/size',
                        totalItems: '/paging/count',
                    },
                },
            },
            models: [
                [
                    'instrument-sheet',
                    'object',
                    [
                        ['id', primitive('uuid')],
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
                        [
                            'calibrated_on',
                            primitive('date'),
                            { nullable: true },
                        ],
                        ['commissioned_at', primitive('datetime')],
                        ['active', primitive('boolean')],
                        ['settings', primitive('json'), { required: false }],
                        ['legacy', primitive('null'), { nullable: true }],
                        ['revision', primitive('integer')],
                    ],
                ],
                [
                    'reading',
                    'object',
                    [
                        ['at', primitive('datetime')],
                        ['value', primitive('number')],
                        ['flagged', primitive('boolean')],
                        [
                            'unit',
                            primitive('string'),
                            { allowed_values: ['lux', 'kelvin'] },
                        ],
                    ],
                ],
                ['readings', 'array', model('reading')],
                [
                    'log-entry',
                    'object',
                    [
                        ['at', primitive('datetime')],
                        ['message', primitive('string')],
                        [
                            'level',
                            primitive('integer'),
                            { constraints: { minimum: 0, maximum: 5 } },
                        ],
                    ],
                ],
                ['log-entries', 'array', model('log-entry')],
                [
                    'paging',
                    'object',
                    [
                        ['page', primitive('integer')],
                        ['pages', primitive('integer')],
                        ['size', primitive('integer')],
                        ['count', primitive('integer')],
                    ],
                ],
                [
                    'log-page',
                    'object',
                    [
                        ['entries', model('log-entries')],
                        ['paging', model('paging')],
                    ],
                ],
            ],
            unread: { inspect: ['revision'], browse: [], history: ['level'] },
        };
    return {
        inspect: {
            path: '/v1.0/rentals/{rental_ref}',
            path_parameters: [
                {
                    name: 'rental_ref',
                    type: primitive('integer'),
                    constraints: { minimum: 1 },
                },
            ],
            envelope: 'object',
            model: 'rental-sheet',
        },
        browse: {
            path: '/v1.0/depots/{depot_code}/rentals',
            path_parameters: [
                { name: 'depot_code', type: primitive('string') },
            ],
            query: {
                name: 'active',
                required: false,
                type: primitive('boolean'),
            },
            envelope: 'none',
            model: 'rental-rows',
        },
        history: {
            path: '/v1.0/rentals/history',
            path_parameters: [],
            query: {
                name: 'page',
                required: false,
                type: primitive('integer'),
                constraints: { minimum: 1 },
            },
            envelope: 'none',
            model: 'rental-history',
            pointers: {
                items_pointer: '/data',
                page_pointers: {
                    currentPage: '/meta/current_page',
                    lastPage: '/meta/last_page',
                    pageSize: '/meta/per_page',
                    totalItems: '/meta/total',
                },
            },
        },
        models: [
            [
                'rental-sheet',
                'object',
                [
                    ['ref', primitive('integer')],
                    ['returned', primitive('boolean')],
                    ['starts_at', primitive('datetime')],
                    ['ends_on', primitive('date'), { nullable: true }],
                    ['deposit', primitive('number')],
                    ['code', primitive('uuid')],
                    [
                        'label',
                        primitive('string'),
                        { required: false, constraints: { max_length: 128 } },
                    ],
                    ['extras', primitive('json'), { nullable: true }],
                ],
            ],
            [
                'rental-row',
                'object',
                [
                    ['ref', primitive('integer')],
                    ['label', primitive('string')],
                    ['active', primitive('boolean')],
                ],
            ],
            ['rental-rows', 'array', model('rental-row')],
            [
                'history-meta',
                'object',
                [
                    ['current_page', primitive('integer')],
                    ['last_page', primitive('integer')],
                    ['per_page', primitive('integer')],
                    ['total', primitive('integer')],
                ],
            ],
            [
                'rental-history',
                'object',
                [
                    ['data', array(model('rental-row'))],
                    ['meta', model('history-meta')],
                ],
            ],
        ],
        unread: { inspect: ['extras'], browse: ['active'], history: [] },
    };
}

// Ajoute les modèles et les opérations de lecture au contrat CANONIQUE
// (preuves rattachées à sa première source). Modifie `contract` en place.
export function addEntityReads(contract, domain) {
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
        evidence: evidence(locator),
    });
    for (const [name, kind, body] of form.models) {
        const index = contract.models.length;
        contract.models.push({
            id: id(name),
            kind,
            status: 'planned',
            description: 'Declared fixture model.',
            ...(kind === 'object'
                ? {
                      fields: body.map((entry, fieldIndex) =>
                          field(entry, `/models/${index}/fields/${fieldIndex}`)
                      ),
                  }
                : { items: body }),
            evidence: evidence(`/models/${index}`),
        });
    }
    const parameter = (place, entry, locator) => ({
        name: entry.name,
        in: place,
        description: 'Declared fixture parameter.',
        required: place === 'path' ? true : entry.required,
        type: entry.type,
        ...(entry.constraints ? { constraints: entry.constraints } : {}),
        evidence: evidence(locator),
    });
    for (const role of READ_ROLES) {
        const read = form[role];
        const index = contract.operations.length;
        const locator = `/operations/${index}`;
        contract.operations.push({
            id: id(role),
            service_id: id('service'),
            status: 'planned',
            description: 'Declared fixture read.',
            method: 'GET',
            path: read.path,
            access: {
                mode: 'authenticated',
                security_scheme_ids: [id('bearer')],
                permissions: [],
            },
            request: {
                parameters: [
                    ...read.path_parameters.map((entry, position) =>
                        parameter(
                            'path',
                            entry,
                            `${locator}/request/parameters/${position}`
                        )
                    ),
                    ...(read.query
                        ? [
                              parameter(
                                  'query',
                                  read.query,
                                  `${locator}/request/parameters/${read.path_parameters.length}`
                              ),
                          ]
                        : []),
                ],
            },
            responses: [
                {
                    status: 200,
                    outcome: 'success',
                    description: 'Declared fixture response.',
                    body: {
                        media_type: 'application/json',
                        model_id: id(read.model),
                        envelope:
                            read.envelope === 'object'
                                ? {
                                      kind: 'object',
                                      error_field: names.error,
                                      message_field: names.message,
                                      data_field: 'data',
                                  }
                                : { kind: 'none' },
                        evidence: evidence(`${locator}/responses/0/body`),
                    },
                    evidence: evidence(`${locator}/responses/0`),
                },
                {
                    status: 401,
                    outcome: 'error',
                    description: 'Declared fixture response.',
                    body: {
                        media_type: 'application/json',
                        model_id: id('unauthenticated'),
                        envelope: { kind: 'none' },
                        evidence: evidence(`${locator}/responses/1/body`),
                    },
                    evidence: evidence(`${locator}/responses/1`),
                },
            ],
            evidence: evidence(locator),
        });
    }
    return contract;
}

const camel = (name) =>
    name.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());

// Définitions list-query 2.0.0 des lectures, liées au contrat `backend`
// ({ contract, uri, sha256 }) ; profil extérieur. Un champ par domaine et par
// lecture reste NON LU (projection du fil).
export function entityReadDefinitions(backend, domain) {
    const { contract } = backend;
    const form = shape(domain);
    const definition = (role) => {
        const operation = contract.operations.find(
            (entry) => entry.id === `${domain}-${role}`
        );
        const read = form[role];
        const success = operation.responses.find(
            (entry) => entry.outcome === 'success'
        );
        const responseModel = contract.models.find(
            (entry) => entry.id === success.body.model_id
        );
        const item =
            role === 'inspect'
                ? responseModel
                : role === 'browse'
                  ? contract.models.find(
                        (entry) => entry.id === responseModel.items.model_id
                    )
                  : contract.models.find(
                        (entry) =>
                            entry.id ===
                            (domain === 'observatory'
                                ? `${domain}-log-entry`
                                : `${domain}-rental-row`)
                    );
        const fields = item.fields
            .filter((entry) => !form.unread[role].includes(entry.name))
            .map((entry) => ({
                name: `${camel(entry.name)}Read`,
                source_field: entry.name,
            }));
        return {
            schema_version: '2.0.0',
            kind: 'list-query',
            feature: {
                id: `${operation.id}-feature`,
                name: 'Fixture entity read',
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
                    success_response_status: 200,
                    read_model: {
                        id: `${operation.id}-projection`,
                        description: 'Decoded fixture read.',
                        fields,
                    },
                    execution: structuredClone(EXTERNAL_LIST_QUERY_EXECUTION),
                    ...(operation.request.parameters.length
                        ? {
                              input: {
                                  fields: operation.request.parameters.map(
                                      (entry) => ({
                                          name: camel(entry.name),
                                          parameter_ref: {
                                              name: entry.name,
                                              in: entry.in,
                                          },
                                      })
                                  ),
                              },
                          }
                        : {}),
                    ...(role === 'inspect'
                        ? { result: { kind: 'object' } }
                        : read.pointers
                          ? { result: { kind: 'page', ...read.pointers } }
                          : {}),
                },
            ],
        };
    };
    return Object.fromEntries(
        READ_ROLES.map((role) => [role, definition(role)])
    );
}
