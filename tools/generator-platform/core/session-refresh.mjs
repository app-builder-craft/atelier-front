import { composedSession } from './session-protocol.mjs';
import { canonicalOperationPath } from './application-design-session.mjs';
import { parseStructuredSource } from './source-document.mjs';

const EXTENSION = 'x-session-refresh';
const METHODS = [
    'get',
    'put',
    'post',
    'delete',
    'patch',
    'head',
    'options',
    'trace',
];
const record = (value) =>
    value && typeof value === 'object' && !Array.isArray(value);

function requireBinding(valid, detail) {
    if (!valid) throw new Error('SESSION_REFRESH_BINDING: ' + detail);
}

function dereference(document, schema, section) {
    const prefix = '#/components/' + section + '/';
    const seen = new Set();
    while (record(schema) && Object.hasOwn(schema, '$ref')) {
        const ref = schema.$ref;
        requireBinding(
            typeof ref === 'string' && ref.startsWith(prefix) && !seen.has(ref),
            'invalid local reference'
        );
        seen.add(ref);
        const key = ref
            .slice(prefix.length)
            .replaceAll('~1', '/')
            .replaceAll('~0', '~');
        schema = Object.hasOwn(document.components?.[section] ?? {}, key)
            ? document.components[section][key]
            : undefined;
    }
    return schema;
}

function responseOf(document, entry, status) {
    return dereference(
        document,
        entry.operation.responses?.[status],
        'responses'
    );
}

function bearerGet(document, entry) {
    const { method, path, item, operation } = entry;
    requireBinding(
        method === 'get' &&
            path !== '/' &&
            canonicalOperationPath(path) === path &&
            !item.$ref &&
            !item.servers &&
            !operation.servers &&
            !operation.requestBody &&
            !operation.callbacks,
        'expected a fixed GET on the producer service'
    );
    const security = operation.security ?? document.security;
    const requirement = security?.[0];
    const [name, ...others] = Object.keys(requirement ?? {});
    const scheme =
        name &&
        dereference(
            document,
            document.components?.securitySchemes?.[name],
            'securitySchemes'
        );
    requireBinding(
        security?.length === 1 &&
            !others.length &&
            Array.isArray(requirement?.[name]) &&
            requirement[name].length === 0 &&
            scheme?.type === 'http' &&
            scheme.scheme?.toLowerCase() === 'bearer',
        'expected a single Bearer without scopes'
    );
    const unauthorized = responseOf(document, entry, 401);
    requireBinding(
        unauthorized &&
            record(unauthorized.content?.['application/problem+json']) &&
            header(document, unauthorized, 'www-authenticate') === 'string',
        'expected a Bearer 401'
    );
    return name;
}

function header(document, response, name) {
    const match = Object.keys(response?.headers ?? {}).filter(
        (key) => key.toLowerCase() === name
    );
    if (match.length !== 1) return undefined;
    const value = dereference(document, response.headers[match[0]], 'headers');
    return dereference(document, value?.schema, 'schemas')?.type;
}

function parameters(document, entry) {
    return [
        ...(entry.item.parameters ?? []),
        ...(entry.operation.parameters ?? []),
    ].map((value) => dereference(document, value, 'parameters'));
}

function at(document, root, pointer, required = false) {
    requireBinding(
        typeof pointer === 'string' && (!pointer || pointer.startsWith('/')),
        'invalid projection pointer'
    );
    let schema = dereference(document, root, 'schemas');
    for (const segment of pointer ? pointer.slice(1).split('/') : []) {
        const key = segment.replaceAll('~1', '/').replaceAll('~0', '~');
        if (!Object.hasOwn(schema?.properties ?? {}, key)) return;
        if (
            required &&
            (!nonNullable(schema, 'object') || !schema.required?.includes(key))
        )
            return;
        schema = dereference(document, schema.properties[key], 'schemas');
    }
    return schema;
}

const isType = (schema, type) =>
    schema?.type === type ||
    (Array.isArray(schema?.type) &&
        schema.type.includes(type) &&
        schema.type.every((value) => value === type || value === 'null'));

const nullable = (schema) =>
    schema?.nullable === true ||
    schema?.type === 'null' ||
    (Array.isArray(schema?.type) && schema.type.includes('null'));

const nonNullable = (schema, type) => isType(schema, type) && !nullable(schema);

function requiredProjection(value, pointer, type) {
    requireBinding(
        value,
        pointer +
            ': declare a required non-null ' +
            type +
            ' in the service response schema'
    );
}

