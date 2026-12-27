import { RESPONSE_DEPTH_LIMIT } from './response-limits-renderer.mjs';
// Lot 2, étape C, commit 8 (conception v1 § 4.4 points 3 et 4) : rendu des
// lectures ÉTENDUES (profil extérieur) et du chemin d'une lecture (les DEUX
// profils, décision 3 du pilote sur la remise du 7c). Le module partagé des
// lectures (plafond de 800 lignes) l'appelle : une lecture de forme ancienne
// est rendue à l'octet, sauf la règle R0 du chemin.
import { PATH_PARAMETER_VALUE_SOURCE } from '../core/path-parameter-value.mjs';
import {
    pointerTokens,
    PAGE_POINTER_FIELDS,
    isObjectResult,
    isPointerList,
    isPointerPage,
    isPointerRecord,
} from '../core/list-query-entity.mjs';
import { VALUE_PREDICATE_SOURCES } from './primitive-value-predicates.mjs';
import { sourceText } from './shared.mjs';

const STRING_LIKE = new Set(['string', 'uuid', 'date', 'datetime']);
const UUID =
    '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i';

export const JSON_VALUE_TYPE =
    'export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };';

// Type TypeScript d'un primitif lu ; `undefined` : primitif inconnu.
export function readPrimitiveTypeScript(name) {
    if (STRING_LIKE.has(name)) return 'string';
    if (name === 'integer' || name === 'number') return 'number';
    if (name === 'boolean') return 'boolean';
    if (name === 'json') return 'JsonValue';
    if (name === 'null') return 'null';
    return undefined;
}

// Contraintes du contrat qu'un décodeur de lecture applique, par primitif.
export function readConstraintKeys(name) {
    if (STRING_LIKE.has(name)) return ['max_length', 'min_length', 'pattern'];
    if (name === 'integer' || name === 'number') return ['maximum', 'minimum'];
    return [];
}

export function readAllowedValueValid(name, value) {
    if (STRING_LIKE.has(name)) return typeof value === 'string';
    if (name === 'integer') return Number.isInteger(value);
    if (name === 'number') return Number.isFinite(value);
    if (name === 'boolean') return typeof value === 'boolean';
    return false;
}

// Condition TypeScript « `variable` est une valeur du primitif » (avant les
// contraintes), pour les primitifs nouveaux du commit 8.
export function readPrimitiveCheck(name, variable) {
    switch (name) {
        case 'uuid':
            return `typeof ${variable} === 'string' && ${UUID}.test(${variable})`;
        case 'number':
            return `typeof ${variable} === 'number' && Number.isFinite(${variable})`;
        case 'boolean':
            return `typeof ${variable} === 'boolean'`;
        case 'date':
            return `typeof ${variable} === 'string' && isCalendarDate(${variable})`;
        case 'datetime':
            return `typeof ${variable} === 'string' && isDateTime(${variable})`;
        default:
            throw new Error(`list-query entity renderer: no check for ${name}`);
    }
}

const primitiveNames = (query) =>
    new Set(
        query.wire_model.fields.map((field) =>
            field.type.kind === 'array'
                ? field.type.items.name
                : field.type.name
        )
    );
export const usesJson = (query) => primitiveNames(query).has('json');

// Aides du décodeur pour les primitifs nouveaux employés ; vide sinon.
export function readDecoderHelpers(query) {
    const names = primitiveNames(query);
    const helpers = [];
    if (names.has('date') || names.has('datetime'))
        helpers.push(VALUE_PREDICATE_SOURCES.calendar);
    if (names.has('date')) helpers.push(VALUE_PREDICATE_SOURCES.date);
    if (names.has('datetime')) helpers.push(VALUE_PREDICATE_SOURCES.datetime);
    if (names.has('json'))
        helpers.push(`// JSON borné, copié en objets sans prototype et gelé.
function decodeJson(value: unknown, path: string, depth = 0): JsonValue {
    if (depth > ${RESPONSE_DEPTH_LIMIT}) invalid(path, 'bounded json');
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') { if (!Number.isFinite(value)) invalid(path, 'json'); return value; }
    if (typeof value === 'string') { return value; }
    if (Array.isArray(value)) {
        return Object.freeze(value.map((item: unknown, index: number) => decodeJson(item, path + '[' + index + ']', depth + 1)));
    }
    const record = asRecord(value, path);
    const keys = Object.keys(record);
    const copy: Record<string, JsonValue> = Object.create(null);
    for (const key of keys) Object.defineProperty(copy, key, { value: decodeJson(record[key], path + '.' + key, depth + 1), enumerable: true });
    return Object.freeze(copy);
}`);
    return helpers.join('\n\n');
}

