// Lot 2, étape C, commit 8 (conception v1 § 4.4 points 3 et 4 ; v3 V3.9
// ligne 8) : lecture list-query v2 ÉTENDUE en place, au profil EXTÉRIEUR.
// Une clé nouvelle n'apparaît dans le modèle que si elle sert : une lecture
// de forme ancienne est compilée et rendue à l'octet.
//
// - Paramètres de chemin typés (O-C5-1 levé) : `string`, `uuid`, `integer`,
//   `number`, `boolean`, chacun lié une fois, combinables avec des
//   paramètres de requête ; aucun `pattern` dans un segment de chemin.
// - Résultat `object` (fiche) : le corps de succès est un modèle objet, ou
//   l'objet au pointeur JSON déclaré (fiche rangée sous une enveloppe).
// - Pagination DÉSIGNÉE : les lignes et les quatre champs de méta sont
//   désignés par des pointeurs JSON relatifs au résultat (après l'enveloppe).
// - Liste DÉSIGNÉE : les lignes seules, au pointeur JSON déclaré (lignes sous
//   un objet, sans pagination lue).
// - Champs lus de tous les primitifs, sauf `binary` (commit 9).
// Refus NOMMÉS `LIST_QUERY_EXTERNAL_*`, exposés par la publication.
import { PARAMETER_PRIMITIVES } from './action-request-result-graph.mjs';
import { resolvePageCollection } from './list-query-collection.mjs';

export const EXTERNAL_READ_PRIMITIVES = Object.freeze(
    new Set([
        'string',
        'uuid',
        'integer',
        'number',
        'boolean',
        'date',
        'datetime',
        'json',
        'null',
    ])
);
export const PAGE_POINTER_FIELDS = Object.freeze([
    'currentPage',
    'lastPage',
    'pageSize',
    'totalItems',
]);
// Pointeur JSON (RFC 6901) non vide : au moins un segment.
export const POINTER = /^(?:\/(?:[^~/]|~[01])*)+$/;

export const isObjectResult = (result) => result?.kind === 'object';
export const isPointerRecord = (result) =>
    isObjectResult(result) && Object.hasOwn(result, 'record_pointer');
export const isPointerPage = (result) =>
    result?.kind === 'page' && Object.hasOwn(result ?? {}, 'items_pointer');
export const isPointerList = (result) =>
    result?.kind === 'list' && Object.hasOwn(result ?? {}, 'items_pointer');

export function pointerTokens(pointer) {
    return pointer
        .slice(1)
        .split('/')
        .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
}

export const jsonPointer = (tokens) =>
    tokens
        .map((token) => '/' + token.replaceAll('~', '~0').replaceAll('/', '~1'))
        .join('');

// Modèle objet atteint par les segments d'un pointeur, chaque segment
// intermédiaire étant un champ objet requis et non nul.
function parentOf(resolveModel, model, tokens) {
    let current = model;
    for (const token of tokens) {
        const field = current?.fields?.find((entry) => entry.name === token);
        if (
            !field ||
            field.required !== true ||
            field.nullable !== false ||
            field.type?.kind !== 'model'
        )
            return { error: `crosses ${token}, not a required object field` };
        current = resolveModel(field.type.model_id);
        if (current?.kind !== 'object')
            return { error: `crosses ${token}, not an object model` };
    }
    return { model: current };
}

// Fiche atteinte par les segments d'un pointeur, pour la lecture désignée et
// pour une liaison de la conception.
export function resolvePointerRecord(resolveModel, responseModel, tokens) {
    const { model, error } = parentOf(resolveModel, responseModel, tokens);
    return error ? { error } : { item: model, bindingModelId: model.id };
}

// Résultat `object` : le modèle du corps de succès, ou celui du pointeur, est
// l'élément lu.
export function resolveObjectResult(resolveModel, responseModel, result) {
    if (responseModel?.kind !== 'object')
        return {
            error: 'LIST_QUERY_EXTERNAL_OBJECT_RESULT: an object result requires an object response model',
        };
    if (!isPointerRecord(result))
        return { item: responseModel, bindingModelId: responseModel.id };
    const pointer = result.record_pointer;
    const record =
        typeof pointer === 'string' && POINTER.test(pointer)
            ? resolvePointerRecord(
                  resolveModel,
                  responseModel,
                  pointerTokens(pointer)
              )
            : { error: 'is not a JSON pointer' };
    return record.error
        ? {
              error: `LIST_QUERY_EXTERNAL_RECORD_POINTER: record pointer ${pointer}: ${record.error}`,
          }
        : record;
}

