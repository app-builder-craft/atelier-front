// Lecture tolérante, second temps : préparer les opérations, leurs paramètres,
// leurs corps et leurs réponses. Toute opération du document est rendue, soit
// à compiler, soit déjà exclue avec sa raison.
import { selectedOpenApiPrimitives as api } from './openapi-adapter.mjs';
import {
    componentWords,
    fieldWords,
    hasText,
    operationWords,
    requestWords,
    responseWords,
} from './openapi-reading.mjs';
import { record, SCHEMAS, schemaReader } from './openapi-tolerant-schemas.mjs';

const pathKeys = ['$ref', 'summary', 'description', 'servers', 'parameters'];

const mapped = (value, evaluate) =>
    record(value)
        ? Object.fromEntries(
              Object.entries(value).map(([name, node]) => [
                  name,
                  record(node) && !Object.hasOwn(node, '$ref')
                      ? evaluate(name, node)
                      : node,
              ])
          )
        : value;

function readParameter(reader, parameter, words, at) {
    if (!record(parameter) || Object.hasOwn(parameter, '$ref'))
        return parameter;
    const result = { ...parameter };
    const { name, style, explode } = parameter;
    reader.label(result, hasText(name) ? name : 'parameter', at);
    const usual = parameter.in === 'query' ? 'form' : 'simple';
    reader.ignore(
        parameter,
        [
            ...['name', 'in', 'required', 'schema'],
            ...(style === usual ? ['style'] : []),
            ...(explode === ((style ?? usual) === 'form') ? ['explode'] : []),
            ...['allowReserved', 'allowEmptyValue'].filter(
                (key) => parameter[key] === false
            ),
        ],
        at
    );
    if (record(parameter.schema))
        result.schema = reader.reduce(
            parameter.schema,
            { at: at + '/schema', words: fieldWords(words, name) },
            'parameter'
        );
    return result;
}

function readBody(reader, body, words, at) {
    reader.ignore(body, ['content', 'required'], at);
    if (!record(body.content)) return body;
    const place = { at: at + '/content', words };
    return { ...body, content: reader.content(body.content, place) };
}

function readResponse(reader, response, words, name, at) {
    // En-têtes et liens ne changent ni l'appel ni le corps : signalés, puis laissés.
    const { headers: _headers, links: _links, ...result } = response;
    reader.label(result, name, at);
    reader.ignore(response, ['content'], at);
    if (record(response.content)) {
        const place = { at: at + '/content', words };
        result.content = reader.content(response.content, place, true);
    }
    return result;
}

function readComponents(reader, components) {
    const group = (section, evaluate) =>
        mapped(components[section], (name, node) => {
            const at = '#/components/' + section + '/' + name;
            return reader.within(at, () => evaluate(node, name, at));
        });
    return {
        ...components,
        schemas: Object.fromEntries(
            Object.entries(components.schemas ?? {}).map(([name, schema]) => {
                const at = SCHEMAS + name;
                const place = { at, words: name, label: name };
                return [
                    name,
                    reader.within(at, () => reader.model(schema, place)),
                ];
            })
        ),
        responses: group('responses', (node, name, at) =>
            readResponse(
                reader,
                node,
                componentWords('response', name),
                name,
                at
            )
        ),
        requestBodies: group('requestBodies', (node, name, at) =>
            readBody(reader, node, componentWords('request', name), at)
        ),
        parameters: group('parameters', (node, name, at) =>
            readParameter(reader, node, componentWords('parameter', name), at)
        ),
        securitySchemes: group('securitySchemes', (node, name, at) => {
            const scheme = { ...node };
            reader.label(scheme, name, at);
            reader.ignore(node, ['type', 'scheme'], at);
            return scheme;
        }),
    };
}

