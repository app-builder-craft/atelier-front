import { isDeepStrictEqual } from 'node:util';
import { InputLimitError } from './input-limits.mjs';
import { inputBudget } from './input-budget-options.mjs';
import { selectedOpenApiPrimitives as api } from '../adapters/openapi-adapter.mjs';
import {
    admitsNull,
    annotations,
    normalizeNullSchema,
} from '../adapters/openapi-null.mjs';

class OverlayRefusal extends Error {}

export function requireOverlay(ok, reason, cause) {
    if (!ok)
        throw new OverlayRefusal(
            'OpenAPI Overlay: ' + reason,
            cause && { cause }
        );
}

export function actionError(number, error) {
    const reason =
        error instanceof OverlayRefusal
            ? error.message
            : error instanceof InputLimitError
              ? error.publicDiagnostic
              : 'invalid target or evidence';
    return new Error('OpenAPI Overlay action ' + number + ': ' + reason);
}

export function atAction(number, evaluate) {
    try {
        return evaluate();
    } catch (error) {
        throw actionError(number, error);
    }
}

// Le message du parcours commun cite un nom. Le refus donne une position.
function attempt(evaluate, reason) {
    try {
        return evaluate();
    } catch (error) {
        return requireOverlay(false, reason, error);
    }
}
const modelId = (name, position) =>
    attempt(
        () => api.canonicalId(name, position),
        'no canonical id from ' + position
    );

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
                requireOverlay(
                    typeof part === 'string' && part.isWellFormed(),
                    'invalid unicode'
                );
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

// Source unique des positions : OpenAPI 3.0 à 3.2 et JSON Schema 2020-12. Une
// valeur texte est le genre d'un objet ou d'une liste. Un tableau décrit une
// table dont les clés sont des noms : rang affiché, genre des valeurs et, si la
// spécification les y admet, extensions `x-`. Une clé absente d'ici reste lue
// comme un mot-clé et transmet le genre de son parent.
const grammar = {
    object: {
        paths: ['path', 'object', 'x-'],
        webhooks: ['webhook', 'object'],
        components: 'components',
        additionalOperations: ['operation', 'object'],
        parameters: 'object',
        requestBody: 'object',
        responses: ['response', 'object', 'x-'],
        callbacks: ['callback', 'object'],
        security: ['security scheme', 'data'],
        scopes: ['scope', 'data'],
        servers: 'object',
        variables: ['variable', 'object'],
        content: ['media type', 'object'],
        headers: ['header', 'object'],
        encoding: ['encoding', 'object'],
        links: ['link', 'link'],
        schema: 'schema',
        itemSchema: 'schema',
        example: 'data',
        examples: ['example', 'object'],
        value: 'data',
        dataValue: 'data',
    },
    components: {
        schemas: ['schema', 'schema'],
        responses: ['response', 'object'],
        parameters: ['parameter', 'object'],
        examples: ['example', 'object'],
        requestBodies: ['request body', 'object'],
        headers: ['header', 'object'],
        securitySchemes: ['security scheme', 'object'],
        links: ['link', 'link'],
        callbacks: ['callback', 'object'],
        pathItems: ['path item', 'object'],
        mediaTypes: ['media type', 'object'],
    },
    link: { parameters: 'data', requestBody: 'data', server: 'object' },
    schema: {
        properties: ['field', 'schema'],
        patternProperties: ['pattern', 'schema'],
        $defs: ['definition', 'schema'],
        definitions: ['definition', 'schema'],
        dependentSchemas: ['dependency', 'schema'],
        dependencies: ['dependency', 'schema'],
        dependentRequired: ['dependency', 'data'],
        discriminator: 'schema',
        default: 'data',
        example: 'data',
        examples: 'data',
        enum: 'data',
        const: 'data',
    },
};
// Ces mots-clés déplacent la résolution des références ou en cachent une.
// `constructor` et `prototype` n'en sont pas : hors d'un nom, rien ne les admet.
const unsafeKeywords = new Set([
    '$id',
    '$anchor',
    '$dynamicAnchor',
    '$dynamicRef',
    '$recursiveRef',
    '$schema',
    'operationRef',
    'externalValue',
    'mapping',
    'constructor',
    'prototype',
]);

