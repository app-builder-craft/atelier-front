import { RESPONSE_DEPTH_LIMIT } from './response-limits-renderer.mjs';
import { PRIMITIVE_DECODER_SOURCES } from './action-request-primitive-decoders.mjs';
import { readBySession, sessionReading } from './session-producer-reading.mjs';
import { pascalCase, sourceText } from './shared.mjs';

const property = (name) => JSON.stringify(name);
const graphName = (id) => pascalCase(id.replaceAll('.', '-'));
const nameOf = (model) => graphName(model.id);
const PRIMITIVE_DECODERS = new Map(
    Object.entries({
        boolean: 'Boolean',
        string: 'String',
        uuid: 'Uuid',
        integer: 'Integer',
        number: 'Number',
        null: 'Null',
        // Lot 2, commit 7 : primitifs d'une ENTRÉE de commande.
        date: 'Date',
        datetime: 'Datetime',
        json: 'Json',
        // Lot 2, commit 9 : un fichier envoyé (multipart).
        binary: 'Binary',
        // Racine d'une réponse que la session juge elle-même.
        unknown: 'Unknown',
    })
);

function fail() {
    throw new Error('AR_GRAPH_RENDER_UNSUPPORTED');
}

function typeOf(type) {
    if (type.kind === 'model') return graphName(type.model_id);
    if (type.kind === 'array') return `readonly (${typeOf(type.items)})[]`;
    if (type.kind !== 'primitive') fail();
    if (['integer', 'number'].includes(type.name)) return 'number';
    if (['uuid', 'string', 'date', 'datetime'].includes(type.name))
        return 'string';
    if (['boolean', 'null'].includes(type.name)) return type.name;
    if (type.name === 'json') return 'JsonValue';
    if (type.name === 'binary') return 'Blob';
    if (type.name === 'unknown') return type.name;
    fail();
}

// Lot 2, commit 7 : une commande ÉTENDUE (paramètres, corps typé, graphe du
// corps, succès sans corps). Une commande de forme ancienne (textes requis
// non nuls) garde son rendu, à l'octet. Commit 9 : un envoi multipart l'est
// toujours, son champ fichier n'étant pas un texte.
export function isExtendedCommand(action) {
    return (
        Object.hasOwn(action.transport, 'parameters') ||
        Object.hasOwn(action, 'request_graph') ||
        action.port.output.kind === 'none' ||
        action.port.input.fields.some(
            (field) =>
                field.type.kind !== 'primitive' ||
                field.type.name !== 'string' ||
                !field.required ||
                field.nullable ||
                field.allowed_values !== undefined
        )
    );
}

// Type du résultat : le modèle de résultat, ou `null` pour un succès sans
// corps (204).
export const resultTypeName = (action) =>
    action.result_model
        ? nameOf(action.result_model)
        : `${pascalCase(action.id)}NoContent`;

// Entrée d'une commande étendue, vue comme un modèle objet : décodée par les
// mêmes décodeurs bornés que la réponse (toute exception y vaut
// `invalid-input`, la source la ramène). Son type est l'interface
// `<Base>Input`.
export function commandInputModel(action) {
    return {
        id: `${action.id}-input`,
        kind: 'object',
        fields: action.port.input.fields.map(({ validations, ...field }) => ({
            ...field,
            ...(validations.some((rule) => rule.kind === 'format')
                ? { format: 'email' }
                : {}),
        })),
    };
}

// Modèles que la réponse de succès atteint. Le corps d'un refus n'est pas
// décodé : son statut décide, et seuls les membres que la présentation désigne
// sont lus.
function answerModels({ model_graph, transport }) {
    const reached = new Set();
    const visit = (type) => {
        if (type?.kind === 'array') return visit(type.items);
        if (type?.kind !== 'model' || reached.has(type.model_id)) return;
        reached.add(type.model_id);
        const model = model_graph.find(({ id }) => id === type.model_id);
        for (const field of model.fields ?? []) visit(field.type);
        visit(model.additional_properties ?? model.items ?? model.type);
    };
    if (transport.response_model_id)
        visit({ kind: 'model', model_id: transport.response_model_id });
    return model_graph.filter(({ id }) => reached.has(id));
}