// Lignes atteintes par les segments d'un pointeur : la règle de la lecture
// désignée, et celle d'une liaison de la conception (F11).
export function resolvePointerRows(resolveModel, pageModel, tokens) {
    const parent = parentOf(resolveModel, pageModel, tokens.slice(0, -1));
    return parent.error
        ? parent
        : resolvePageCollection(resolveModel, parent.model, tokens.at(-1));
}

// Liste désignée : les lignes au pointeur, rien de la réponse qui les porte.
export function resolvePointerList(resolveModel, responseModel, result) {
    const pointer = result.items_pointer;
    const rows =
        typeof pointer === 'string' && POINTER.test(pointer)
            ? resolvePointerRows(
                  resolveModel,
                  responseModel,
                  pointerTokens(pointer)
              )
            : { error: 'is not a JSON pointer' };
    return rows.error
        ? {
              error: `LIST_QUERY_EXTERNAL_LIST_POINTER: items pointer ${pointer}: ${rows.error}`,
          }
        : rows;
}

// Page désignée : pointeur des lignes (tableau de modèles objets, forme
// nommée ou en ligne, par le résolveur unique) et des quatre méta (entiers
// requis non nuls), cinq pointeurs distincts.
export function resolvePointerPage(resolveModel, pageModel, result) {
    const fail = (reason) => ({
        error: `LIST_QUERY_EXTERNAL_PAGE_POINTER: ${reason}`,
    });
    if (pageModel?.kind !== 'object')
        return fail('a designated page requires an object response model');
    const pointers = [
        result.items_pointer,
        ...PAGE_POINTER_FIELDS.map((name) => result.page_pointers?.[name]),
    ];
    if (pointers.some((pointer) => typeof pointer !== 'string'))
        return fail('items and four page pointers are required');
    const invalid = pointers.find((pointer) => !POINTER.test(pointer));
    if (invalid !== undefined) return fail(`${invalid} is not a JSON pointer`);
    if (new Set(pointers).size !== pointers.length)
        return fail('pointers must be distinct');
    const collection = resolvePointerRows(
        resolveModel,
        pageModel,
        pointerTokens(result.items_pointer)
    );
    if (collection.error)
        return fail(
            `items pointer ${result.items_pointer}: ${collection.error}`
        );
    for (const name of PAGE_POINTER_FIELDS) {
        const pointer = result.page_pointers[name];
        const tokens = pointerTokens(pointer);
        const parent = parentOf(resolveModel, pageModel, tokens.slice(0, -1));
        if (parent.error)
            return fail(`${name} pointer ${pointer} ${parent.error}`);
        const field = parent.model.fields?.find(
            (entry) => entry.name === tokens.at(-1)
        );
        if (
            field?.required !== true ||
            field.nullable !== false ||
            field.type?.kind !== 'primitive' ||
            field.type.name !== 'integer'
        )
            return fail(
                `${name} pointer ${pointer} must reach a required non-null integer`
            );
    }
    return {
        item: collection.item,
        bindingModelId: collection.bindingModelId,
    };
}

// Paramètre de chemin d'une lecture extérieure : primitif simple, requis,
// contraintes de longueur ou de bornes ; rend la raison du refus, ou
// `undefined`. Sa place dans le gabarit (une fois, jamais en premier) est
// celle d'O-C5a-2 (`canonicalOperationPath`, a′ de T-C2).
const PATH_CONSTRAINTS = Object.freeze({
    string: ['max_length', 'min_length'],
    uuid: [],
    integer: ['maximum', 'minimum'],
    number: ['maximum', 'minimum'],
    boolean: [],
});
export function externalPathParameterError(parameter) {
    const name = parameter?.name;
    if (
        parameter?.in !== 'path' ||
        parameter.required !== true ||
        parameter.type?.kind !== 'primitive' ||
        !PARAMETER_PRIMITIVES.has(parameter.type.name)
    )
        return `LIST_QUERY_EXTERNAL_PATH_PARAMETER: ${name} must be a required string, uuid, integer, number or boolean path parameter`;
    if (parameter.constraints?.pattern !== undefined)
        return `LIST_QUERY_EXTERNAL_PATH_PARAMETER: ${name} declares a pattern; no contract expression runs in a path segment`;
    const allowed = PATH_CONSTRAINTS[parameter.type.name];
    const unknown = Object.keys(parameter.constraints ?? {}).find(
        (key) => !allowed.includes(key)
    );
    if (unknown !== undefined)
        return `LIST_QUERY_EXTERNAL_PATH_PARAMETER: ${name} has unsupported constraint ${unknown}`;
    return undefined;
}