function readOperation(reader, operation, { method, route, key, at }) {
    const words = operationWords(method, route);
    const result = { ...operation };
    if (!hasText(operation.operationId)) {
        result.operationId = words;
        reader.note('derived-operation-id', at);
    }
    if (!hasText(operation.description) && hasText(operation.summary))
        result.description = operation.summary;
    reader.label(result, key, at);
    reader.ignore(
        operation,
        [
            ...['operationId', 'summary', 'tags', 'parameters', 'requestBody'],
            ...['responses', 'security', 'callbacks', 'servers'],
        ],
        at
    );
    if (Array.isArray(operation.parameters))
        result.parameters = operation.parameters.map((parameter, index) =>
            readParameter(reader, parameter, words, at + '/parameters/' + index)
        );
    const { requestBody } = operation;
    if (record(requestBody) && !Object.hasOwn(requestBody, '$ref'))
        result.requestBody = readBody(
            reader,
            requestBody,
            requestWords(words),
            at + '/requestBody'
        );
    result.responses = mapped(operation.responses, (status, response) => {
        const place = at + '/responses/' + status;
        // Une limite sur ce corps ne vaut que pour cette réponse.
        return reader.within(place, () =>
            readResponse(
                reader,
                response,
                responseWords(words, status),
                'HTTP ' + status,
                place
            )
        );
    });
    return result;
}

const UNSUPPORTED = {
    item: 'referenced or invalid path item',
    method: 'method not represented by the canonical contract',
    servers: 'path-level servers are not supported',
};

// Toute opération du document est rendue : soit à compiler, soit exclue.
function readPaths(reader, document) {
    const operations = [];
    const excluded = [];
    for (const [route, item] of Object.entries(document.paths ?? {})) {
        const base = '#/paths/' + route;
        const exclude = (verb, reason, at = base) =>
            excluded.push({ operation: verb + ' ' + route, at, reason });
        if (!record(item) || Object.hasOwn(item, '$ref')) {
            exclude('*', UNSUPPORTED.item);
            continue;
        }
        const parameters = Array.isArray(item.parameters)
            ? reader.within(base, () =>
                  item.parameters.map((parameter, index) =>
                      readParameter(
                          reader,
                          parameter,
                          componentWords('path', route),
                          base + '/parameters/' + index
                      )
                  )
              )
            : item.parameters;
        for (const [method, operation] of Object.entries(item)) {
            if (pathKeys.includes(method) || method.startsWith('x-')) continue;
            const verb = method.toUpperCase();
            const at = base + '/' + method;
            if (method === 'additionalOperations')
                for (const name of Object.keys(operation ?? {}))
                    exclude(name, UNSUPPORTED.method, at + '/' + name);
            else if (!api.methods.includes(method) || !record(operation))
                exclude(verb, UNSUPPORTED.method, at);
            else if (item.servers) exclude(verb, UNSUPPORTED.servers);
            else {
                const place = { method, route, at, key: verb + ' ' + route };
                operations.push({
                    ...place,
                    parameters,
                    source: operation,
                    operation: reader.within(at, () =>
                        readOperation(reader, operation, place)
                    ),
                });
            }
        }
    }
    return { operations, excluded };
}

export function readDocument(raw) {
    const document = structuredClone(raw);
    const reader = schemaReader(document);
    if (record(document.info)) {
        const { title, version } = document.info;
        reader.label(document.info, title, '#/info/description');
        if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version ?? '')) {
            document.info.version = '0.0.0';
            reader.note('unusable-version', '#/info/version');
        }
    }
    for (const name of Object.keys(document.webhooks ?? {}))
        reader.note('webhook', '#/webhooks/' + name);
    delete document.webhooks;
    const dialect = document.jsonSchemaDialect;
    if (dialect !== undefined && !/\/oas\/3\.1\/dialect\/base$/.test(dialect))
        reader.ignore({ jsonSchemaDialect: dialect }, [], '#');
    document.components = readComponents(reader, document.components ?? {});
    const { operations, excluded } = readPaths(reader, document);
    const inline = reader.nameInlineSchemas();
    for (const [name, entry] of inline)
        document.components.schemas[name] = entry.schema;
    return { document, reader, inline, operations, excluded };
}