// Modèles décodés par le rendu : ceux de la réponse ; pour une commande
// étendue, ceux du corps et l'entrée en plus.
const decodedModels = (action) =>
    isExtendedCommand(action)
        ? [
              ...answerModels(action),
              ...(action.request_graph ?? []),
              commandInputModel(action),
          ]
        : answerModels(action);

const usesJsonType = (type) =>
    (type?.kind === 'primitive' && type.name === 'json') ||
    (type?.kind === 'array' && usesJsonType(type.items));
const usesJson = (models) =>
    models.some((model) =>
        [
            ...(model.fields ?? []).map((field) => field.type),
            model.additional_properties,
            model.items,
            model.type,
        ].some(usesJsonType)
    );
// Types importés par un fichier rendu : les modèles cités, plus `JsonValue`
// quand une valeur JSON y est typée (jamais pour une commande de forme
// ancienne, dont le graphe n'a pas de `json`).
const withJson = (names, types) => {
    if (types.some(usesJsonType)) names.add('JsonValue');
    return names;
};

function fieldType(field) {
    const base = typeOf(field.type);
    return field.nullable && base !== 'null' ? `${base} | null` : base;
}

function objectType(model, name = nameOf(model)) {
    const fields = model.fields.map(
        (field) =>
            `    readonly ${property(field.name)}${field.required ? '' : '?'}: ${fieldType(field)};`
    );
    if (model.additional_properties) {
        const union = [
            ...new Set([
                typeOf(model.additional_properties),
                ...model.fields.map(fieldType),
                ...(model.fields.some((field) => !field.required)
                    ? ['undefined']
                    : []),
            ]),
        ].join(' | ');
        fields.push(`    readonly [key: string]: ${union};`);
    }
    return `export interface ${name} {\n${fields.join('\n')}\n}`;
}

function referencedModels(type, result = new Set()) {
    if (type?.kind === 'model') result.add(graphName(type.model_id));
    if (type?.kind === 'array') referencedModels(type.items, result);
    return result;
}

function modelReferences(model) {
    const names = new Set();
    for (const field of model.fields ?? []) referencedModels(field.type, names);
    referencedModels(
        model.additional_properties ?? model.items ?? model.type,
        names
    );
    return names;
}

function typeImports(names) {
    return names.size
        ? `import type { ${[...names].sort().join(', ')} } from './models';\n`
        : '';
}

export function actionGraphRequestTypeName(action) {
    // Lot 2, commit 9 : un corps multipart est un `FormData`, sans type JSON.
    if (
        !action.request_model.id ||
        action.transport.request_media_type === 'multipart/form-data'
    )
        return null;
    const name = nameOf(action.request_model);
    return action.model_graph.some(
        (model) => model.id === action.request_model.id
    )
        ? name
        : `${name}RequestBody`;
}

const JSON_VALUE = `export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };`;
const DIAGNOSTIC_TYPE = `export interface ActionRequestDiagnostic {
    readonly kind: 'request' | 'fields' | 'unauthenticated' | 'forbidden' | 'transport' | 'invalid-response' | 'invalid-input';
    readonly status: number;
    readonly message: string;
    readonly fields: Readonly<Record<string, readonly string[]>>;
}`;

