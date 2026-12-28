import { inputBudget } from './input-budget-options.mjs';
import { checkSize, checkDepth, InputLimitError } from './input-limits.mjs';
import { isMultipart, multipartFieldsError } from './action-request-files.mjs';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, relative } from 'node:path';

import { validateJsonSchema } from '../validate-ir.mjs';
import { validateBackendContract } from './backend-contract.mjs';
import { observationInputPrimitives as io } from './runtime-observation-evidence.mjs';

// La lecture du graphe de résultat utilise la profondeur du lecteur de contrat.
export const ACTION_RESULT_GRAPH_LIMITS = Object.freeze({
    get depth() {
        return inputBudget().depth;
    },
});
export {
    CONTRACT_GRAPH_LIMITS,
    parseContractGraph,
} from './backend-contract-reader.mjs';

const PRIMITIVES = new Set([
    'boolean',
    'integer',
    'number',
    'string',
    'uuid',
    'null',
]);
const NUMERIC_CONSTRAINTS = new Set([
    'min_length',
    'max_length',
    'minimum',
    'maximum',
    'min_items',
    'max_items',
]);
const plain = (value) =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const exact = (value, required, optional = []) =>
    plain(value) &&
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => [...required, ...optional].includes(key));
const id = (value) =>
    typeof value === 'string' &&
    /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(value);
const fieldName = (value) => typeof value === 'string' && value.length > 0;

function fail(code, details) {
    const error = Object.assign(new Error(code), details);
    error.name = 'ActionResultGraphError';
    error.stack = code;
    throw error;
}

function schema(name) {
    const path = new URL(`../schemas/${name}.schema.json`, import.meta.url);
    if (statSync(path).size > 524288) fail('AR_GRAPH_LIMIT');
    return io.parseSchema(readFileSync(path));
}

export async function readActionRequestDefinition(path, suppliedDocument) {
    let document = suppliedDocument;
    try {
        document ??= await io.boundedFile(
            dirname(path),
            basename(path),
            inputBudget().bytes
        );
    } catch (error) {
        if (error instanceof InputLimitError) throw error;
        fail('AR_GRAPH_FILE');
    }
    if (!Buffer.isBuffer(document)) fail('AR_GRAPH_LIMIT');
    checkSize(document.length, 'action definition');
    try {
        return { document, definition: io.parse(document) };
    } catch (error) {
        if (error instanceof InputLimitError) throw error;
        fail('AR_GRAPH_PARSE');
    }
}

export function actionGraphSnapshotReader(contract, root) {
    if (!Array.isArray(contract.sources)) fail('AR_GRAPH_LIMIT');
    let total = 0;
    return async (absolute) => {
        const bytes = await io.boundedFile(
            root,
            relative(root, absolute),
            inputBudget().bytes
        );
        total += bytes.length;
        if (total > inputBudget().bytes) fail('AR_GRAPH_LIMIT');
        return bytes;
    };
}

export function validateActionGraphDefinition(definition, contract) {
    try {
        if (
            validateJsonSchema(
                definition,
                schema('action-request-definition-v2')
            ).length ||
            definition.schema_version !== '2.1.0'
        )
            fail('AR_GRAPH_DEFINITION');
        if (
            validateBackendContract(contract, schema('backend-contract')).length
        )
            fail('AR_GRAPH_BACKEND');
        if (
            !['planned', 'implemented', 'verified-live'].includes(
                contract.contract.status
            )
        )
            fail('AR_GRAPH_LIFECYCLE');
        return [];
    } catch (error) {
        if (/^AR_GRAPH_[A-Z]+$/.test(error.message)) return [error.message];
        throw error;
    }
}