// Position d'une entrée et genre de sa valeur. Seul un mot-clé public est cité.
function locateEntry(kind, inList, key, rank) {
    if (inList) return ['item ' + rank, kind];
    if (Array.isArray(kind)) {
        const [label, next, extension] = kind;
        return [
            label + ' ' + rank,
            extension && key.startsWith(extension) ? 'data' : next,
        ];
    }
    if (kind === 'data' || key.startsWith('x-'))
        return ['entry ' + rank, 'data'];
    const known = Object.hasOwn(grammar[kind], key);
    const next = known ? grammar[kind][key] : kind;
    if (Array.isArray(next)) return ['', next];
    const named = known || publicKeywords.has(key) || api.methods.includes(key);
    return [named ? key : 'entry ' + rank, next];
}

export function inspectTree(
    value,
    limit = inputBudget().bytes,
    root = 'object'
) {
    const references = new Map();
    let remaining = limit;
    function visit(node, kind, position) {
        const safe = (ok, reason, where = position) => {
            if (!ok)
                requireOverlay(
                    false,
                    reason + ' at ' + (where || 'document root')
                );
        };
        requireOverlay(--remaining >= 0, 'traversal budget');
        if (typeof node === 'string')
            safe(node.isWellFormed(), 'unsafe unicode');
        if (typeof node === 'number')
            safe(
                Number.isFinite(node) &&
                    (!Number.isInteger(node) || Number.isSafeInteger(node)),
                'unsafe number'
            );
        if (node === null || typeof node !== 'object') return;
        const inList = Array.isArray(node);
        const keyword = !inList && !Array.isArray(kind) && kind !== 'data';
        for (const [i, [key, child]] of Object.entries(node).entries()) {
            const [step, next] = locateEntry(kind, inList, key, i + 1);
            const where = step ? (position + ' ' + step).trim() : position;
            safe(key.isWellFormed(), 'unsafe unicode in name', where);
            // Seule clé qu'une affectation simple ne crée pas : elle remplace
            // le prototype. Elle est refusée partout, même comme nom.
            safe(key !== '__proto__', 'unsafe name __proto__', where);
            if (keyword)
                safe(!unsafeKeywords.has(key), 'unsafe keyword ' + key);
            if (keyword && key === '$ref') {
                safe(
                    typeof child === 'string' && refPattern.test(child),
                    'unsafe reference (local reference required)'
                );
                references.set(child, (references.get(child) ?? 0) + 1);
            }
            visit(child, next, where);
        }
    }
    visit(value, root, '');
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
    const ids = Object.keys(schemas).map((other, i) =>
        modelId(other, 'schema ' + (i + 1))
    );
    const id = modelId(name, 'component');
    for (const [i, [other, model]] of Object.entries(schemas).entries()) {
        requireOverlay(
            other === name || ids[i] !== id,
            'component id collision'
        );
        requireOverlay(!model.discriminator, 'implicit discriminator mapping');
    }
}

// Une seule table pour les projections sans perte du profil. Les clés
// inconnues ne sont jamais reprises telles quelles dans un diagnostic.
const scalars = ['string', 'integer', 'number', 'boolean'];
// `binary` manque : le contrat le refuse dans une réponse JSON.
const formats = { date: 'date', 'date-time': 'datetime', uuid: 'uuid' };
const constraints = {
    minLength: { types: ['string'], key: 'min_length', add: 'string' },
    maxLength: { types: ['string'], key: 'max_length', add: 'string' },
    minimum: { types: ['integer', 'number'], key: 'minimum', add: 'integer' },
    maximum: { types: ['integer', 'number'], key: 'maximum', add: 'integer' },
    pattern: { types: ['string'], key: 'pattern' },
    minItems: { types: ['array'], key: 'min_items' },
    maxItems: { types: ['array'], key: 'max_items' },
};
const described = ['type', 'description', 'nullable'];
const objectKeys = [
    ...described,
    'properties',
    'required',
    'additionalProperties',
];
const itemKeys = [...described, 'format', 'items'];
const fieldKeys = [...itemKeys, 'enum', ...Object.keys(constraints)];
const referenceKeys = ['$ref', 'description', 'nullable'];
// Sans effet sur la validation d'une réponse. `writeOnly` n'en est pas : en
// OpenAPI 3.0, il lève `required` dans une réponse et la projection le garde.
const neutral = (key) =>
    (annotations.has(key) && key !== 'writeOnly') ||
    key === '$comment' ||
    key.startsWith('x-');
