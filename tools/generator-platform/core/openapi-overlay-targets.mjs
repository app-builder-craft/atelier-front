import { inputBudget } from './input-budget-options.mjs';
import { selectedOpenApiPrimitives as api } from '../adapters/openapi-adapter.mjs';

export function requireOverlay(ok, reason) {
    if (!ok) throw new Error('OpenAPI Overlay: ' + reason);
}

export const record = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
export const exact = (value, keys) =>
    record(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key));

// RFC 9535 §2.7. Les noms viennent du document, jamais de la requête.
export function normalizedPath(parts) {
    return (
        '$' +
        parts
            .map((part) => {
                if (typeof part === 'number') {
                    requireOverlay(
                        Number.isSafeInteger(part) && part >= 0,
                        'invalid index'
                    );
                    return '[' + part + ']';
                }
                const escapes = {
                    "'": "\\'",
                    '\\': '\\\\',
                    '\b': '\\b',
                    '\f': '\\f',
                    '\n': '\\n',
                    '\r': '\\r',
                    '\t': '\\t',
                };
                let name = '';
                for (const c of part) {
                    const code = c.codePointAt(0);
                    name +=
                        escapes[c] ??
                        (code < 32
                            ? '\\u' + code.toString(16).padStart(4, '0')
                            : c);
                }
                return "['" + name + "']";
            })
            .join('')
    );
}

export function uniqueTarget(matches) {
    requireOverlay(matches.length === 1, 'expected one original target');
    return matches[0];
}

const schemaPrefix = '#/components/schemas/';
const refPattern = /^#\/components\/[A-Za-z]+\/[A-Za-z0-9._-]+$/u;
export function inspectTree(value, limit = inputBudget().bytes) {
    const references = new Map();
    let remaining = limit;
    function visit(node) {
        requireOverlay(--remaining >= 0, 'traversal budget');
        if (typeof node === 'string')
            requireOverlay(node.isWellFormed(), 'invalid unicode');
        if (typeof node === 'number')
            requireOverlay(
                Number.isFinite(node) &&
                    (!Number.isInteger(node) || Number.isSafeInteger(node)),
                'unsafe number'
            );
        if (node === null || typeof node !== 'object') return;
        for (const [key, child] of Object.entries(node)) {
            requireOverlay(
                key.isWellFormed() &&
                    ![
                        '__proto__',
                        'prototype',
                        'constructor',
                        '$id',
                        '$anchor',
                        '$dynamicAnchor',
                        '$dynamicRef',
                        '$recursiveRef',
                        '$schema',
                        'operationRef',
                        'externalValue',
                        'mapping',
                    ].includes(key),
                'unsafe key or ambiguous resolution'
            );
            if (key === '$ref') {
                requireOverlay(
                    typeof child === 'string' && refPattern.test(child),
                    'local reference required'
                );
                references.set(child, (references.get(child) ?? 0) + 1);
            }
            visit(child);
        }
    }
    visit(value);
    return references;
}

function* responses(raw) {
    for (const [route, item] of Object.entries(raw.paths ?? {})) {
        for (const method of api.methods) {
            const op = item[method];
            for (const [status, response] of Object.entries(
                op?.responses ?? {}
            )) {
                if (
                    !/^2[0-9]{2}$/.test(status) ||
                    !exact(response.content, ['application/json'])
                )
                    continue;
                const schema = response.content['application/json'].schema;
                if (!record(schema) || Object.hasOwn(response, '$ref'))
                    continue;
                yield {
                    path: [
                        'paths',
                        route,
                        method,
                        'responses',
                        status,
                        'content',
                        'application/json',
                        'schema',
                    ],
                    schema,
                    method,
                    route,
                    status,
                };
            }
        }
    }
}

function exclusive(raw, refs, name, expected) {
    const schemas = raw.components.schemas;
    requireOverlay(
        (refs.get(schemaPrefix + name) ?? 0) === expected,
        'shared or dangling component'
    );
    for (const [other, model] of Object.entries(schemas)) {
        if (other !== name)
            requireOverlay(
                api.canonicalId(other, 'schema') !==
                    api.canonicalId(name, 'schema'),
                'component id collision'
            );
        requireOverlay(!model.discriminator, 'implicit discriminator mapping');
    }
}

