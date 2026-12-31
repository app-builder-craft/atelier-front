// Lecture tolérante, premier temps : écrire chaque schéma sous une forme que
// l'import strict sait lire. Rien n'est perdu sans trace. Une perte qui élargit
// ce que l'application accepte est notée. Une perte qui la restreint devient
// une limite, qui exclut l'opération dont une réponse l'atteint. Un champ dont le
// type ne se représente pas est laissé de côté dans une réponse, jamais dans une
// requête.
import { multipartSchemas } from './openapi-multipart.mjs';
import { isDeepStrictEqual } from 'node:util';
import { selectedOpenApiPrimitives as api } from './openapi-adapter.mjs';
import {
    admitsNull,
    annotations,
    normalizeNullSchema,
} from './openapi-null.mjs';
import { unionKey } from './openapi-outcomes.mjs';
import {
    describe,
    fieldWords,
    inlineSchemaName,
    itemWords,
    slug,
    valueWords,
} from './openapi-reading.mjs';

export const SCHEMAS = '#/components/schemas/';
export const record = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

// Sans effet sur la validation. Hors de ce groupe et de ce que l'import
// projette, tout mot-clé est annoncé.
const neutral = (key) =>
    annotations.has(key) ||
    ['$comment', 'xml', 'externalDocs'].includes(key) ||
    key.startsWith('x-');
const constrained = (key) => api.constraintsOf({ [key]: 0 }) !== undefined;
const projectedFormat = (type, format) =>
    type === 'string' &&
    api.typeRef({ type, format }, new Map(), '#').name !== 'string';
const typedMap = ({ additionalProperties: values }) =>
    record(values) && Object.keys(values).some((key) => !neutral(key));
const filled = (value) => record(value) && Object.keys(value).length > 0;