// Modèles d'une commande étendue (lot 2, commit 7) : types de la réponse et
// du corps (un fichier par modèle, une seule fois par identifiant), corps de
// requête, entrée typée, et résultat (ou `null` pour un succès sans corps).
function renderCommandModels(action) {
    const base = pascalCase(action.id);
    const inputName = `${base}Input`;
    const resultName = resultTypeName(action);
    const requestName = actionGraphRequestTypeName(action);
    const graphs = [
        ...action.model_graph.map((model) => ['response', model]),
        ...(action.request_graph ?? [])
            .filter(
                (model) =>
                    !action.model_graph.some((entry) => entry.id === model.id)
            )
            .map((model) => ['request', model]),
    ];
    const ownRequest =
        requestName !== null &&
        !action.model_graph.some(
            (model) => model.id === action.request_model.id
        );
    const names = [
        ...graphs.map(([, model]) => nameOf(model)),
        inputName,
        resultName,
        'ActionRequestDiagnostic',
        'ActionRequestFailure',
        ...(ownRequest ? [requestName] : []),
    ];
    if (
        new Set(names).size !== names.length ||
        names.some((name) => !/^[A-Z][A-Za-z0-9]*$/.test(name))
    )
        fail();
    const files = {};
    const exports = [];
    const graphIds = new Map();
    for (const [kind, model] of graphs) {
        const type =
            model.kind === 'array'
                ? { kind: 'array', items: model.items }
                : model.type;
        const content =
            model.kind === 'object'
                ? objectType(model)
                : `export type ${nameOf(model)} = ${typeOf(type)};`;
        const references = modelReferences(model);
        if (usesJson([model])) references.add('JsonValue');
        files[`src/${kind}.${model.id}.types.ts`] =
            typeImports(references) + content + '\n';
        exports.push(
            `export type { ${nameOf(model)} } from './${kind}.${model.id}.types';`
        );
        graphIds.set(nameOf(model), `${kind}.${model.id}`);
    }
    const local = [
        ...(ownRequest ? [objectType(action.request_model, requestName)] : []),
        // Sans entrée : la forme de 2.1.0 (jamais une interface vide).
        action.port.input.kind === 'none'
            ? `export type ${inputName} = Readonly<Record<string, never>>;`
            : objectType({ fields: action.port.input.fields }, inputName),
        action.result_model
            ? objectType(action.result_model)
            : `export type ${resultName} = null;`,
    ];
    const localNames = new Set();
    for (const field of [
        ...action.port.input.fields,
        ...action.request_model.fields,
        ...(action.result_model?.fields ?? []),
    ])
        referencedModels(field.type, localNames);
    const json = usesJson([
        ...graphs.map(([, model]) => model),
        commandInputModel(action),
    ]);
    files['src/models.ts'] =
        [...localNames]
            .sort()
            .map(
                (name) =>
                    `import type { ${name} } from './${graphIds.get(name)}.types';\n`
            )
            .join('') +
        [
            ...exports,
            ...(json ? [JSON_VALUE] : []),
            ...local,
            DIAGNOSTIC_TYPE,
        ].join('\n\n') +
        '\n';
    return files;
}

