import { SIGNATURE } from '../generator-platform/core/atelier-signature.mjs';

export const METHODS = [
    'get',
    'put',
    'post',
    'delete',
    'patch',
    'head',
    'options',
    'trace',
];
const form = 'application/x-www-form-urlencoded';

function* operations(document) {
    for (const [path, item] of Object.entries(document.paths ?? {}))
        for (const method of METHODS)
            if (item[method]) yield { path, method, operation: item[method] };
}

export function operationKeys(document) {
    return new Set(
        Array.from(
            operations(document),
            ({ path, method }) => method.toUpperCase() + ' ' + path
        )
    );
}

export function reconcileOperations(before, after, removed) {
    for (const id of before)
        if (after.has(id) === removed.has(id))
            throw new Error('PUBLIC_PROJECTION_OPERATION: ' + id);
    for (const id of [...after, ...removed])
        if (!before.has(id)) throw new Error('PUBLIC_PROJECTION_ORIGIN: ' + id);
}

function resolveLocal(document, value) {
    const seen = new Set();
    while (value?.$ref) {
        const ref = value.$ref;
        if (!ref.startsWith('#/components/') || seen.has(ref))
            throw new Error('PUBLIC_PROJECTION_REFERENCE');
        seen.add(ref);
        value = ref
            .slice(2)
            .split('/')
            .reduce((node, part) => {
                const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
                if (!node || !Object.hasOwn(node, key))
                    throw new Error('PUBLIC_PROJECTION_REFERENCE');
                return node[key];
            }, document);
    }
    return value;
}

function admittedQuery(schema) {
    if (schema.type === 'boolean')
        return Object.keys(schema).every((key) =>
            ['type', 'description', 'default', 'enum', 'nullable'].includes(key)
        );
    if (schema.type === 'integer')
        return ![
            'multipleOf',
            'exclusiveMinimum',
            'exclusiveMaximum',
            'anyOf',
            'oneOf',
            'allOf',
        ].some((key) => key in schema);
    return (
        schema.type === 'string' &&
        !['date', 'date-time', 'uuid', 'binary'].includes(schema.format) &&
        !['anyOf', 'oneOf', 'allOf'].some((key) => key in schema)
    );
}

export function projectVariant(projected, variant) {
    const stages = {
        'github-f': ['target'],
        'github-c': ['target', 'session'],
        'github-q': ['target', 'session', 'query'],
        'stripe-c': ['target'],
        'stripe-g': ['target', 'get'],
        'stripe-q': ['target', 'get', 'query'],
        'stripe-j': ['target', 'get', 'query', 'form'],
    };
    if (!Object.hasOwn(stages, variant))
        throw new Error('PUBLIC_PROJECTION_VARIANT');
    const document = structuredClone(projected);
    const rules = new Map();
    function record(rule, operation) {
        const changes = rules.get(rule) ?? [];
        changes.push(operation);
        rules.set(rule, changes);
    }
    const steps = stages[variant];
    const metadata = document[SIGNATURE.openapiExtension + 'contract'];
    if (
        metadata.lifecycle !== 'reference' ||
        metadata.authority !== 'observational'
    )
        throw new Error('PUBLIC_PROJECTION_TARGET');
    metadata.lifecycle = 'implemented';
    metadata.authority = 'authoritative';
    record('contract-target', '#');
    if (steps.includes('session')) {
        if (
            document.security ||
            Object.keys(document.components.securitySchemes ?? {}).length
        )
            throw new Error('PUBLIC_PROJECTION_SECURITY');
        document.components.securitySchemes = {
            bearerAuth: {
                type: 'http',
                scheme: 'bearer',
                description: 'Service de mesure',
            },
        };
        document.security = [{ bearerAuth: [] }];
        record('session-fixture', '#');
    }
    for (const { path, method, operation } of operations(document)) {
        const key = method.toUpperCase() + ' ' + path;
        const body = resolveLocal(document, operation.requestBody);
        if (steps.includes('get') && method === 'get' && body) {
            for (const media of Object.values(body.content ?? {}))
                if (
                    Object.keys(
                        resolveLocal(document, media.schema)?.properties ?? {}
                    ).length
                )
                    throw new Error('PUBLIC_PROJECTION_NONEMPTY_GET');
            delete operation.requestBody;
            record('empty-get-body', key);
        }
        if (steps.includes('query') && method === 'get' && operation.parameters)
            operation.parameters = operation.parameters.filter((parameter) => {
                const resolved = resolveLocal(document, parameter);
                if (
                    resolved.in !== 'query' ||
                    resolved.required ||
                    admittedQuery(resolveLocal(document, resolved.schema) ?? {})
                )
                    return true;
                record('optional-query-shape', key);
                return false;
            });
        if (
            steps.includes('form') &&
            ['post', 'put', 'patch', 'delete'].includes(method) &&
            body?.content &&
            Object.keys(body.content).length === 1 &&
            body.content[form]
        ) {
            const schema = body.content[form].schema;
            if (
                !Object.keys(resolveLocal(document, schema)?.properties ?? {})
                    .length
            ) {
                delete operation.requestBody;
                record('empty-command-body', key);
            } else {
                if (!body.required) record('form-required', key);
                operation.requestBody = {
                    ...body,
                    required: true,
                    content: { 'application/json': { schema } },
                };
                record('form-as-json', key);
            }
        }
    }
    reconcileOperations(
        operationKeys(projected),
        operationKeys(document),
        new Set()
    );
    return {
        document,
        rules: [...rules].map(([diagnostic, origins]) => ({
            diagnostic,
            count: origins.length,
            origins,
        })),
    };
}