// On valide chaque parent présent avant de décoder la feuille. Une absence
// permise plus haut ne rend jamais une propriété de l'objet présent facultative.
export function fieldLookup(field) {
    if (!field.steps)
        return `    const path = \`\${basePath}.${field.name}\`;
    const value = record[${sourceText(field.name)}];`;
    const keys = pointerTokens(field.name);
    const lines = ['    let path = basePath;'];
    for (const [i, key] of keys.entries()) {
        const last = i === keys.length - 1;
        const obj = i === 0 ? 'record' : 'parent' + i;
        const variable = last ? 'value' : 'part' + i;
        const name = sourceText(key);
        lines.push(
            `    path += ${sourceText('.' + key)};`,
            `    const ${variable} = Object.hasOwn(${obj}, ${name}) ? ${obj}[${name}] : undefined;`
        );
        if (last) break;
        const { required, nullable } = field.steps[i];
        if (!required)
            lines.push(`    if (${variable} === undefined) return undefined;`);
        if (nullable) lines.push(`    if (${variable} === null) return null;`);
        lines.push(`    const parent${i + 1} = asRecord(${variable}, path);`);
    }
    return lines.join('\n');
}

// Décodeur d'un champ `json` ou `null` (les autres primitifs passent par le
// décodeur partagé et `readPrimitiveCheck`).
export function renderSpecialFieldDecoder(field, name, returnType, lookup) {
    if (field.type.kind !== 'primitive') return undefined;
    const absent = field.required
        ? `invalid(path, '${field.type.name}');`
        : 'return undefined;';
    if (field.type.name === 'null')
        return `function ${name}(record: Readonly<Record<string, unknown>>, basePath: string): ${returnType} {
${lookup}
    if (value === undefined) ${absent}
    if (value !== null) invalid(path, 'null');
    return null;
}`;
    if (field.type.name === 'json')
        return `function ${name}(record: Readonly<Record<string, unknown>>, basePath: string): ${returnType} {
${lookup}
    if (value === undefined) ${absent}
    if (value === null) ${field.nullable ? 'return null;' : "invalid(path, 'json');"}
    return decodeJson(value, path);
}`;
    return undefined;
}

// Chemin d'une lecture, LES DEUX PROFILS : chaque valeur de paramètre de
// chemin est vérifiée (type, contraintes), puis jugée par la règle R0
// (décision T-C2, ADR 0108) : refusée, l'entrée est invalide et AUCUNE
// requête ne part ; admise, elle est encodée par `encodeURIComponent`. Un
// entier de chemin est SÛR (correction A-2, A-3, B-1) : au-delà de
// 2^53 - 1, `String` rend une autre valeur, ou `1e+21`.
function pathValueCheck(binding, variable, at) {
    const name = binding.type?.name ?? 'string';
    const lines = [];
    if (name === 'string')
        lines.push(
            `    if (typeof ${variable} !== 'string') invalidInput(${at}, 'string');`
        );
    else if (name === 'integer')
        lines.push(
            `    if (typeof ${variable} !== 'number' || !Number.isSafeInteger(${variable})) invalidInput(${at}, 'integer');`
        );
    else
        lines.push(
            `    if (!(${readPrimitiveCheck(name, variable)})) invalidInput(${at}, '${name}');`
        );
    const constraints = binding.constraints ?? {};
    for (const [key, test, label] of [
        ['min_length', (n) => `${variable}.length < ${n}`, 'min length'],
        ['max_length', (n) => `${variable}.length > ${n}`, 'max length'],
        ['minimum', (n) => `${variable} < ${n}`, 'minimum'],
        ['maximum', (n) => `${variable} > ${n}`, 'maximum'],
    ])
        if (constraints[key] !== undefined)
            lines.push(
                `    if (${test(constraints[key])}) invalidInput(${at}, '${label} ${constraints[key]}');`
            );
    return lines;
}

// Lot 2, commit 10 (L-10-4) : au profil extérieur, `requestPath` est
// exportée ; la composition d'une page en juge une valeur de route.
export function renderTypedRequestPath(query, inputName, exported = false) {
    const checks = query.transport.parameters
        .filter((binding) => binding.in === 'path')
        .map((binding, index) => {
            const variable = `parameter${index}`;
            const at = `'$.${binding.source_field}'`;
            return [
                `    const ${variable} = input[${sourceText(binding.source_field)}];`,
                ...pathValueCheck(binding, variable, at),
                `    if (!pathParameterValueAdmitted(String(${variable}))) invalidInput(${at}, 'path segment');`,
                `    path = path.replace(${sourceText(`{${binding.name}}`)}, encodeURIComponent(String(${variable})));`,
            ].join('\n');
        })
        .join('\n');
    return `function invalidInput(path: string, expected: string): never {
    throw new InvalidPayloadError(path, expected);
}

// Règle R0 d'une valeur de paramètre de chemin (décision T-C2, ADR 0108).
${PATH_PARAMETER_VALUE_SOURCE}

${exported ? 'export ' : ''}function requestPath(input: ${inputName}): string {
    let path = ${sourceText(query.transport.path)};
${checks}
    return path;
}`;
}

