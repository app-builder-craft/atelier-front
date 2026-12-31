// Projection fictive du même protocole HTTP que le studio Go.
export const REFRESH_SERVICE = 'studio-service';
export const REFRESH_CONTRACT = 'studio';
export const REFRESH_SESSION = {
    storage: 'tab',
    producer: {
        page_id: 'connexion',
        action_id: 'entrer',
        response_status: 200,
        result_model_id: 'session',
    },
    projection: {
        token_pointer: '/jeton',
        subject_pointer: '/personne',
        menu_pointer: '/menu',
        allowed_paths_pointer: '/chemins',
    },
    stages: [],
    landing_page_id: 'studio',
    reconnect_page_id: 'connexion',
    logout_label: 'Se déconnecter',
    menu: {
        label_pointer: '/titre',
        path_pointer: '/chemin',
        actions_pointer: '/actions',
    },
    protected_operations: [],
};

export function refreshDesign() {
    const pages = [
        {
            id: 'connexion',
            path: '/connexion',
            access: { mode: 'public', permissions: [] },
            actions: [
                {
                    id: 'entrer',
                    operation_ref: {
                        contract_id: REFRESH_CONTRACT,
                        operation_id: 'entrer',
                    },
                },
            ],
        },
        {
            id: 'studio',
            path: '/studio',
            access: { mode: 'authenticated', permissions: [] },
        },
        {
            id: 'planning',
            path: '/planning',
            access: { mode: 'authenticated', permissions: [] },
        },
    ];
    return {
        design: { title: 'Studio fictif' },
        pages,
        experiences: [
            {
                id: 'web',
                page_ids: pages.map(({ id }) => id),
                session: structuredClone(REFRESH_SESSION),
            },
        ],
    };
}

export const REFRESH_CONTRACTS = new Map([
    [
        REFRESH_CONTRACT,
        {
            role: 'target',
            contract: {
                contract: { id: REFRESH_CONTRACT },
                sources: [{ id: 'source', kind: 'openapi' }],
                operations: [
                    {
                        id: 'entrer',
                        service_id: REFRESH_SERVICE,
                        evidence: [{ source_id: 'source' }],
                    },
                ],
            },
        },
    ],
]);

export function refreshOpenApi() {
    const string = { type: 'string' };
    const strings = { type: 'array', items: string };
    const textHeader = { schema: string };
    const description = 'Réponse du service fictif';
    const unauthorized = {
        description,
        content: { 'application/problem+json': { schema: { type: 'object' } } },
        headers: { 'WWW-Authenticate': textHeader },
    };
    const validator = { 'Cache-Control': textHeader, ETag: textHeader };
    return {
        openapi: '3.1.1',
        security: [{ Jeton: [] }],
        components: {
            securitySchemes: { Jeton: { type: 'http', scheme: 'bearer' } },
        },
        paths: {
            '/sessions': {
                get: {
                    operationId: 'relireSession',
                    'x-session-refresh': {
                        pollIntervalSeconds: 5,
                        signalOperationId: 'signalSession',
                    },
                    parameters: [
                        { in: 'header', name: 'If-None-Match', schema: string },
                    ],
                    responses: {
                        200: {
                            description,
                            headers: validator,
                            content: {
                                'application/json': {
                                    schema: {
                                        type: 'object',
                                        required: [
                                            'personne',
                                            'chemins',
                                            'menu',
                                        ],
                                        properties: {
                                            personne: { type: 'object' },
                                            chemins: strings,
                                            menu: {
                                                type: 'array',
                                                items: {
                                                    type: 'object',
                                                    required: [
                                                        'titre',
                                                        'chemin',
                                                        'actions',
                                                    ],
                                                    properties: {
                                                        titre: string,
                                                        chemin: string,
                                                        actions: strings,
                                                    },
                                                },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                        304: { description, headers: validator },
                        401: unauthorized,
                        500: { description },
                    },
                },
                post: { operationId: 'entrer' },
            },
            '/sessions/signal': {
                get: {
                    operationId: 'signalSession',
                    responses: {
                        200: {
                            description,
                            content: {
                                'text/event-stream': { schema: string },
                            },
                        },
                        401: unauthorized,
                        429: {
                            description,
                            headers: {
                                'Retry-After': { schema: { type: 'integer' } },
                            },
                        },
                        503: { description },
                    },
                },
            },
        },
    };
}