function menuOf(document, menu, schema, pointer) {
    const seen = new Set();
    let actions = !menu.actions_pointer;
    while (schema) {
        requireBinding(
            isType(schema, 'array'),
            pointer + ': declare a menu array in the service response schema'
        );
        const item = dereference(document, schema.items, 'schemas');
        requireBinding(
            nonNullable(item, 'object'),
            pointer +
                ': declare non-null menu entries in the service response schema'
        );
        requireBinding(
            !seen.has(item) &&
                isType(at(document, item, menu.path_pointer), 'string'),
            'invalid menu entry'
        );
        requiredProjection(
            nonNullable(at(document, item, menu.label_pointer, true), 'string'),
            menu.label_pointer,
            'menu label (string)'
        );
        seen.add(item);
        if (menu.actions_pointer) {
            const field = at(document, item, menu.actions_pointer);
            if (field) {
                requireBinding(
                    isType(field, 'array') &&
                        isType(
                            dereference(document, field.items, 'schemas'),
                            'string'
                        ),
                    'menu actions must be strings'
                );
                actions = true;
            }
        }
        schema = menu.children_pointer
            ? at(document, item, menu.children_pointer)
            : undefined;
        requireBinding(
            !menu.children_pointer || schema || seen.size > 1,
            'menu must declare its children'
        );
    }
    requireBinding(actions, 'menu must declare the available actions');
}

function projectionOf(document, root, session) {
    const { projection, stages } = session;
    const field = (name) => at(document, root, projection[name], true);
    requireBinding(
        !at(document, root, projection.token_pointer),
        '200 must declare the session projection without its token'
    );
    requiredProjection(
        nonNullable(field('subject_pointer'), 'object'),
        projection.subject_pointer,
        'subject (object)'
    );
    for (const pointer of [
        projection.allowed_paths_pointer,
        projection.permissions_pointer,
    ]) {
        if (pointer === undefined) continue;
        const schema = at(document, root, pointer, true);
        const item = dereference(document, schema?.items, 'schemas');
        requiredProjection(
            nonNullable(schema, 'array') && nonNullable(item, 'string'),
            pointer,
            'array of non-null strings'
        );
    }
    const menu = field('menu_pointer');
    requireBinding(
        menu,
        projection.menu_pointer +
            ': declare the menu as required in the service response schema'
    );
    menuOf(document, session.menu, menu, projection.menu_pointer);
    for (const { predicate } of stages) {
        const schema = at(document, root, predicate.pointer, true);
        if (predicate.operator === 'is-true')
            requiredProjection(
                nonNullable(schema, 'boolean'),
                predicate.pointer,
                'stage predicate (boolean)'
            );
        else
            requireBinding(
                schema,
                predicate.pointer +
                    ': declare the stage predicate as required in the service response schema'
            );
    }
}

// La lecture canonique et le web valident le même transport OpenAPI.
export function readOpenApiSessionRefresh(documents, session) {
    const found = [];
    for (const document of documents) {
        const entries = Object.entries(document.paths ?? {}).flatMap(
            ([path, item]) =>
                METHODS.filter((method) => record(item?.[method])).map(
                    (method) => ({
                        path,
                        item,
                        method,
                        operation: item[method],
                    })
                )
        );
        for (const entry of entries)
            if (Object.hasOwn(entry.operation, EXTENSION))
                found.push({ document, entries, entry });
    }
    if (!found.length) return;
    requireBinding(
        found.length === 1,
        'expected a single x-session-refresh operation for the service'
    );
    const [{ document, entries, entry }] = found;
    const extension = entry.operation[EXTENSION];
    requireBinding(
        /^3\.1\.\d+$/.test(document.openapi) &&
            record(extension) &&
            Object.keys(extension).every((key) =>
                ['pollIntervalSeconds', 'signalOperationId'].includes(key)
            ) &&
            Number.isSafeInteger(extension.pollIntervalSeconds) &&
            extension.pollIntervalSeconds > 0 &&
            extension.pollIntervalSeconds <= Math.floor(2147483647 / 1000),
        'invalid ' + EXTENSION
    );
    const scheme = bearerGet(document, entry);
    const [validator, ...others] = parameters(document, entry);
    requireBinding(
        !others.length &&
            validator?.in === 'header' &&
            validator.name?.toLowerCase() === 'if-none-match' &&
            validator.required !== true &&
            isType(
                dereference(document, validator.schema, 'schemas'),
                'string'
            ),
        'expected optional If-None-Match'
    );
    const success = responseOf(document, entry, 200);
    const unchanged = responseOf(document, entry, 304);
    requireBinding(
        success &&
            unchanged &&
            !Object.keys(unchanged.content ?? {}).length &&
            [success, unchanged].every(
                (response) =>
                    header(document, response, 'etag') === 'string' &&
                    header(document, response, 'cache-control') === 'string'
            ),
        '200 and bodyless 304 must declare ETag and Cache-Control'
    );
    const projection = success.content?.['application/json']?.schema;
    const shape = dereference(document, projection, 'schemas');
    requireBinding(
        isType(shape, 'object') ||
            (shape?.type === undefined && record(shape?.properties)),
        '200 must declare an application/json object projection'
    );
    if (session) projectionOf(document, projection, session);

    let signal;
    if (Object.hasOwn(extension, 'signalOperationId')) {
        const id = extension.signalOperationId;
        requireBinding(
            typeof id === 'string' && id.trim().length > 0,
            'invalid signalOperationId'
        );
        const signals = entries.filter(
            ({ operation }) => operation.operationId === id
        );
        requireBinding(
            signals.length === 1 && signals[0] !== entry,
            'signalOperationId ' +
                JSON.stringify(id) +
                ' must identify one other operation'
        );
        [signal] = signals;
        const response = responseOf(document, signal, 200);
        requireBinding(
            bearerGet(document, signal) === scheme &&
                !parameters(document, signal).length &&
                dereference(
                    document,
                    response?.content?.['text/event-stream']?.schema,
                    'schemas'
                )?.type === 'string' &&
                // RFC 9110 : un nombre de secondes ou une date. Selon la pile,
                // l'export natif écrit l'un ou l'autre type.
                ['integer', 'string'].includes(
                    header(
                        document,
                        responseOf(document, signal, 429),
                        'retry-after'
                    )
                ) &&
                responseOf(document, signal, 503),
            'signal must declare SSE and its retry responses'
        );
    }
    return {
        relecture: entry,
        signal,
        pollSeconds: extension.pollIntervalSeconds,
    };
}

