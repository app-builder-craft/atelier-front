// Le même témoin, écrit comme un export OpenAPI : le succès de la connexion y
// est l'union de ses deux issues. Le contrat du témoin reçoit les modèles que
// l'import en tire, à la place du modèle du fil écrit à la main.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileOpenApiBackendContract } from '../adapters/openapi-adapter.mjs';
import { readTolerantOpenApi } from '../adapters/openapi-tolerant-adapter.mjs';
import { CONTRACT, validDocument } from '../fixtures/openapi-test-document.mjs';

const backendContractSchema = JSON.parse(
    readFileSync(
        new URL('../schemas/backend-contract.schema.json', import.meta.url)
    )
);
const ref = (id) => ({ $ref: '#/components/schemas/' + id });

function schemaOf(type) {
    if (type.kind === 'model') return ref(type.model_id);
    if (type.kind === 'array')
        return { type: 'array', items: schemaOf(type.items) };
    return { type: type.name };
}

function propertyOf(field) {
    const { description, constraints, allowed_values, nullable } = field;
    const schema = schemaOf(field.type);
    const described = { description };
    if (nullable && schema.$ref)
        return { ...described, anyOf: [schema, { type: 'null' }] };
    return {
        ...described,
        ...schema,
        ...(nullable ? { type: [schema.type, 'null'] } : {}),
        ...(field.format ? { format: field.format } : {}),
        ...(constraints
            ? {
                  minLength: constraints.min_length,
                  maxLength: constraints.max_length,
              }
            : {}),
        ...(allowed_values?.length === 1
            ? { const: allowed_values[0] }
            : allowed_values
              ? { enum: allowed_values }
              : {}),
    };
}

function openApiOf(f, key = 'anyOf') {
    const wire = f.id('session-result');
    const operations = f.contract.operations.filter(({ id }) =>
        ['enter', 'check', 'repeat'].some((name) => id === f.id(name))
    );
    const schemas = {};
    const collect = (id) => {
        if (schemas[id]) return;
        const model = f.contract.models.find((entry) => entry.id === id);
        const { description, fields, additional_properties } = model;
        schemas[id] = {
            type: 'object',
            description,
            required: fields.filter((e) => e.required).map((e) => e.name),
            properties: Object.fromEntries(
                fields.map((field) => [field.name, propertyOf(field)])
            ),
            ...(additional_properties
                ? { additionalProperties: schemaOf(additional_properties) }
                : {}),
        };
        const reach = (type) =>
            type.kind === 'array'
                ? reach(type.items)
                : type.kind === 'model' && collect(type.model_id);
        for (const { type } of fields) reach(type);
        if (additional_properties) reach(additional_properties);
    };
    schemas[wire] = {
        description: 'Session or challenge.',
        [key]: ['accepted', 'pending'].map((name) => ref(f.id(name))),
    };
    const content = (id) => ({ 'application/json': { schema: ref(id) } });
    const paths = {};
    for (const operation of operations) {
        const { request, responses } = operation;
        for (const { model_id } of [
            request.body,
            ...responses.map(({ body }) => body),
        ])
            collect(model_id);
        paths[operation.path] = {
            [operation.method.toLowerCase()]: {
                operationId: operation.id,
                description: operation.description,
                security: [],
                requestBody: {
                    required: true,
                    content: content(request.body.model_id),
                },
                responses: Object.fromEntries(
                    responses.map(({ status, description, body }) => [
                        status,
                        { description, content: content(body.model_id) },
                    ])
                ),
            },
        };
    }
    for (const name of ['accepted', 'pending']) collect(f.id(name));
    const document = validDocument();
    document[CONTRACT] = {
        authority: 'declared',
        contract_id: f.contract.contract.id,
        lifecycle: 'planned',
        service_id: f.contract.services[0].id,
        source_id: f.contract.sources[0].id,
    };
    document.components.schemas = schemas;
    document.paths = paths;
    return document;
}

// L'import strict ne lit pas les tables typées. Un témoin qui en porte passe
// par la lecture tolérante, comme un export natif, puis par son adoption.
function importOpenApi(document) {
    const options = {
        document,
        snapshotUri: 'descriptions/openapi.json',
        snapshotSha256: 'a'.repeat(64),
        backendContractSchema,
    };
    const { schemas } = document.components;
    if (!Object.values(schemas).some((e) => e.additionalProperties))
        return compileOpenApiBackendContract(options);
    Object.assign(document[CONTRACT], {
        authority: 'observational',
        lifecycle: 'reference',
    });
    const { contract, reading } = readTolerantOpenApi(options);
    assert.deepEqual(reading.excluded, []);
    for (const model of contract.models) model.status = 'planned';
    return contract;
}

// L'import ne porte pas le format d'une adresse : son champ reste un texte.
export function importedWitness(f, key) {
    const { models } = importOpenApi(openApiOf(f, key));
    const read = new Map(models.map((model) => [model.id, model]));
    f.contract.models = [
        ...f.contract.models.map((model) => read.get(model.id) ?? model),
        ...models.filter(
            ({ id }) => !f.contract.models.some((model) => model.id === id)
        ),
    ];
    f.email = false;
    return f;
}