function constraintsFor(field, requestBody) {
    const result = {};
    if (field.constraints !== undefined) {
        if (!plain(field.constraints)) fail('AR_GRAPH_CONSTRAINTSHAPE');
        for (const [key, value] of Object.entries(field.constraints)) {
            // Le motif du corps reste une indication pour le service.
            if (
                requestBody &&
                key === 'pattern' &&
                typeof value === 'string' &&
                field.type?.kind === 'primitive' &&
                ['string', 'uuid', 'date', 'datetime'].includes(field.type.name)
            ) {
                result.pattern = value;
                continue;
            }
            if (!NUMERIC_CONSTRAINTS.has(key) || !Number.isFinite(value))
                fail('AR_GRAPH_CONSTRAINTKIND');
            if (
                (key.includes('length') || key.includes('items')) &&
                (!Number.isInteger(value) || value < 0)
            )
                fail('AR_GRAPH_CONSTRAINTVALUE');
            // Lot 2, commit 9 : la longueur d'un `binary` (fichier envoyé)
            // est sa taille en octets.
            if (
                (key.includes('length') &&
                    !['string', 'uuid', 'binary'].includes(field.type?.name)) ||
                (['minimum', 'maximum'].includes(key) &&
                    !['integer', 'number'].includes(field.type?.name)) ||
                (key.includes('items') && field.type?.kind !== 'array')
            )
                fail('AR_GRAPH_CONSTRAINTTYPE');
            result[key] = value;
        }
    }
    for (const [minimum, maximum] of [
        ['min_length', 'max_length'],
        ['minimum', 'maximum'],
        ['min_items', 'max_items'],
    ])
        if (
            result[minimum] !== undefined &&
            result[maximum] !== undefined &&
            result[minimum] > result[maximum]
        )
            fail('AR_GRAPH_CONSTRAINTRANGE');
    return result;
}

export function projectActionGraphField(field, requestBody = false) {
    if (!plain(field)) fail('AR_GRAPH_FIELDOBJECT');
    if (!fieldName(field.name)) fail('AR_GRAPH_FIELDNAME');
    if (typeof field.required !== 'boolean') fail('AR_GRAPH_FIELDREQUIRED');
    if (typeof field.nullable !== 'boolean') fail('AR_GRAPH_FIELDNULLABLE');
    if (field.format !== undefined && field.format !== 'email')
        fail('AR_GRAPH_FORMATKIND');
    if (
        field.format &&
        !(field.type?.kind === 'primitive' && field.type.name === 'string')
    )
        fail('AR_GRAPH_FORMATTYPE');
    const constraints = constraintsFor(field, requestBody);
    if (field.allowed_values !== undefined) {
        if (!Array.isArray(field.allowed_values)) fail('AR_GRAPH_ENUMARRAY');
        if (!field.allowed_values.length) fail('AR_GRAPH_ENUMEMPTY');
        // Une liste porte les valeurs permises de ses éléments.
        const holder =
            field.type?.kind === 'array' ? field.type.items : field.type;
        if (holder?.kind !== 'primitive') fail('AR_GRAPH_ENUMPRIMITIVE');
        const type = holder.name;
        if (type === 'null') fail('AR_GRAPH_ENUMNULL');
        const expected =
            type === 'integer' ? 'number' : type === 'uuid' ? 'string' : type;
        for (const value of field.allowed_values) {
            if (!['string', 'number', 'boolean'].includes(typeof value))
                fail('AR_GRAPH_ENUMSCALAR');
            if (typeof value !== expected) fail('AR_GRAPH_ENUMTYPE');
            if (typeof value === 'number' && !Number.isFinite(value))
                fail('AR_GRAPH_ENUMFINITE');
            if (type === 'integer' && !Number.isInteger(value))
                fail('AR_GRAPH_ENUMINTEGER');
        }
    }
    return {
        name: field.name,
        type: structuredClone(field.type),
        required: field.required,
        nullable: field.nullable,
        ...(field.format ? { format: field.format } : {}),
        ...(Object.keys(constraints).length ? { constraints } : {}),
        ...(field.allowed_values
            ? { allowed_values: structuredClone(field.allowed_values) }
            : {}),
    };
}