export function renderActionGraphModels(published) {
    const action = sessionReading(published);
    if (isExtendedCommand(action)) return renderCommandModels(action);
    const names = action.model_graph.map(nameOf);
    const inputName = `${pascalCase(action.id)}Input`;
    const resultName = nameOf(action.result_model);
    names.push(
        inputName,
        resultName,
        'ActionRequestDiagnostic',
        'ActionRequestFailure'
    );
    const requestName = actionGraphRequestTypeName(action);
    if (
        requestName &&
        !action.model_graph.some(
            (model) => model.id === action.request_model.id
        )
    )
        names.push(requestName);
    if (
        new Set(names).size !== names.length ||
        names.some((name) => !/^[A-Z][A-Za-z0-9]*$/.test(name))
    )
        fail();
    const files = {};
    const localNames = new Set();
    const models = action.model_graph.map((model) => {
        const type =
            model.kind === 'array'
                ? { kind: 'array', items: model.items }
                : model.type;
        const content =
            model.kind === 'object'
                ? objectType(model)
                : `export type ${nameOf(model)} = ${typeOf(type)};`;
        files[`src/response.${model.id}.types.ts`] =
            typeImports(modelReferences(model)) + content + '\n';
        return `export type { ${nameOf(model)} } from './response.${model.id}.types';`;
    });
    if (
        requestName &&
        !action.model_graph.some(
            (model) => model.id === action.request_model.id
        )
    )
        models.push(objectType(action.request_model, requestName));
    for (const field of [
        ...action.port.input.fields,
        ...action.result_model.fields,
    ])
        referencedModels(field.type, localNames);
    models.push(
        action.port.input.kind === 'none'
            ? `export type ${inputName} = Readonly<Record<string, never>>;`
            : objectType({ fields: action.port.input.fields }, inputName)
    );
    models.push(objectType(action.result_model));
    models.push(`export interface ActionRequestDiagnostic {
    readonly kind: 'request' | 'fields' | 'unauthenticated' | 'forbidden' | 'transport' | 'invalid-response' | 'invalid-input';
    readonly status: number;
    readonly message: string;
    readonly fields: Readonly<Record<string, readonly string[]>>;
}`);
    const graphIds = new Map(
        action.model_graph.map((model) => [nameOf(model), model.id])
    );
    files['src/models.ts'] =
        [...localNames]
            .sort()
            .map(
                (name) =>
                    `import type { ${name} } from './response.${graphIds.get(name)}.types';\n`
            )
            .join('') +
        models.join('\n\n') +
        '\n';
    return files;
}

function decodeType(type, value = 'value', budget = 'budget') {
    if (type.kind === 'model')
        return `decodeModel${graphName(type.model_id)}(${value}, ${budget})`;
    if (type.kind === 'array')
        return `decodeArray(${value}, ${budget}, (item, next) => ${decodeType(type.items, 'item', 'next')})`;
    const primitive = PRIMITIVE_DECODERS.get(type.name);
    if (!primitive) fail();
    return `decode${primitive}(${value}, ${budget})`;
}

function constraints(field) {
    const checks = [];
    for (const [key, bound] of Object.entries(field.constraints ?? {})) {
        if (key === 'pattern') {
            checks.push(
                '    // Le service vérifie le motif déclaré dans le contrat.'
            );
            continue;
        }
        // Lot 2, commit 9 : la longueur d'un fichier est sa taille.
        const operand = [
            'min_length',
            'max_length',
            'min_items',
            'max_items',
        ].includes(key)
            ? field.type.name === 'binary'
                ? 'decoded.size'
                : 'decoded.length'
            : 'decoded';
        const operator = ['min_length', 'min_items', 'minimum'].includes(key)
            ? '<'
            : '>';
        checks.push(
            `    if (${operand} ${operator} ${JSON.stringify(bound)}) invalid();`
        );
    }
    if (field.format === 'email')
        checks.push(
            `    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(decoded)) invalid();`
        );
    if (field.allowed_values) {
        const values = sourceText(field.allowed_values);
        checks.push(
            field.type.kind === 'array'
                ? `    if (decoded.some((item) => !${values}.some((allowed) => Object.is(allowed, item)))) invalid();`
                : `    if (!${values}.some((allowed) => Object.is(allowed, decoded))) invalid();`
        );
    }
    return checks.join('\n');
}