const publicKeywords = new Set([
    'minProperties',
    'maxProperties',
    'const',
    'multipleOf',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'uniqueItems',
    'allOf',
    'anyOf',
    'oneOf',
    'not',
    '$ref',
    ...annotations,
    ...objectKeys,
    ...fieldKeys,
]);

function allowedKeys(schema, allowed, location) {
    requireOverlay(record(schema), 'expected ' + location);
    for (const key of Object.keys(schema)) {
        if (!allowed.includes(key))
            requireOverlay(
                false,
                'unsupported ' +
                    location +
                    ' constraint: ' +
                    (publicKeywords.has(key) ? key : 'unknown keyword')
            );
    }
}

// Écriture unique d'un schéma, par la normalisation du parcours commun : un
// type simple et un booléen `nullable`. `union` garde l'origine de la nullité.
function readSchema(source, position, keys, withReference = keys) {
    requireOverlay(record(source), 'expected ' + position);
    const union = ['oneOf', 'anyOf'].find((key) => Object.hasOwn(source, key));
    const schema = attempt(
        () => normalizeNullSchema(source, position),
        'unsupported ' + position + (union ? ' constraint: ' + union : ' enum')
    );
    allowedKeys(
        schema,
        [
            ...(Object.hasOwn(schema, '$ref') ? withReference : keys),
            ...Object.keys(schema).filter(neutral),
        ],
        position
    );
    const { type, nullable } = attempt(
        () => api.schemaBaseType(schema, position),
        'unsupported ' + position + ' type'
    );
    // À côté de `$ref`, seule une union admet vraiment la valeur nulle.
    requireOverlay(
        (!Object.hasOwn(schema, 'nullable') || schema.nullable === nullable) &&
            (!nullable || union || !Object.hasOwn(schema, '$ref')),
        'unsupported ' + position + ' nullable'
    );
    return { ...schema, type, nullable, union };
}

function objectShape(model) {
    const { type, nullable } = readSchema(model, 'non-null object', objectKeys);
    requireOverlay(!nullable, 'unsupported non-null object nullable');
    requireOverlay(
        type === 'object' &&
            record(model.properties) &&
            (!Object.hasOwn(model, 'additionalProperties') ||
                model.additionalProperties === false),
        'unsupported object shape'
    );
    if (Object.hasOwn(model, 'required')) {
        const required = model.required;
        requireOverlay(
            Array.isArray(required) &&
                new Set(required).size === required.length &&
                required.every(
                    (k) =>
                        typeof k === 'string' &&
                        Object.hasOwn(model.properties, k)
                ),
            'invalid required fields'
        );
    }
}

function projectedType(schema, position) {
    if (Object.hasOwn(schema, '$ref')) {
        requireOverlay(
            schema.$ref.startsWith(schemaPrefix),
            'unsupported ' + position + ' reference'
        );
        return {
            kind: 'model',
            model_id: modelId(
                schema.$ref.slice(schemaPrefix.length),
                position + ' reference'
            ),
        };
    }
    const { type, nullable } = schema;
    if (Object.hasOwn(schema, 'format'))
        requireOverlay(
            type === 'string' &&
                typeof schema.format === 'string' &&
                Object.hasOwn(formats, schema.format),
            'unsupported ' + position + ' format'
        );
    if (type === 'array') {
        const inner = position + ' items';
        const items = readSchema(schema.items, inner, itemKeys, referenceKeys);
        requireOverlay(!items.nullable, 'unsupported ' + inner + ' nullable');
        return { kind: 'array', items: projectedType(items, inner) };
    }
    requireOverlay(
        (scalars.includes(type) || (type === 'null' && nullable)) &&
            !Object.hasOwn(schema, 'items'),
        'unsupported ' + position + ' type'
    );
    return { kind: 'primitive', name: formats[schema.format] ?? type };
}