export function schemaReader(document) {
    const form = multipartSchemas(document, api.localReferenceName);
    const legacy = /^3\.0\./.test(document.openapi ?? '');
    const raw = document.components?.schemas ?? {};
    const notes = [];
    const ignored = [];
    const limits = [];
    const nulls = [];
    const inline = [];
    const maps = [];
    // Un ajout appartient au composant, au schéma en ligne ou à l'opération qui
    // le contient. Le plan ne garde que ceux que le contrat atteint.
    let owner = '#';

    function within(next, evaluate) {
        const previous = owner;
        owner = next;
        try {
            return evaluate();
        } finally {
            owner = previous;
        }
    }
    const note = (rule, at) => notes.push({ rule, at, owner });
    // `always` : la limite vaut aussi pour une requête.
    const limit = (reason, at, always = false) =>
        limits.push({ reason, at, owner, always });
    // Dans une requête, l'application n'enverra simplement pas cette valeur.
    const nullLimit = (where, at) =>
        limits.push({
            reason: 'null value inside ' + where,
            at,
            owner,
            rule: 'null-not-sent',
        });
    // Une réponse se lit sans ce champ. Une requête ne se compose pas sans lui.
    const leave = ({ at, reason }, place) => {
        limits.push({ reason, at, owner, sent: true });
        note('unread-field', place);
    };
    const ignore = (node, projected, at) => {
        for (const key of Object.keys(node))
            if (!neutral(key) && !projected.includes(key))
                ignored.push({ rule: key, at, owner });
    };
    const label = (node, name, at) => {
        if (describe(node, name)) note('missing-description', at);
    };

    // Rend le schéma normalisé, ou rien si l'import strict doit le refuser
    // lui-même, avec sa propre raison.
    function readable(source, at) {
        if (!record(source)) return undefined;
        // Ces mots-clés changent le sens des références ou des autres clés.
        for (const key of ['$id', '$schema'])
            if (Object.hasOwn(source, key))
                limit('unsupported schema keyword ' + key, at, true);
        try {
            const nullTypes = [];
            const schema = normalizeNullSchema(source, at, (path) =>
                nullTypes.push(path)
            );
            const base = api.schemaBaseType(schema, at);
            if (legacy)
                for (const path of nullTypes) nulls.push({ at: path, owner });
            return { schema, ...base };
        } catch {
            return undefined;
        }
    }
    const target = (reference) => {
        try {
            const name = api.localReferenceName(reference, 'schemas', '#');
            return Object.hasOwn(raw, name) ? raw[name] : undefined;
        } catch {
            return undefined;
        }
    };

    // Où et pourquoi le type d'un champ ne se représente pas, ou rien. Une
    // référence se juge sur son modèle, une liste sur ses éléments, un objet sur
    // ce qu'il lui reste à lire. Chaque schéma se juge une fois ; celui qui se
    // cite lui-même se lit.
    const judged = new Map();
    function unreadable(source, at) {
        if (!record(source)) return undefined;
        if (!judged.has(source)) {
            judged.set(source, undefined);
            judged.set(source, typeDefect(source, at));
        }
        return judged.get(source);
    }
    function typeDefect(source, at) {
        try {
            const schema = normalizeNullSchema(source, at);
            if (Object.hasOwn(schema, '$ref'))
                return unreadable(target(schema.$ref), schema.$ref);
            const { type } = api.schemaBaseType(schema, at);
            if (type === 'array' && schema.items)
                return unreadable(schema.items, at + '/items');
            if (type === 'object' && filled(schema.properties)) {
                const defects = Object.entries(schema.properties).map(
                    ([field, value]) =>
                        unreadable(value, at + '/properties/' + field)
                );
                return defects.every(Boolean) ? defects[0] : undefined;
            }
            if (type === 'object' && typedMap(schema))
                return unreadable(
                    schema.additionalProperties,
                    at + '/additionalProperties'
                );
            api.typeRef(schema, new Map(), at);
            return undefined;
        } catch (error) {
            return { at, reason: error.message.replace(/^OpenAPI .*?: /s, '') };
        }
    }

    // Les champs que le contrat portera. À côté d'une carte typée, un champ
    // laissé de côté serait lu comme une valeur de la carte ; sans aucun champ
    // lisible, il n'y a plus de réponse. L'import strict refuse alors.
    function readFields(model, at) {
        const fields = Object.entries(model.properties ?? {});
        if (typedMap(model) || unreadable(model, at)) return fields;
        return fields.filter(([field, source]) => {
            const place = at + '/properties/' + field;
            const reason = unreadable(source, place);
            if (reason) leave(reason, place);
            return !reason;
        });
    }

    // Le contrat admet la valeur nulle. Le schéma aussi ?
    function widerNull(source, schema) {
        if (source.$ref) return !admitsNull(target(source.$ref));
        if (source.oneOf) return admitsNull(target(schema.$ref));
        if (source.anyOf) return false;
        // OpenAPI 3.1 a retiré `nullable`, que l'atelier honore encore.
        const typed = [source.type].flat().includes('null');
        return (
            !admitsNull(source) ||
            (!legacy && source.nullable === true && !typed)
        );
    }

    function nullability(source, schema, at, role) {
        if (role === 'field') {
            if (widerNull(source, schema)) note('null-wider', at);
        } else if (role === 'parameter')
            ignored.push({ rule: 'nullable', at, owner });
        else if (admitsNull(source)) nullLimit(role, at);
    }

    function reference(source, { schema, type, nullable }, { at }, role) {
        const aim = target(schema.$ref);
        const through = admitsNull(aim);
        const same = [aim?.type].flat().includes(type);
        ignore(
            schema,
            ['$ref', 'nullable', ...(same || nullable ? ['type'] : [])],
            at
        );
        if (nullable || (through && role === 'parameter'))
            nullability(source, schema, at, role);
        else if (through && role === 'field')
            note('null-through-reference', at);
        if (through && ['array items', 'map values', 'body'].includes(role))
            nullLimit(role, at);
        return {
            $ref: schema.$ref,
            description: schema.description,
            ...(role === 'field' && (nullable || through)
                ? { nullable: true }
                : {}),
        };
    }

    // Un modèle porte son propre nom : celui du composant, ou celui que lui donne
    // sa place.
    const labelModel = (node, { at, words, label: name = slug(words) }) =>
        label(node, name, at);

    function objectModel(model, place) {
        const { at, words } = place;
        model.type = 'object';
        labelModel(model, place);
        const declared = new Set(Object.keys(model.properties ?? {}));
        const required = Array.isArray(model.required) ? model.required : [];
        if (
            model.required !== undefined &&
            (!Array.isArray(model.required) ||
                required.some((field) => !declared.has(field)))
        )
            ignored.push({ rule: 'required', at, owner });
        model.required = required.filter((field) => declared.has(field));
        model.properties = Object.fromEntries(
            readFields(model, at).map(([field, source]) => {
                const place = {
                    at: at + '/properties/' + field,
                    words: fieldWords(words, field),
                };
                const read = reduce(source, place, 'field');
                if (record(read)) label(read, field, place.at);
                direction(source, place.at, model.required.includes(field));
                return [field, read];
            })
        );
        if (typedMap(model)) {
            const place = {
                at: at + '/additionalProperties',
                words: valueWords(words),
            };
            const values = reduce(
                model.additionalProperties,
                place,
                'map values'
            );
            maps.push({ owner, values, at: place.at });
            note('typed-map', at);
            delete model.additionalProperties;
        } else if (model.additionalProperties !== false)
            delete model.additionalProperties;
        ignore(model, ['type', 'nullable', 'properties', 'required'], at);
    }

    // En OpenAPI 3.0, `required` ne vaut que dans un sens pour ces champs.
    function direction(source, at, required) {
        if (!legacy || !required) return;
        if (source?.writeOnly === true)
            limit('required write-only field in a response', at);
        if (source?.readOnly === true)
            ignored.push({ rule: 'readOnly', at, owner });
    }

    function simple(schema, type, place, role) {
        const { at, words } = place;
        const projected = ['type', 'nullable'];
        if (['field', 'parameter'].includes(role))
            projected.push(...Object.keys(schema).filter(constrained));
        if (
            ['field', 'text items'].includes(role) &&
            Array.isArray(schema.enum)
        )
            projected.push('enum');
        if (projectedFormat(type, schema.format)) projected.push('format');
        const result = { ...schema };
        // L'import strict lit `enum` comme une liste, sans vérifier sa forme.
        if (!projected.includes('enum')) delete result.enum;
        if (type === 'array') {
            projected.push('items');
            const items = {
                at: at + '/items',
                words: itemWords(words),
            };
            result.items = reduce(
                schema.items,
                items,
                role === 'field' ? 'field items' : 'array items'
            );
        }
        if (type === 'object' && schema.additionalProperties !== false)
            projected.push('additionalProperties');
        if (type === 'object' && !filled(schema.properties))
            projected.push('properties');
        ignore(schema, projected, at);
        return result;
    }

    function hoist(schema, place, role) {
        const entry = { ...place, schema, ref: {} };
        inline.push(entry);
        if (role === 'field') entry.ref.description = schema.description;
        within(entry, () => {
            objectModel(schema, place);
            note('inline-model', place.at);
        });
        return entry.ref;
    }

    function reduce(source, place, role) {
        const read = readable(source, place.at);
        if (!read) return source;
        const { schema, type, nullable } = read;
        if (role === 'field items') {
            if (
                type === 'string' &&
                !schema.$ref &&
                !projectedFormat(type, schema.format)
            ) {
                const item = simple(schema, type, place, 'text items');
                if (nullable && !admitsNull(source))
                    return { ...item, type, nullable: false };
                return item;
            }
            role = 'array items';
        }
        if (Object.hasOwn(schema, '$ref'))
            return reference(source, read, place, role);
        if (nullable) nullability(source, schema, place.at, role);
        const model =
            type === 'object' &&
            (filled(schema.properties) || typedMap(schema));
        if (!model) return simple(schema, type, place, role);
        const { nullable: _, ...content } = schema;
        const result = hoist(content, place, role);
        if (role === 'field' && nullable) result.nullable = true;
        return result;
    }

    // Un composant ou un corps écrit en ligne : le contrat en fait un modèle.
    function model(rawModel, place) {
        const source = form(rawModel);
        const key = unionKey(source);
        if (key) return outcomes(source, key, place);
        const read = readable(source, place.at);
        if (!read || Object.hasOwn(read.schema, '$ref')) return source;
        const { schema, type } = read;
        if (type === 'object' && (schema.properties || typedMap(schema))) {
            const content = { ...schema };
            objectModel(content, place);
            return content;
        }
        const result = simple(schema, type, place, 'model');
        labelModel(result, place);
        return result;
    }

    // Union de deux objets : chaque issue devient un modèle. L'import strict
    // juge ensuite si elles se distinguent.
    function outcomes(source, key, place) {
        const branches = source[key].map((branch, index) =>
            body(branch, {
                at: [place.at, key, index].join('/'),
                words: place.words + ' ' + (index + 1),
            })
        );
        const result = { ...source, [key]: branches };
        labelModel(result, place);
        return result;
    }

    function body(source, place) {
        if (Object.hasOwn(source, '$ref')) {
            const read = readable(source, place.at);
            return read ? reference(source, read, place, 'body') : source;
        }
        if (admitsNull(source)) nullLimit('body', place.at);
        const entry = { ...place, ref: {} };
        inline.push(entry);
        within(entry, () => {
            entry.schema = model(source, place);
            note('inline-model', place.at);
        });
        return entry.ref;
    }

    // Un formulaire ne sait pas porter la valeur nulle.
    function unsentNulls(source, at) {
        const { properties } = form(target(source.$ref) ?? source);
        for (const [field, value] of Object.entries(properties ?? {}))
            if (admitsNull(value))
                note(
                    'null-not-sent',
                    (source.$ref ?? at) + '/properties/' + field
                );
    }

    // Deux médias qui portent le même schéma ne donnent qu'un modèle.
    function content(map, place, response = false) {
        const mediaTypes = Object.keys(map);
        if (response) mediaTypes.sort();
        const firstSchema = map[mediaTypes[0]]?.schema;
        const distinct =
            response &&
            mediaTypes.some(
                (media) => !isDeepStrictEqual(map[media]?.schema, firstSchema)
            );
        const seen = [];
        return Object.fromEntries(
            mediaTypes.map((media) => {
                const value = map[media];
                const at = place.at + '/' + media;
                if (!record(value)) return [media, value];
                ignore(value, ['schema'], at);
                if (!record(value.schema)) {
                    limit('media type without a schema', at, true);
                    return [media, value];
                }
                const known = seen.find((entry) =>
                    isDeepStrictEqual(entry.source, value.schema)
                );
                const schema =
                    known?.schema ??
                    body(value.schema, {
                        at: at + '/schema',
                        words: distinct
                            ? place.words + ' ' + media
                            : place.words,
                    });
                seen.push({ source: value.schema, schema });
                if (media === 'multipart/form-data')
                    unsentNulls(value.schema, at + '/schema');
                return [media, { ...value, schema }];
            })
        );
    }

    // Les noms viennent en dernier : une collision se juge sur l'ensemble, donc
    // sans dépendre de l'ordre des routes.
    function nameInlineSchemas() {
        const count = new Map();
        const add = (name) => count.set(name, (count.get(name) ?? 0) + 1);
        for (const name of Object.keys(raw)) add(slug(name));
        for (const entry of inline) add(slug(entry.words));
        const names = new Map();
        for (const entry of inline) {
            const { words, at } = entry;
            entry.name = inlineSchemaName(
                words,
                at,
                (name) => count.get(name) > 1
            );
            if (names.has(entry.name) || Object.hasOwn(raw, entry.name))
                throw new Error('OpenAPI ' + at + ': ambiguous inline schema');
            names.set(entry.name, entry);
            entry.ref.$ref = SCHEMAS + entry.name;
            if (entry.name !== slug(words))
                notes.push({ rule: 'name-collision', at, owner: entry });
        }
        return names;
    }

    return {
        content,
        ignore,
        ignored,
        label,
        limits,
        maps,
        model,
        nameInlineSchemas,
        note,
        notes,
        nulls,
        reduce,
        within,
    };
}