// Validateur du modèle compilé : formes de sortie étendues.
export function externalObjectOutputValid(query) {
    const result = query.transport?.result;
    const output = query.port?.output;
    const plain = Object.keys(result ?? {}).length === 1;
    const designated =
        isPointerRecord(result) &&
        Object.keys(result).sort().join(',') ===
            'kind,page_model_id,record_pointer' &&
        typeof result.page_model_id === 'string' &&
        typeof result.record_pointer === 'string' &&
        POINTER.test(result.record_pointer);
    return (
        result?.kind === 'object' &&
        (plain || designated) &&
        output?.kind === 'object' &&
        Object.keys(output).sort().join(',') === 'item_model_id,kind'
    );
}

export function externalPointerListValid(query) {
    const result = query.transport?.result;
    const output = query.port?.output;
    const keys = (value) =>
        Object.keys(value ?? {})
            .sort()
            .join(',');
    return (
        isPointerList(result) &&
        keys(result) === 'items_pointer,kind,page_model_id' &&
        typeof result.page_model_id === 'string' &&
        typeof result.items_pointer === 'string' &&
        POINTER.test(result.items_pointer) &&
        output?.kind === 'list' &&
        keys(output) === 'item_model_id,kind'
    );
}

export function externalPointerPageValid(query) {
    const result = query.transport?.result;
    const output = query.port?.output;
    const keys = Object.keys(result ?? {})
        .sort()
        .join(',');
    return (
        result?.kind === 'page' &&
        keys === 'items_pointer,kind,page_model_id,page_pointers' &&
        typeof result.page_model_id === 'string' &&
        typeof result.items_pointer === 'string' &&
        POINTER.test(result.items_pointer) &&
        Object.keys(result.page_pointers ?? {})
            .sort()
            .join(',') === [...PAGE_POINTER_FIELDS].sort().join(',') &&
        PAGE_POINTER_FIELDS.every(
            (name) =>
                Object.keys(result.page_pointers[name] ?? {})
                    .sort()
                    .join(',') === 'pointer,type' &&
                POINTER.test(result.page_pointers[name].pointer) &&
                result.page_pointers[name].type === 'integer'
        ) &&
        new Set([
            result.items_pointer,
            ...PAGE_POINTER_FIELDS.map(
                (name) => result.page_pointers[name].pointer
            ),
        ]).size === 5 &&
        output?.kind === 'page' &&
        Object.keys(output).sort().join(',') ===
            'item_model_id,kind,page_model_id' &&
        output.page_model_id === result.page_model_id
    );
}

// Transport d'une page désignée, dans le modèle compilé.
export function pointerPageTransport(responseModel, result) {
    return {
        kind: 'page',
        page_model_id: responseModel.id,
        items_pointer: result.items_pointer,
        page_pointers: Object.fromEntries(
            PAGE_POINTER_FIELDS.map((name) => [
                name,
                { pointer: result.page_pointers[name], type: 'integer' },
            ])
        ),
    };
}

// Champ du fil d'une lecture extérieure : un primitif lu, ou le tableau de
// textes énumérés déjà prouvé ; rend la raison du refus, ou `undefined`.
export function externalReadTypeError(field) {
    if (field.type?.kind === 'array') return undefined;
    if (
        field.type?.kind !== 'primitive' ||
        !EXTERNAL_READ_PRIMITIVES.has(field.type.name)
    )
        return `LIST_QUERY_EXTERNAL_READ_TYPE: read field ${field.name} has type ${field.type?.kind}:${field.type?.name ?? ''} without a socle decoder`;
    return undefined;
}

export function textArray({ type, allowed_values: values }) {
    return (
        type?.kind === 'array' &&
        type.items?.kind === 'primitive' &&
        type.items.name === 'string' &&
        (type.items_nullable === undefined || type.items_nullable === true) &&
        (values === undefined ||
            (Array.isArray(values) &&
                values.length > 0 &&
                values.every((value) => typeof value === 'string')))
    );
}