const readField = (source, position) =>
    readSchema(source, position, fieldKeys, referenceKeys);

// `schemas` : ceux du document, en lecture tolérante. Elle remplace une
// description absente et suit la valeur nulle à travers une référence.
function expectedField(source, position, required, schemas) {
    const schema = readField(source, position);
    const type = projectedType(schema, position);
    const { union } = schema;
    const nullable =
        schema.nullable ||
        Boolean(
            schemas &&
            Object.hasOwn(schema, '$ref') &&
            admitsNull(schemas[schema.$ref.slice(schemaPrefix.length)])
        );
    requireOverlay(
        schemas ||
            (typeof schema.description === 'string' &&
                schema.description.trim()),
        position + ' description required'
    );
    // Hors union, un champ nullable n'admet la valeur nulle que si `enum` la cite.
    if (Object.hasOwn(schema, 'enum'))
        requireOverlay(
            type.kind === 'primitive' &&
                Array.isArray(schema.enum) &&
                schema.enum.some((value) => value !== null) &&
                (!nullable || union || schema.enum.includes(null)),
            'unsupported ' + position + ' enum'
        );
    const values = schema.enum?.filter((value) => value !== null);
    const bounds = {};
    for (const [name, { types, key }] of Object.entries(constraints)) {
        if (!Object.hasOwn(schema, name)) continue;
        const value = schema[name];
        requireOverlay(
            types.includes(schema.type) &&
                (name === 'pattern'
                    ? typeof value === 'string' && value.length > 0
                    : schema.type === 'string' || schema.type === 'array'
                      ? Number.isSafeInteger(value) && value >= 0
                      : Number.isFinite(value)),
            'unsupported ' + position + ' constraint: ' + name
        );
        bounds[key] = value;
    }
    requireOverlay(
        (bounds.min_length ?? 0) <= (bounds.max_length ?? Infinity) &&
            (bounds.min_items ?? 0) <= (bounds.max_items ?? Infinity) &&
            (bounds.minimum ?? -Infinity) <= (bounds.maximum ?? Infinity),
        position + ' contradictory limits'
    );
    return {
        type,
        required,
        nullable,
        allowed_values: values,
        constraints: Object.keys(bounds).length ? bounds : undefined,
    };
}

function expectedFields(model, field, update, schemas) {
    const required = new Set(model.required ?? []);
    return new Map(
        Object.entries(model.properties).map(([name, schema], i) => [
            name,
            expectedField(
                name === field ? { ...schema, ...update } : schema,
                'field ' + (i + 1),
                required.has(name),
                schemas
            ),
        ])
    );
}

function fieldTarget(raw, refs, action, tolerant) {
    const matches = [];
    for (const response of responses(raw)) {
        const { schema } = response;
        if (!schema.$ref?.startsWith(schemaPrefix)) continue;
        const name = schema.$ref.slice(schemaPrefix.length);
        const model = raw.components.schemas[name];
        if (refs.get(schema.$ref) !== 1 || !record(model?.properties)) continue;
        for (const [i, field] of Object.keys(model.properties).entries()) {
            const parts = ['components', 'schemas', name, 'properties', field];
            const position = 'field ' + (i + 1);
            if (normalizedPath(parts) === action.target)
                matches.push({ parts, name, field, position, response });
        }
    }
    const target = uniqueTarget(matches);
    allowedKeys(target.response.schema, ['$ref'], 'response schema');
    exclusive(raw, refs, target.name, 1);
    const [key] = Object.keys(action.update);
    requireOverlay(
        exact(action.update, [key]) &&
            Object.hasOwn(constraints, key) &&
            constraints[key].add,
        'one representable constraint required'
    );
    const { add: type } = constraints[key];
    const value = action.update[key];
    const model = raw.components.schemas[target.name];
    requireOverlay(!Object.hasOwn(model, '$ref'), 'component alias');
    const { field, position } = target;
    const property = readField(model.properties[field], position);
    requireOverlay(
        property.type === type &&
            Number.isSafeInteger(value) &&
            (type !== 'string' || value >= 0),
        position + ' constraint type'
    );
    requireOverlay(
        !Object.hasOwn(property, 'enum') && !Object.hasOwn(property, 'pattern'),
        'unsupported ' + position + ' constraints'
    );
    objectShape(model);
    const fields = expectedFields(
        model,
        field,
        action.update,
        tolerant ? raw.components.schemas : undefined
    );
    return { ...target, fields };
}

