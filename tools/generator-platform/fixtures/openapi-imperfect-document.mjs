// Export fictif et imparfait : descriptions absentes, schémas en ligne, erreur
// partagée. Chaque test en change une seule chose.
import { SIGNATURE } from '../core/atelier-signature.mjs';

const prefix = SIGNATURE.openapiExtension;
export const json = (schema) => ({ 'application/json': { schema } });
export const answer = (schema) => ({
    description: 'Ok',
    content: json(schema),
});
export const operation = (operationId, schema, more = {}) => ({
    operationId,
    responses: { 200: answer(schema) },
    ...more,
});

export function imperfectDocument(openapi = '3.1.2') {
    return {
        openapi,
        info: { title: 'Relevés', version: '1.0.0' },
        servers: [
            {
                url: 'https://releves.example',
                [prefix + 'environment']: 'production',
            },
        ],
        [prefix + 'contract']: {
            authority: 'observational',
            contract_id: 'releves',
            lifecycle: 'reference',
            service_id: 'releves',
            source_id: 'releves-openapi',
        },
        components: {
            schemas: {
                Station: {
                    type: 'object',
                    required: ['id'],
                    properties: {
                        id: { type: 'integer', description: 'Rang.' },
                        name: { type: 'string', description: '' },
                        place: {
                            type: 'object',
                            required: ['town'],
                            properties: {
                                town: { type: 'string', description: '  ' },
                                points: {
                                    type: 'array',
                                    items: {
                                        type: 'object',
                                        properties: { x: { type: 'number' } },
                                    },
                                },
                            },
                        },
                    },
                },
                Unused: { type: 'string' },
            },
            responses: {
                Invalid: {
                    description: 'Refus',
                    content: json({
                        type: 'object',
                        required: ['errors'],
                        properties: {
                            errors: {
                                type: 'object',
                                additionalProperties: {
                                    type: 'array',
                                    items: { type: 'string' },
                                },
                            },
                        },
                    }),
                },
            },
        },
        paths: {
            '/stations': {
                get: operation('stations.index.7', {
                    type: 'array',
                    items: { $ref: '#/components/schemas/Station' },
                }),
                post: operation(
                    'stations.store.8',
                    { type: 'object' },
                    {
                        summary: 'Créer une station',
                        description: '',
                        requestBody: {
                            required: true,
                            content: json({
                                $ref: '#/components/schemas/Station',
                            }),
                        },
                        responses: {
                            201: answer({ type: 'object' }),
                            401: { description: 'Refus' },
                            422: { $ref: '#/components/responses/Invalid' },
                        },
                    }
                ),
            },
            '/stations/{station}': {
                delete: {
                    responses: {
                        204: { description: ' ' },
                        422: { $ref: '#/components/responses/Invalid' },
                    },
                    parameters: [
                        {
                            name: 'station',
                            in: 'path',
                            required: true,
                            schema: { type: 'integer' },
                        },
                    ],
                },
            },
        },
    };
}