// Extend the existing action compiler's response model, not its transport or
// schema validator. Only the reachable finite graph is copied into execution.
// `primitives` : ceux du résultat par défaut ; ceux d'une entrée pour le
// graphe du corps d'une commande (lot 2, commit 7).
export function projectActionResultGraph(
    models,
    rootIds,
    primitives = PRIMITIVES
) {
    if (!Array.isArray(models) || !Array.isArray(rootIds))
        fail('AR_GRAPH_LIMIT');
    const source = new Map();
    for (const model of models) {
        if (!plain(model) || !id(model.id)) fail('AR_GRAPH_INVALIDMODELID');
        if (source.has(model.id)) fail('AR_GRAPH_DUPLICATEMODEL');
        source.set(model.id, model);
    }
    const result = new Map();
    const pending = new Set();
    function visitType(type, depth) {
        checkDepth(depth, 'action graph');
        if (!plain(type)) fail('AR_GRAPH_TYPESHAPE');
        if (type.kind === 'primitive') {
            if (!exact(type, ['kind', 'name']) || !primitives.has(type.name))
                fail('AR_GRAPH_PRIMITIVETYPE');
        } else if (type.kind === 'array') {
            if (!exact(type, ['kind', 'items'])) fail('AR_GRAPH_ARRAYTYPE');
            visitType(type.items, depth + 1);
        } else if (type.kind === 'model') {
            if (!exact(type, ['kind', 'model_id']) || !id(type.model_id))
                fail('AR_GRAPH_MODELREFERENCE');
            visitModel(type.model_id, depth);
        } else fail('AR_GRAPH_TYPEKIND');
    }
    function visitModel(modelId, depth) {
        checkDepth(depth, 'action graph');
        if (pending.has(modelId)) fail('AR_GRAPH_CYCLE');
        if (result.has(modelId)) return;
        const model = source.get(modelId);
        if (!model) fail('AR_GRAPH_REFERENCE');
        pending.add(modelId);
        let projected;
        if (model.kind === 'object') {
            if (!Array.isArray(model.fields)) fail('AR_GRAPH_LIMIT');
            const names = new Set();
            const fields = model.fields.map((field) => {
                const projected = projectActionGraphField(
                    field,
                    primitives === REQUEST_PRIMITIVES
                );
                if (names.has(field.name)) fail('AR_GRAPH_DUPLICATEFIELD');
                names.add(field.name);
                visitType(field.type, depth + 1);
                return projected;
            });
            if (model.additional_properties)
                visitType(model.additional_properties, depth + 1);
            projected = {
                id: model.id,
                kind: model.kind,
                fields,
                ...(model.additional_properties
                    ? {
                          additional_properties: structuredClone(
                              model.additional_properties
                          ),
                      }
                    : {}),
            };
        } else if (model.kind === 'array') {
            visitType(model.items, depth + 1);
            projected = {
                id: model.id,
                kind: model.kind,
                items: structuredClone(model.items),
            };
        } else if (model.kind === 'scalar') {
            visitType(model.type, depth);
            projected = {
                id: model.id,
                kind: model.kind,
                type: structuredClone(model.type),
            };
        } else fail('AR_GRAPH_MODELKIND');
        pending.delete(modelId);
        result.set(modelId, projected);
    }
    for (const root of rootIds) visitModel(root, 0);
    return [...result.values()].sort((left, right) =>
        left.id.localeCompare(right.id)
    );
}