// Valeur au pointeur JSON d'un résultat (segments déjà décodés).
function pointerExpression(tokens, resultPath) {
    let expression = 'result';
    let path = resultPath;
    for (const token of tokens) {
        expression = `asRecord(${expression}, ${sourceText(path)})[${sourceText(token)}]`;
        path = `${path}.${token}`;
    }
    return { expression, path };
}
const tokensOf = (pointer) =>
    pointer
        .slice(1)
        .split('/')
        .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));

// Corps du décodeur d'une fiche, d'une page ou d'une liste désignée ; la sortie
// extérieure naît gelée. `pieces` : morceaux communs du décodeur partagé.
export function renderEntityDecoderBody(query, pieces) {
    const { decoderName, outputName, collectionExpression, resultPath } =
        pieces;
    const result = query.transport.result;
    if (isObjectResult(result)) {
        const record = isPointerRecord(result)
            ? pointerExpression(tokensOf(result.record_pointer), resultPath)
            : { expression: 'result', path: resultPath };
        return `export function ${decoderName}(payload: unknown): ${outputName} {
${collectionExpression}
    return mapReadModel(decodeWireRecord(${record.expression}, ${sourceText(record.path)}));
}
`;
    }
    const items = pointerExpression(tokensOf(result.items_pointer), resultPath);
    const rows = `Object.freeze(collection.map((item, index) => mapReadModel(decodeWireRecord(item, ${sourceText(items.path)} + \`[\${index}]\`))))`;
    if (isPointerList(result))
        return `export function ${decoderName}(payload: unknown): ${outputName} {
${collectionExpression}
    const collection = ${items.expression};
    if (!Array.isArray(collection)) invalid(${sourceText(items.path)}, 'array');
    return ${rows};
}
`;
    const meta = PAGE_POINTER_FIELDS.map((name, index) => {
        const at = pointerExpression(
            tokensOf(result.page_pointers[name].pointer),
            resultPath
        );
        return `    const pageField${index} = ${at.expression};
    if (typeof pageField${index} !== 'number' || !Number.isInteger(pageField${index})) invalid(${sourceText(at.path)}, 'integer');`;
    });
    return `export function ${decoderName}(payload: unknown): ${outputName} {
${collectionExpression}
    const collection = ${items.expression};
    if (!Array.isArray(collection)) invalid(${sourceText(items.path)}, 'array');
${meta.join('\n')}
    return Object.freeze({
        items: ${rows},
${PAGE_POINTER_FIELDS.map((name, index) => `        ${sourceText(name)}: pageField${index},`).join('\n')}
    });
}
`;
}

export const isExtendedResult = (query) =>
    isObjectResult(query.transport.result) ||
    isPointerPage(query.transport.result) ||
    isPointerList(query.transport.result);

const QUERY_INPUT_PRIMITIVES = new Set(['boolean', 'integer', 'string']);

// Garde d'un paramètre de requête au rendu (déplacée sans changement depuis
// `list-query-v2-renderer-shared.mjs`, plafond de 800 lignes).
export function validQueryParameter(field, binding) {
    if (
        !field ||
        !binding ||
        field.name !== binding.source_field ||
        binding.in !== 'query' ||
        typeof binding.required !== 'boolean' ||
        field.required !== binding.required ||
        JSON.stringify(field.type) !== JSON.stringify(binding.type) ||
        JSON.stringify(field.constraints ?? {}) !==
            JSON.stringify(binding.constraints ?? {}) ||
        field.type?.kind !== 'primitive' ||
        !QUERY_INPUT_PRIMITIVES.has(field.type.name)
    ) {
        return false;
    }
    const constraints = field.constraints ?? {};
    const supportedConstraints =
        field.type.name === 'string'
            ? ['max_length', 'min_length', 'pattern']
            : field.type.name === 'integer'
              ? ['maximum', 'minimum']
              : [];
    if (
        !Object.keys(constraints).every((key) =>
            supportedConstraints.includes(key)
        )
    ) {
        return false;
    }
    for (const key of ['max_length', 'min_length']) {
        if (
            constraints[key] !== undefined &&
            (!Number.isInteger(constraints[key]) || constraints[key] < 0)
        ) {
            return false;
        }
    }
    for (const key of ['maximum', 'minimum']) {
        if (
            constraints[key] !== undefined &&
            !Number.isInteger(constraints[key])
        ) {
            return false;
        }
    }
    if (
        constraints.min_length !== undefined &&
        constraints.max_length !== undefined &&
        constraints.min_length > constraints.max_length
    ) {
        return false;
    }
    if (
        constraints.minimum !== undefined &&
        constraints.maximum !== undefined &&
        constraints.minimum > constraints.maximum
    ) {
        return false;
    }
    if (constraints.pattern !== undefined) {
        if (typeof constraints.pattern !== 'string') return false;
        try {
            new RegExp(constraints.pattern);
        } catch {
            return false;
        }
    }
    return true;
}
