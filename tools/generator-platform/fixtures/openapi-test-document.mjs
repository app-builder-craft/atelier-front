import { SIGNATURE } from '../core/atelier-signature.mjs';
export const CONTRACT = `${SIGNATURE.openapiExtension}contract`;
export function validDocument() {
    return {
        openapi: '3.1.1',
        info: {
            title: 'Sample App API',
            version: '1.0.0',
            description: 'Target API contract.',
        },
        servers: [
            {
                url: 'https://api.sample-app.example/v1',
                [`${SIGNATURE.openapiExtension}environment`]: 'production',
            },
        ],
        [CONTRACT]: {
            authority: 'declared',
            contract_id: 'sample-app-api',
            lifecycle: 'planned',
            service_id: 'public-api',
            source_id: 'sample-app-openapi',
        },
        security: [{ BearerAuth: [] }],
        components: {
            securitySchemes: {
                BearerAuth: {
                    type: 'http',
                    scheme: 'bearer',
                    description: 'Citizen access token.',
                },
            },
            schemas: {
                CreateReport: {
                    type: 'object',
                    description: 'New waste report.',
                    additionalProperties: false,
                    required: ['description'],
                    properties: {
                        description: {
                            type: 'string',
                            description: 'Visible report description.',
                            minLength: 3,
                            maxLength: 500,
                        },
                        photo: {
                            type: ['string', 'null'],
                            format: 'binary',
                            description: 'Optional report photo.',
                        },
                    },
                },
                Report: {
                    type: 'object',
                    description: 'Persisted waste report.',
                    additionalProperties: false,
                    required: ['id', 'status'],
                    properties: {
                        id: {
                            type: 'string',
                            format: 'uuid',
                            description: 'Stable report identifier.',
                        },
                        status: {
                            type: 'string',
                            description: 'Processing status.',
                            enum: ['received', 'processing', 'resolved'],
                        },
                    },
                },
            },
        },
        paths: {
            '/reports': {
                post: {
                    operationId: 'createReport',
                    description: 'Create one geolocated report.',
                    security: [{ BearerAuth: ['report:create'] }],
                    // Lot 2, commit 9 : une photo s'envoie en multipart ; un
                    // binaire attendu en JSON est refusé (voir plus bas).
                    requestBody: {
                        required: true,
                        content: {
                            'multipart/form-data': {
                                schema: {
                                    $ref: '#/components/schemas/CreateReport',
                                },
                            },
                        },
                    },
                    responses: {
                        201: {
                            description: 'Report created.',
                            content: {
                                'application/json': {
                                    schema: {
                                        $ref: '#/components/schemas/Report',
                                    },
                                },
                            },
                        },
                        400: { description: 'Invalid report.' },
                    },
                },
            },
        },
    };
}