// Unlike a prototype lookup, this resolves only declarations of the graph.
// Pointer tokens follow RFC6901 exactly; no wildcard or JS expression syntax.
export function actionGraphTypeAtPointer(graph, rootId, pointer) {
    if (
        typeof pointer !== 'string' ||
        (pointer !== '' && !pointer.startsWith('/')) ||
        /~(?:[^01]|$)/.test(pointer)
    )
        fail('AR_GRAPH_POINTER', { model_id: rootId, pointer });
    const models = new Map(graph.map((model) => [model.id, model]));
    let current = {
        type: { kind: 'model', model_id: rootId },
        required: true,
        nullable: false,
    };
    let steps = 0;
    const expand = () => {
        const visited = new Set();
        while (current.type.kind === 'model') {
            if (visited.has(current.type.model_id)) fail('AR_GRAPH_CYCLE');
            visited.add(current.type.model_id);
            if (++steps > inputBudget().depth) fail('AR_GRAPH_RESOLUTIONLIMIT');
            const model = models.get(current.type.model_id);
            if (!model) fail('AR_GRAPH_REFERENCE');
            if (model.kind === 'object') return model;
            current = {
                ...current,
                type:
                    model.kind === 'array'
                        ? { kind: 'array', items: model.items }
                        : model.type,
            };
        }
        return null;
    };
    if (pointer === '') return current;
    for (const encoded of pointer.slice(1).split('/')) {
        const token = encoded.replaceAll('~1', '/').replaceAll('~0', '~');
        const model = expand();
        if (model) {
            const field = model.fields.find(
                (candidate) => candidate.name === token
            );
            if (!field) {
                if (!model.additional_properties)
                    fail('AR_GRAPH_POINTER', { model_id: rootId, pointer });
                current = {
                    type: model.additional_properties,
                    required: false,
                    nullable: false,
                };
            } else
                current = {
                    ...field,
                    required:
                        current.required && !current.nullable && field.required,
                };
        } else if (
            current.type.kind === 'array' &&
            /^(0|[1-9][0-9]*)$/.test(token)
        ) {
            current = {
                type: current.type.items,
                required: false,
                nullable: false,
            };
        } else fail('AR_GRAPH_POINTER', { model_id: rootId, pointer });
    }
    return structuredClone(current);
}

export function validateProjectedActionGraph(graph) {
    try {
        const projection = projectActionResultGraph(
            graph,
            graph.map((model) => model.id)
        );
        if (!isDeepStrictEqual(projection, graph)) fail('AR_GRAPH_PROJECTION');
        return [];
    } catch (error) {
        if (/^AR_GRAPH_[A-Z]+$/.test(error.message)) return [error.message];
        throw error;
    }
}

export function validateActionErrorPresentations(
    responses,
    graph,
    presentations
) {
    if (!Array.isArray(presentations)) fail('AR_GRAPH_PRESENTATIONARRAY');
    const statuses = new Set();
    const models = new Map(graph.map((model) => [model.id, model]));
    for (const presentation of presentations) {
        if (
            !exact(
                presentation,
                ['status', 'message_pointer'],
                ['fields_pointer', 'status_pointer', 'error_flag_pointer']
            ) ||
            !Number.isInteger(presentation.status) ||
            presentation.status < 400 ||
            presentation.status > 599 ||
            statuses.has(presentation.status)
        )
            fail('AR_GRAPH_PRESENTATIONSTATUS');
        statuses.add(presentation.status);
        const response = responses.find(
            (candidate) => candidate.status === presentation.status
        );
        const modelId = response?.body?.model_id ?? response?.body_model_id;
        if (!response || response.outcome === 'success' || !modelId)
            fail('AR_GRAPH_BINDING');
        for (const [key, pointer] of Object.entries(presentation)) {
            if (key === 'status') continue;
            const field = actionGraphTypeAtPointer(graph, modelId, pointer);
            if (key === 'fields_pointer') {
                const map =
                    field.type.kind === 'model'
                        ? models.get(field.type.model_id)
                        : null;
                if (
                    map?.kind !== 'object' ||
                    map.fields.length ||
                    map.additional_properties?.kind !== 'array' ||
                    map.additional_properties.items?.kind !== 'primitive' ||
                    map.additional_properties.items.name !== 'string'
                )
                    fail('AR_GRAPH_BINDING');
            } else {
                const allowed =
                    key === 'message_pointer'
                        ? ['string']
                        : key === 'status_pointer'
                          ? ['integer', 'number']
                          : ['boolean'];
                if (
                    field.type.kind !== 'primitive' ||
                    !allowed.includes(field.type.name)
                )
                    fail('AR_GRAPH_BINDING');
            }
        }
    }
}