const constraints = {
    minLength: ['string', 'min_length'],
    maxLength: ['string', 'max_length'],
    minimum: ['integer', 'minimum'],
    maximum: ['integer', 'maximum'],
};
function fieldTarget(raw, refs, action) {
    const matches = [];
    for (const response of responses(raw)) {
        const { schema } = response;
        if (!exact(schema, ['$ref']) || !schema.$ref.startsWith(schemaPrefix))
            continue;
        const name = schema.$ref.slice(schemaPrefix.length);
        const model = raw.components.schemas[name];
        if (
            model?.type !== 'object' ||
            refs.get(schema.$ref) !== 1 ||
            !record(model.properties)
        )
            continue;
        for (const [field, property] of Object.entries(
            model.properties ?? {}
        )) {
            const parts = ['components', 'schemas', name, 'properties', field];
            if (normalizedPath(parts) === action.target)
                matches.push({ parts, name, field, property, response });
        }
    }
    const target = uniqueTarget(matches);
    exclusive(raw, refs, target.name, 1);
    const [key] = Object.keys(action.update);
    requireOverlay(
        exact(action.update, [key]) && Object.hasOwn(constraints, key),
        'one representable constraint required'
    );
    const [type, canonical] = constraints[key];
    const value = action.update[key];
    const { property } = target;
    requireOverlay(
        !Object.hasOwn(raw.components.schemas[target.name], '$ref'),
        'component alias'
    );
    requireOverlay(
        record(property) &&
            property.type === type &&
            !property.$ref &&
            Number.isSafeInteger(value) &&
            (type !== 'string' || value >= 0),
        'constraint type'
    );
    const [low, high] =
        type === 'string' ? ['minLength', 'maxLength'] : ['minimum', 'maximum'];
    const next = { ...property, ...action.update };
    requireOverlay(
        (next[low] ?? -Infinity) <= (next[high] ?? Infinity),
        'contradictory limits'
    );
    requireOverlay(
        ![
            'enum',
            'const',
            'pattern',
            'exclusiveMaximum',
            'exclusiveMinimum',
            'multipleOf',
        ].some((k) => Object.hasOwn(property, k)),
        'unsupported field constraints'
    );
    return { ...target, canonical, value };
}

function completeObject(model) {
    requireOverlay(
        record(model) &&
            model.type === 'object' &&
            record(model.properties) &&
            Object.keys(model.properties).length > 0 &&
            model.additionalProperties === false &&
            typeof model.description === 'string' &&
            model.description.trim() &&
            Object.keys(model).every((k) =>
                [
                    'type',
                    'properties',
                    'required',
                    'additionalProperties',
                    'description',
                ].includes(k)
            ),
        'complete non-null object required'
    );
    if (Object.hasOwn(model, 'required')) {
        const required = model.required;
        requireOverlay(
            Array.isArray(required) &&
                required.length > 0 &&
                new Set(required).size === required.length &&
                required.every(
                    (k) =>
                        typeof k === 'string' &&
                        Object.hasOwn(model.properties, k)
                ),
            'invalid required fields'
        );
    }
    for (const property of Object.values(model.properties)) {
        requireOverlay(
            exact(property, ['type', 'description']) &&
                typeof property.description === 'string' &&
                property.description.trim() &&
                ['string', 'integer', 'number', 'boolean'].includes(
                    property.type
                ),
            'unsupported component field'
        );
    }
}

export function responseTargets(raw, refs, actions) {
    requireOverlay(
        record(raw.components?.schemas),
        'missing components.schemas'
    );
    if (actions.length === 1) {
        const target = fieldTarget(raw, refs, actions[0]);
        return { ...target, paths: [target.parts] };
    }
    requireOverlay(actions.length === 2, 'response action count');
    requireOverlay(
        /^3\.1\.\d+$/.test(raw.openapi) &&
            (!Object.hasOwn(raw, 'jsonSchemaDialect') ||
                [
                    'https://spec.openapis.org/oas/3.1/dialect/base',
                    'https://json-schema.org/draft/2020-12/schema',
                ].includes(raw.jsonSchemaDialect)),
        'OpenAPI 3.1 dialect required'
    );
    const [add, link] = actions;
    const [name] = Object.keys(add.update);
    requireOverlay(
        exact(add.update, [name]) &&
            /^[A-Za-z][A-Za-z0-9._-]*$/.test(name) &&
            !Object.hasOwn(raw.components.schemas, name),
        'one new schema required'
    );
    exclusive(raw, refs, name, 0);
    completeObject(add.update[name]);
    const response = uniqueTarget(
        [...responses(raw)].filter(
            (r) => normalizedPath(r.path) === link.target
        )
    );
    requireOverlay(
        exact(response.schema, ['type']) &&
            response.schema.type === 'object' &&
            exact(link.update, ['$ref']) &&
            link.update.$ref === schemaPrefix + name,
        'expected object and adjacent local reference'
    );
    return {
        name,
        response,
        model: add.update[name],
        paths: [['components', 'schemas'], response.path],
    };
}

export function checkProjection(contract, target) {
    const { response, name, field, canonical, value, model } = target;
    const operation = contract.operations.find(
        (op) =>
            op.path === response.route &&
            op.method === response.method.toUpperCase()
    );
    const body = operation?.responses.find(
        (r) => r.status === Number(response.status)
    )?.body;
    const id = api.canonicalId(name, 'component');
    const projected = contract.models.find((m) => m.id === id);
    requireOverlay(
        body?.model_id === id && projected?.kind === 'object',
        'response projection mismatch'
    );
    if (model) {
        requireOverlay(
            projected.fields.length === Object.keys(model.properties).length &&
                projected.fields.every(
                    (f) =>
                        !f.nullable &&
                        f.type.name === model.properties[f.name]?.type &&
                        f.required === (model.required ?? []).includes(f.name)
                ),
            'component projection mismatch'
        );
    } else {
        requireOverlay(
            projected.fields.find((f) => f.name === field)?.constraints?.[
                canonical
            ] === value,
            'constraint projection mismatch'
        );
    }
}