function completeObject(model) {
    objectShape(model);
    requireOverlay(
        Object.keys(model.properties).length > 0 &&
            model.additionalProperties === false &&
            typeof model.description === 'string' &&
            model.description.trim() &&
            (model.required === undefined || model.required.length > 0),
        'complete non-null object required'
    );
    for (const [i, source] of Object.values(model.properties).entries()) {
        const position = 'component field ' + (i + 1);
        const { type } = readSchema(source, position, described);
        requireOverlay(
            scalars.includes(type),
            'unsupported ' + position + ' type'
        );
    }
}

function newComponent(raw, refs, add) {
    requireOverlay(
        /^3\.1\.\d+$/.test(raw.openapi) &&
            (!Object.hasOwn(raw, 'jsonSchemaDialect') ||
                [
                    'https://spec.openapis.org/oas/3.1/dialect/base',
                    'https://json-schema.org/draft/2020-12/schema',
                ].includes(raw.jsonSchemaDialect)),
        'OpenAPI 3.1 dialect required'
    );
    const [name] = Object.keys(add.update);
    requireOverlay(
        exact(add.update, [name]) &&
            /^[A-Za-z][A-Za-z0-9._-]*$/.test(name) &&
            !Object.hasOwn(raw.components.schemas, name),
        'one new schema required'
    );
    exclusive(raw, refs, name, 0);
    completeObject(add.update[name]);
    return { name, fields: expectedFields(add.update[name]) };
}

function adjacentResponse(raw, name, link) {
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
    return response;
}

export function responseTargets(raw, refs, actions, tolerant = false) {
    // Seule la lecture tolérante rend utile un complément sans réponse.
    if (tolerant && actions.length === 0) return { paths: [] };
    const first = raw.servers.length + 2;
    const target = atAction(first, () => {
        requireOverlay(
            record(raw.components?.schemas),
            'missing components.schemas'
        );
        if (actions.length === 1)
            return fieldTarget(raw, refs, actions[0], tolerant);
        requireOverlay(actions.length === 2, 'response action count');
        return newComponent(raw, refs, actions[0]);
    });
    if (target.parts)
        return { ...target, action: first, paths: [target.parts] };
    const response = atAction(first + 1, () =>
        adjacentResponse(raw, target.name, actions[1])
    );
    return {
        ...target,
        action: first,
        response,
        paths: [['components', 'schemas'], response.path],
    };
}

export function checkProjection(contract, target, reading) {
    const { response, name, fields, action } = target;
    const projected = atAction(action + target.paths.length - 1, () => {
        const key = response.method.toUpperCase() + ' ' + response.route;
        const excluded = reading?.excluded.find(
            ({ operation }) => operation === key
        );
        requireOverlay(
            !excluded,
            'completed operation is excluded: ' + excluded?.reason
        );
        const operation = contract.operations.find(
            (op) =>
                op.path === response.route &&
                op.method === response.method.toUpperCase()
        );
        const body = operation?.responses.find(
            (r) => r.status === Number(response.status)
        )?.body;
        const id = api.canonicalId(name, 'component');
        const model = contract.models.find((m) => m.id === id);
        requireOverlay(
            body?.model_id === id && model?.kind === 'object',
            'response projection mismatch'
        );
        return model;
    });
    atAction(action, () => {
        const remaining = new Map(fields);
        const mismatch = target.parts
            ? 'constraint projection mismatch'
            : 'component projection mismatch';
        for (const field of projected.fields) {
            const expected = remaining.get(field.name);
            requireOverlay(
                expected &&
                    Object.entries(expected).every(([key, value]) =>
                        isDeepStrictEqual(field[key], value)
                    ),
                mismatch
            );
            remaining.delete(field.name);
        }
        requireOverlay(remaining.size === 0, mismatch);
    });
}