function graphEnvelope(envelope, model) {
    if (envelope?.kind === 'none' && exact(envelope, ['kind'])) return;
    const object = envelope?.kind === 'object';
    if (
        !exact(
            envelope,
            object
                ? ['kind', 'data_field', 'error_field', 'message_field']
                : ['kind', 'error_field', 'message_field']
        ) ||
        !['object', 'status-object'].includes(envelope.kind)
    )
        fail('AR_GRAPH_ENVELOPE');
    const names = Object.entries(envelope)
        .filter(([key]) => key !== 'kind')
        .map(([, value]) => value);
    if (
        names.some((name) => !fieldName(name)) ||
        new Set(names).size !== names.length
    )
        fail('AR_GRAPH_ENVELOPEFIELDS');
    if (!object) {
        for (const [key, primitive] of [
            ['error_field', 'boolean'],
            ['message_field', 'string'],
        ]) {
            const field = model?.fields?.find(
                (candidate) => candidate.name === envelope[key]
            );
            if (
                !field?.required ||
                field.nullable ||
                field.type.kind !== 'primitive' ||
                field.type.name !== primitive
            )
                fail('AR_GRAPH_BINDING');
        }
    }
}

// Primitifs d'une ENTRÉE de commande (lot 2, commit 7) ; le résultat garde
// les siens. Un paramètre de chemin ou de requête porte une valeur simple.
export const REQUEST_PRIMITIVES = Object.freeze(
    new Set([...PRIMITIVES, 'date', 'datetime', 'json'])
);
export const PARAMETER_PRIMITIVES = Object.freeze(
    new Set(['string', 'uuid', 'integer', 'number', 'boolean'])
);
const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const typeModelIds = (type, ids = []) => {
    if (type?.kind === 'model') ids.push(type.model_id);
    if (type?.kind === 'array') typeModelIds(type.items, ids);
    return ids;
};