// L'import strict garde ses règles générales. Seuls les en-têtes déjà validés
// du protocole sont rabattus, et la chaîne SSE reçoit un modèle canonique.
export function projectStrictSessionTransport(document, refresh, canonicalId) {
    const paths = { ...document.paths };
    const schemas = { ...document.components?.schemas };
    const { relecture, signal } = refresh;
    let stream;
    for (const entry of [relecture, ...(signal ? [signal] : [])]) {
        const responses = { ...entry.operation.responses };
        const known =
            entry === signal
                ? { 401: ['www-authenticate'], 429: ['retry-after'] }
                : {
                      200: ['etag', 'cache-control'],
                      304: ['etag', 'cache-control'],
                      401: ['www-authenticate'],
                  };
        for (const [status, names] of Object.entries(known)) {
            const response = responseOf(document, entry, status);
            const headers = Object.fromEntries(
                Object.entries(response.headers).filter(
                    ([name]) => !names.includes(name.toLowerCase())
                )
            );
            responses[status] = { ...response, headers };
        }
        if (entry === signal) {
            const response = responseOf(document, entry, 200);
            const media = response.content['text/event-stream'];
            if (!Object.hasOwn(media.schema, '$ref')) {
                const used = new Set(
                    Object.keys(schemas).map((key) =>
                        canonicalId(key, 'schema')
                    )
                );
                const stem =
                    canonicalId(
                        entry.operation.operationId,
                        'signalOperationId'
                    ) + '-stream';
                let id = stem;
                for (let suffix = 2; used.has(id); suffix++)
                    id = stem + '-' + suffix;
                schemas[id] = {
                    ...media.schema,
                    description:
                        media.schema.description ?? response.description,
                };
                responses[200] = {
                    ...response,
                    content: {
                        ...response.content,
                        'text/event-stream': {
                            ...media,
                            schema: { $ref: '#/components/schemas/' + id },
                        },
                    },
                };
                stream = {
                    id,
                    locator:
                        '#/paths/' +
                        entry.path +
                        '/' +
                        entry.method +
                        '/responses/200/content/text/event-stream/schema',
                };
            }
        }
        paths[entry.path] = {
            ...paths[entry.path],
            [entry.method]: { ...entry.operation, responses },
        };
    }
    return {
        document: {
            ...document,
            paths,
            components: { ...document.components, schemas },
        },
        stream,
    };
}

// Les sources OpenAPI sont déjà liées au contrat canonique et au manifeste.
// Le flux reste une capacité de session, sans devenir une action de page JSON.
export async function sessionRefreshConfiguration(
    design,
    experience,
    contracts,
    read
) {
    const session = composedSession(experience.session);
    const operationRef = design.pages
        .find(({ id }) => id === session.producer.page_id)
        ?.actions.find(
            ({ id }) => id === session.producer.action_id
        )?.operation_ref;
    const contract = contracts.get(operationRef?.contract_id)?.contract;
    const producer = contract?.operations.find(
        ({ id }) => id === operationRef.operation_id
    );
    if (!producer) return;
    const sourceIds = new Set(
        producer.evidence.map(({ source_id }) => source_id)
    );
    const documents = [];
    for (const source of contract.sources) {
        if (source.kind !== 'openapi' || !sourceIds.has(source.id)) continue;
        documents.push(
            parseStructuredSource(await read(source), 'OpenAPI source')
        );
    }
    const refresh = readOpenApiSessionRefresh(documents, session);
    if (!refresh) return;
    const { relecture, signal, pollSeconds } = refresh;
    return {
        contract_id: contract.contract.id,
        service_id: producer.service_id,
        path: relecture.path,
        pollSeconds,
        ...(signal ? { signalPath: signal.path } : {}),
    };
}