function runtimeCalls(source) {
    return source
        .replace(
            /\b(newBudget|invalid|take|container|freezeRecord|asRecord|ownKeys|readOwn|required|optional|decodeBoolean|decodeString|decodeUuid|decodeInteger|decodeNumber|decodeNull|decodeArray|decodeDate|decodeDatetime|decodeJson|decodeBinary|decodeUnknown|diagnostic|at|text)\(/g,
            'response.$1('
        )
        .replace(/\bBudget\b/g, 'response.Budget')
        .replace(
            /new ActionRequestFailure\(/g,
            'new response.ActionRequestFailure('
        );
}

function modelDecoder(model) {
    const name = nameOf(model);
    const files = {};
    const dependencies = modelReferences(model);
    // Filenames retain the canonical id; imported symbols use its checked TS name.
    const header =
        typeImports(
            withJson(new Set([name, ...dependencies]), [
                model.items,
                model.type,
            ])
        ) + "import * as response from './response-runtime';\n";
    if (model.kind !== 'object') {
        const type =
            model.kind === 'array'
                ? { kind: 'array', items: model.items }
                : model.type;
        files[`src/response.${model.id}.decoder.ts`] =
            header +
            runtimeCalls(
                `export function decodeModel${name}(value: unknown, budget: Budget): ${name} {\n    return ${decodeType(type)};\n}`
            );
        return { files, dependencies };
    }
    for (const [index, field] of model.fields.entries()) {
        const source = `export function decode${name}Field${index}(value: unknown, budget: Budget): ${fieldType(field)} {
${field.nullable && field.type.name !== 'null' ? '    if (value === null) { take(budget); return null; }\n' : ''}    const decoded = ${decodeType(field.type)};
${constraints(field)}
    return decoded;
}`;
        files[`src/response.${model.id}.field${index}.ts`] =
            typeImports(withJson(referencedModels(field.type), [field.type])) +
            "import * as response from './response-runtime';\n" +
            runtimeCalls(source);
    }
    const reads = model.fields.map(
        (field, index) =>
            `        const field${index} = ${field.required ? 'required' : 'optional'}(record, ${property(field.name)}, budget, decode${name}Field${index});`
    );
    const assignments = model.fields.map((field, index) =>
        field.required
            ? `            [${property(field.name)}]: field${index},`
            : `            ...(field${index} === undefined ? {} : { [${property(field.name)}]: field${index} }),`
    );
    const known = JSON.stringify(model.fields.map((field) => field.name));
    const extra = model.additional_properties
        ? `        const extras: Record<string, ${typeOf(model.additional_properties)}> = Object.create(null);
        const extraKeys = keys.filter((key) => !known.has(key));
        for (const key of extraKeys) Object.defineProperty(extras, key, { value: ${decodeType(model.additional_properties, 'readOwn(record, key)')}, enumerable: true });`
        : `        if (!budget.answer && keys.some((key) => !known.has(key))) invalid();`;
    const closed = model.open
        ? ''
        : `        const keys = ownKeys(record);
        const known = new Set<string>(${known});
${extra}
`;
    const fieldImports = model.fields
        .map(
            (field, index) =>
                `import { decode${name}Field${index} } from './response.${model.id}.field${index}';`
        )
        .join('\n');
    files[`src/response.${model.id}.decoder.ts`] =
        typeImports(
            withJson(
                new Set([
                    name,
                    ...referencedModels(model.additional_properties),
                ]),
                [model.additional_properties]
            )
        ) +
        "import * as response from './response-runtime';\n" +
        fieldImports +
        '\n' +
        runtimeCalls(`
export function decodeModel${name}(value: unknown, budget: Budget): ${name} {
    return container(budget, () => {
        const record = asRecord(value);
${closed}${reads.join('\n')}
        return freezeRecord({
${model.additional_properties ? '            ...extras,\n' : ''}${assignments.join('\n')}
        });
    });
}`);
    return { files, dependencies };
}

function envelopeDecoder(name, modelId, envelope, open = false) {
    if (!['none', 'object', 'status-object'].includes(envelope.kind)) fail();
    if (envelope.kind === 'none')
        return `function ${name}(payload: unknown, budget: Budget): ${graphName(modelId)} { return decodeModel${graphName(modelId)}(payload, budget); }`;
    const message = `decodeString(readOwn(outer, ${property(envelope.message_field)}), budget)`;
    const fields = [
        envelope.error_field,
        envelope.message_field,
        ...(envelope.kind === 'object' ? [envelope.data_field] : []),
    ];
    return `function ${name}(payload: unknown, budget: Budget): ${graphName(modelId)} {
    const outer = asRecord(payload);
    const allowed = new Set<string>(${JSON.stringify(fields)});
    if (!budget.answer && ownKeys(outer).some((key) => !allowed.has(key)) && ${envelope.kind === 'object' && !open}) invalid();
    const rejected = decodeBoolean(readOwn(outer, ${property(envelope.error_field)}), budget);
${open ? '' : `    const message = ${message};\n`}    if (rejected) throw new ActionRequestFailure(diagnostic('request', 200, ${open ? message : 'message'}));
    return decodeModel${graphName(modelId)}(${envelope.kind === 'object' ? `readOwn(outer, ${property(envelope.data_field)})` : 'payload'}, budget);
}`;
}

function primitiveDecoders(action) {
    const used = new Set();
    const visit = (type) => {
        if (type.kind === 'primitive') used.add(type.name);
        if (type.kind === 'array') {
            used.add('array');
            visit(type.items);
        }
    };
    for (const model of decodedModels(action)) {
        if (model.kind === 'object') {
            for (const field of model.fields) visit(field.type);
            if (model.additional_properties) visit(model.additional_properties);
        } else
            visit(
                model.kind === 'array'
                    ? { kind: 'array', items: model.items }
                    : model.type
            );
    }
    if ((action.transport.envelope?.kind ?? 'none') !== 'none') {
        used.add('boolean');
        used.add('string');
    }
    if (used.has('uuid')) used.add('string');
    if (used.has('integer')) used.add('number');
    if (used.has('date') || used.has('datetime')) {
        used.add('string');
        used.add('calendar');
    }
    if (used.has('date')) used.add('calendar-date');
    if (used.has('datetime')) used.add('calendar-datetime');
    return [...used]
        .map((name) =>
            Object.hasOwn(PRIMITIVE_DECODER_SOURCES, name)
                ? PRIMITIVE_DECODER_SOURCES[name]
                : fail()
        )
        .join('\n');
}

export function renderActionGraphDecoder(published) {
    const action = sessionReading(published);
    const resultName = resultTypeName(action);
    const noResult = action.port.output.kind === 'none';
    // Dans une réponse, un champ que le contrat ne déclare pas est ignoré. Une
    // entrée reste fermée. Un modèle publié avant cette règle garde la sienne.
    const answer = action.response_wire_model?.unknown_fields !== 'reject';
    // Une fois par identifiant (un modèle partagé par le corps et la réponse
    // a la même projection).
    const models = [
        ...new Map(
            decodedModels(action).map((model) => [model.id, model])
        ).values(),
    ];
    const hasFields = action.error_presentations.some(
        (entry) => entry.fields_pointer !== undefined
    );
    const fields = models.flatMap((model) => model.fields ?? []);
    const decodeErrors = action.error_presentations.map((presentation) => {
        const fields =
            presentation.fields_pointer === undefined
                ? ''
                : `
                const rawMap = at(payload, ${property(presentation.fields_pointer)});
                const fieldMap = rawMap === undefined || rawMap === null ? Object.freeze(Object.create(null)) : asRecord(rawMap);
                for (const binding of INPUT_BINDINGS) {
                    const raw = readOwn(fieldMap, binding.wire);
                    if (raw === undefined) continue;
                    if (!Array.isArray(raw)) invalid();
                    Object.defineProperty(fields, binding.input, { value: Object.freeze(raw.map((entry: unknown) => { if (typeof entry !== 'string') invalid(); return text(entry); })), enumerable: true });
                }`;
        return `        case ${presentation.status}: {
            try {
${presentation.status_pointer === undefined ? '' : `                if (at(payload, ${property(presentation.status_pointer)}) !== status) invalid();\n`}${presentation.error_flag_pointer === undefined ? '' : `                if (at(payload, ${property(presentation.error_flag_pointer)}) !== true) invalid();\n`}                const message = at(payload, ${property(presentation.message_pointer)});
                if (message !== undefined && message !== null && typeof message !== 'string') invalid();
                const fields: Record<string, readonly string[]> = Object.create(null);${fields}
                return diagnostic(Object.keys(fields).length ? 'fields' : ${presentation.status === 401 ? "'unauthenticated'" : presentation.status === 403 ? "'forbidden'" : "'request'"}, status, typeof message === 'string' ? message : undefined, fields);
            } catch { return diagnostic('invalid-response', status); }
        }`;
    });
    const output = (action.result_model?.fields ?? []).map((field) =>
        field.required
            ? `        [${property(field.name)}]: wire[${property(field.source_field)}],`
            : `        ...(wire[${property(field.source_field)}] === undefined ? {} : { [${property(field.name)}]: wire[${property(field.source_field)}] }),`
    );
    const runtime = `import type { ActionRequestDiagnostic${usesJson(models) ? ', JsonValue' : ''} } from './models';

export interface Budget { depth: number; readonly answer: boolean; }
export const newBudget = (answer = false): Budget => ({ depth: 0, answer });
function invalid(): never { throw new ActionRequestFailure(diagnostic('invalid-response', 0)); }
function take(budget: Budget): void { if (budget.depth > ${RESPONSE_DEPTH_LIMIT}) invalid(); }
function container<T>(budget: Budget, decode: () => T): T {
    take(budget);
    if (++budget.depth > ${RESPONSE_DEPTH_LIMIT}) invalid();
    try { return decode(); } finally { --budget.depth; }
}
function freezeRecord<T extends object>(value: T): Readonly<T> { Object.setPrototypeOf(value, null); return Object.freeze(value); }
function asRecord(value: unknown): Readonly<Record<string, unknown>> {
    if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid();
    return value as Readonly<Record<string, unknown>>;
}
function ownKeys(record: Readonly<Record<string, unknown>>): string[] {
    const keys = Reflect.ownKeys(record);
    if (keys.some((key) => typeof key !== 'string' || !Object.getOwnPropertyDescriptor(record, key)?.enumerable)) invalid();
    return Object.keys(record);
}
function readOwn(record: object, key: string): unknown {
    const entry = Object.getOwnPropertyDescriptor(record, key);
    if (!entry) return undefined;
    if (!Object.hasOwn(entry, 'value') || !entry.enumerable) invalid();
    return entry.value;
}
${
    fields.some((field) => field.required)
        ? `function required<T>(record: Readonly<Record<string, unknown>>, key: string, budget: Budget, decode: (value: unknown, budget: Budget) => T): T {
    const value = readOwn(record, key); if (value === undefined) invalid(); return decode(value, budget);
}`
        : ''
}
${
    fields.some((field) => !field.required)
        ? `function optional<T>(record: Readonly<Record<string, unknown>>, key: string, budget: Budget, decode: (value: unknown, budget: Budget) => T): T | undefined {
    const value = readOwn(record, key); return value === undefined ? undefined : decode(value, budget);
}`
        : ''
}
${primitiveDecoders(action)}
${
    action.error_presentations.length
        ? `function at(value: unknown, pointer: string): unknown {
    let current = value;
    if (!pointer) return current;
    for (const encoded of pointer.slice(1).split('/')) {
        const key = encoded.replaceAll('~1', '/').replaceAll('~0', '~');
        if (Array.isArray(current)) {
            if (!/^(0|[1-9][0-9]*)$/.test(key) || !Object.hasOwn(current, key)) return undefined;
            current = current[Number(key)];
        } else { if (!current || typeof current !== 'object') return undefined; current = readOwn(asRecord(current), key); }
    }
    return current;
}`
        : ''
}
function text(value: string): string { return value.replace(/[\\u0000-\\u001f\\u007f]/g, ' ').trim(); }
export function diagnostic(kind: ActionRequestDiagnostic['kind'], status: number, message?: string, fields: Readonly<Record<string, readonly string[]>> = Object.freeze(Object.create(null))): ActionRequestDiagnostic {
    const normalized: Record<string, readonly string[]> = Object.create(null);
    const record = asRecord(fields);
    const keys = ownKeys(record);
    for (const key of keys) {
        const value = readOwn(record, key);
        if (!Array.isArray(value)) invalid();
        const messages: string[] = [];
        for (let index = 0; index < value.length; index++) {
            const entry = readOwn(value, String(index));
            if (typeof entry !== 'string') invalid(); messages.push(text(entry));
        }
        Object.defineProperty(normalized, key, { value: Object.freeze(messages), enumerable: true });
    }
    const category = ['request', 'fields', 'unauthenticated', 'forbidden', 'transport', 'invalid-response', 'invalid-input'].includes(kind) ? kind : 'invalid-response';
    const code = Number.isInteger(status) && status >= 0 && status <= 599 ? status : 0;
    return freezeRecord({ kind: category, status: code, message: message ? text(message) : 'La requête ne peut pas être traitée.', fields: Object.freeze(normalized) });
}
export class ActionRequestFailure extends Error {
    readonly code = 'ACTION_REQUEST_FAILURE';
    readonly #diagnostic: ActionRequestDiagnostic;
    constructor(value: ActionRequestDiagnostic) { super('La requête ne peut pas être traitée.'); this.name = 'ActionRequestFailure'; this.#diagnostic = value; }
    get diagnostic(): ActionRequestDiagnostic { return this.#diagnostic; }
}
`;
    const source = `export { ActionRequestFailure, diagnostic } from './response-runtime';
${hasFields ? `const INPUT_BINDINGS: readonly { readonly wire: string; readonly input: string }[] = ${JSON.stringify(action.request_model.fields.map((field) => ({ wire: field.name, input: field.source_field })))};` : ''}

${noResult ? '' : envelopeDecoder('decodeSuccessBody', action.transport.response_model_id, action.transport.envelope, readBySession(action))}

${
    noResult
        ? `// Succès sans corps (lot 2, commit 7) : une réponse qui en porte un est invalide.
export function decode${pascalCase(action.id)}Response(payload: unknown): ${resultName} {
    if (payload !== null && payload !== undefined) throw new ActionRequestFailure(diagnostic('invalid-response', 0));
    return null;
}`
        : `export function decode${pascalCase(action.id)}Response(payload: unknown): ${resultName} {
    try {
    const wire = decodeSuccessBody(payload, newBudget(${answer}));
    return freezeRecord({
${output.join('\n')}
    });
    } catch (error) {
        if (error instanceof response.ActionRequestFailure) throw error;
        throw new ActionRequestFailure(diagnostic('invalid-response', 0));
    }
}`
}
export function decode${pascalCase(action.id)}Failure(status: number, payload: unknown): ActionRequestDiagnostic {
    if (!Number.isInteger(status) || status < 0 || status > 599) return diagnostic('invalid-response', 0);
${action.error_presentations.length ? '' : '    void payload;\n'}    switch (status) {
${decodeErrors.join('\n')}
        default: return diagnostic(status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : status === 0 ? 'transport' : 'request', status);
    }
}
`;
    const localTypes = new Set([
        resultName,
        'ActionRequestDiagnostic',
        ...(noResult ? [] : [graphName(action.transport.response_model_id)]),
    ]);
    const files = {
        'src/response-runtime.ts': runtime.replace(
            /^function /gm,
            'export function '
        ),
        [`src/${action.id}.decoder.ts`]:
            typeImports(localTypes) +
            "import * as response from './response-runtime';\n" +
            runtimeCalls(source),
    };
    for (const model of models) Object.assign(files, modelDecoder(model).files);
    for (const [path, content] of Object.entries(files)) {
        const imports = models
            .filter(
                (model) =>
                    path !== `src/response.${model.id}.decoder.ts` &&
                    content.includes(`decodeModel${nameOf(model)}(`)
            )
            .map(
                (model) =>
                    `import { decodeModel${nameOf(model)} } from './response.${model.id}.decoder';`
            );
        if (imports.length) files[path] = imports.join('\n') + '\n' + content;
    }
    return files;
}