// Entrées d'une commande au modèle d'exécution (lot 2, commit 7, L-7-2 et
// L-7-3) : champs typés (la forme ancienne, texte requis non nul, en est un
// cas), règle `required` présente exactement quand le champ est requis,
// `format: email` sur un texte seul ; paramètres de chemin et de requête,
// chacun lié à un champ d'entrée, les segments du gabarit exactement
// couverts ; graphe du corps, projeté à l'identique.
function validateCommandInputs(action) {
    const fields = action.port.input.fields;
    const byName = new Map(fields.map((field) => [field.name, field]));
    if (byName.size !== fields.length) fail('AR_GRAPH_DUPLICATEINPUT');
    if (Object.hasOwn(action, 'request_graph') && !action.request_graph?.length)
        fail('AR_GRAPH_EMPTYREQUEST');
    const requestGraph = action.request_graph ?? [];
    const roots = [
        ...new Set(
            action.request_model.fields.flatMap((field) =>
                typeModelIds(field.type)
            )
        ),
    ];
    const projected = roots.length
        ? projectActionResultGraph(requestGraph, roots, REQUEST_PRIMITIVES)
        : [];
    if (!isDeepStrictEqual(projected, requestGraph))
        fail('AR_GRAPH_REQUESTPROJECTION');
    const requestModels = new Set(requestGraph.map((model) => model.id));
    const visit = (type, parameter) => {
        if (type?.kind === 'primitive') {
            if (
                !(parameter ? PARAMETER_PRIMITIVES : REQUEST_PRIMITIVES).has(
                    type.name
                )
            )
                fail('AR_GRAPH_INPUTPRIMITIVE');
        } else if (!parameter && type?.kind === 'array')
            visit(type.items, false);
        else if (!parameter && type?.kind === 'model') {
            if (!requestModels.has(type.model_id)) fail('AR_GRAPH_REFERENCE');
        } else fail('AR_GRAPH_INPUTTYPE');
    };
    if (
        Object.hasOwn(action.transport, 'parameters') &&
        !action.transport.parameters?.length
    )
        fail('AR_GRAPH_EMPTYPARAMETERS');
    const parameters = action.transport.parameters ?? [];
    const sources = new Set();
    const pathNames = [];
    for (const parameter of parameters) {
        const input = byName.get(parameter.source_field);
        if (
            !exact(
                parameter,
                ['name', 'in', 'source_field', 'required', 'type'],
                ['constraints']
            ) ||
            !['path', 'query'].includes(parameter.in) ||
            sources.has(parameter.source_field) ||
            (parameter.in === 'path' && parameter.required !== true) ||
            !input ||
            input.required !== parameter.required ||
            input.nullable !== false ||
            !isDeepStrictEqual(input.type, parameter.type) ||
            !isDeepStrictEqual(input.constraints, parameter.constraints)
        )
            fail('AR_GRAPH_PARAMETER');
        visit(parameter.type, true);
        sources.add(parameter.source_field);
        if (parameter.in === 'path') pathNames.push(parameter.name);
    }
    const placeholders = [
        ...new Set(
            [...action.transport.path.matchAll(PLACEHOLDER)].map(
                (match) => match[1]
            )
        ),
    ];
    if (
        new Set(pathNames).size !== pathNames.length ||
        !isDeepStrictEqual([...pathNames].sort(), placeholders.sort())
    )
        fail('AR_GRAPH_PARAMETER');
    // Un champ d'entrée va au corps OU à un paramètre, jamais aux deux.
    for (const field of action.request_model.fields) {
        if (sources.has(field.source_field)) fail('AR_GRAPH_PARAMETER');
        sources.add(field.source_field);
    }
    if (sources.size !== fields.length) fail('AR_GRAPH_SOURCECOVERAGE');
    // Lot 2, commit 9 (L-9-2) : un corps multipart est plat, et n'a ni graphe
    // ni champ nullable.
    const multipart = isMultipart(action);
    if (
        Object.hasOwn(action.request_model, 'optional') &&
        (action.request_model.optional !== true ||
            action.transport.request_media_type !== 'application/json' ||
            action.request_model.fields.some(
                (field) => field.required !== false
            ))
    )
        fail('AR_GRAPH_BODY');
    if (multipart && multipartFieldsError(action.request_model.fields))
        fail('AR_GRAPH_BODY');
    for (const field of fields) {
        const parameter = parameters.some(
            (entry) => entry.source_field === field.name
        );
        if (!(multipart && !parameter)) visit(field.type, parameter);
        projectActionGraphField(field, !parameter);
        const rules = field.validations;
        if (
            !Array.isArray(rules) ||
            new Set(rules.map((rule) => rule.kind)).size !== rules.length ||
            rules.some(
                (rule) => exact(rule, ['kind']) && rule.kind === 'required'
            ) !== field.required ||
            rules.some(
                (rule) =>
                    !(exact(rule, ['kind']) && rule.kind === 'required') &&
                    !(
                        exact(rule, ['kind', 'format']) &&
                        rule.kind === 'format' &&
                        rule.format === 'email' &&
                        field.type.kind === 'primitive' &&
                        field.type.name === 'string'
                    )
            )
        )
            fail('AR_GRAPH_INPUTVALIDATION');
    }
}

export function validateActionGraphBindings(action) {
    try {
        if (
            !id(action.id) ||
            !Array.isArray(action.model_graph) ||
            !Array.isArray(action.error_presentations)
        )
            fail('AR_GRAPH_ACTIONSHAPE');
        const access = action.access;
        const authentication = action.request_policy.authentication;
        if (
            !['public', 'authenticated'].includes(access.mode) ||
            access.permissions.length ||
            (access.mode === 'public' &&
                (access.security_scheme_ids.length ||
                    authentication.mode !== 'omit')) ||
            (access.mode === 'authenticated' &&
                (access.security_scheme_ids.length !== 1 ||
                    authentication.mode !== 'host' ||
                    authentication.schemes.length !== 1 ||
                    authentication.schemes[0].kind !== 'bearer' ||
                    authentication.schemes[0].id !==
                        access.security_scheme_ids[0]))
        )
            fail('AR_GRAPH_ACCESS');
        const failures = action.failures.http_responses;
        if (
            !Array.isArray(failures) ||
            action.failures.transport !== 'typed-bounded'
        )
            fail('AR_GRAPH_FAILURESHAPE');
        // Lot 2, commit 7 (L-7-4) : un succès sans corps n'a ni modèle de
        // réponse ni résultat ; la sortie vaut `none`.
        const noResult = action.port.output.kind === 'none';
        const graph = projectActionResultGraph(action.model_graph, [
            ...(noResult ? [] : [action.transport.response_model_id]),
            ...failures
                .map((entry) => entry.body_model_id)
                .filter((value) => value !== null),
        ]);
        if (!isDeepStrictEqual(graph, action.model_graph))
            fail('AR_GRAPH_RESPONSEPROJECTION');
        const models = new Map(graph.map((model) => [model.id, model]));
        if (noResult) {
            if (
                action.port.output.model_id !== null ||
                action.transport.response_media_type !== null ||
                action.transport.response_model_id !== null ||
                action.transport.envelope !== null ||
                action.response_wire_model !== null ||
                action.result_model !== null
            )
                fail('AR_GRAPH_RESULT');
        } else {
            const wire = models.get(action.transport.response_model_id);
            if (
                wire?.kind !== 'object' ||
                wire.additional_properties ||
                !isDeepStrictEqual(
                    wire.fields,
                    action.response_wire_model.fields
                )
            )
                fail('AR_GRAPH_BINDING');
            graphEnvelope(action.transport.envelope, wire);
        }
        const statuses = new Set();
        for (const response of failures) {
            if (
                !exact(response, [
                    'status',
                    'body_model_id',
                    'body_model_kind',
                    'envelope',
                ]) ||
                !Number.isInteger(response.status) ||
                response.status < 400 ||
                response.status > 599 ||
                statuses.has(response.status)
            )
                fail('AR_GRAPH_FAILURESTATUS');
            statuses.add(response.status);
            const model = models.get(response.body_model_id);
            if (response.body_model_id === null) {
                if (
                    response.body_model_kind !== null ||
                    response.envelope !== null
                )
                    fail('AR_GRAPH_EMPTYFAILURE');
            } else {
                if (!model || model.kind !== response.body_model_kind)
                    fail('AR_GRAPH_BINDING');
                graphEnvelope(response.envelope, model);
            }
        }
        validateActionErrorPresentations(
            failures,
            graph,
            action.error_presentations
        );
        if (!noResult) {
            const fields = action.result_model.fields;
            if (
                !id(action.result_model.id) ||
                models.has(action.result_model.id) ||
                fields.length < 1 ||
                new Set(fields.map((field) => field.name)).size !==
                    fields.length ||
                new Set(fields.map((field) => field.source_field)).size !==
                    fields.length
            )
                fail('AR_GRAPH_RESULTFIELDS');
        }
        validateCommandInputs(action);
        return [];
    } catch (error) {
        if (/^AR_GRAPH_[A-Z]+$/.test(error.message)) return [error.message];
        throw error;
    }
}
