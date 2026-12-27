import { pointerTokens } from './list-query-entity.mjs';
// X5 C3b : fixture du test de conformité de contrat généré dans le produit
// (D-X5-2, mécanisme 1 ; option (a) du pilote). Une valeur COMPLÈTE et typée
// est SYNTHÉTISÉE depuis les types du contrat, pour chaque champ, lu ou non.
// Rien n'est inventé : une valeur est soit dérivée du contrat (valeurs
// permises, bornes), soit une forme canonique de syntaxe. Ce que l'atelier ne
// sait pas synthétiser est un REFUS NOMMÉ qui dit quel champ et pourquoi.

// Formes canoniques de syntaxe, sans contenu métier.
const CANONICAL = Object.freeze({
    date: '2000-01-01',
    datetime: '2000-01-01T00:00:00Z',
    uuid: '00000000-0000-4000-8000-000000000000',
});
const SYNTHESIZED_CONSTRAINTS = Object.freeze({
    string: ['min_length', 'max_length'],
    integer: ['minimum', 'maximum'],
    number: ['minimum', 'maximum'],
    array: ['min_items', 'max_items'],
});
const TS_PRIMITIVE = Object.freeze({
    string: 'string',
    date: 'string',
    datetime: 'string',
    uuid: 'string',
    integer: 'number',
    number: 'number',
    boolean: 'boolean',
    null: 'null',
    // Lot 2, commit 8 : tous les primitifs lus (JSON borné du socle).
    json: 'unknown',
});

function refuse(path, reason) {
    throw new Error(
        `LIST_QUERY_CONFORMANCE_UNSYNTHESIZABLE: field ${path} ${reason}`
    );
}

function bounded(path, constraints, integer) {
    const { minimum, maximum } = constraints;
    let value = minimum ?? (maximum === undefined ? 0 : Math.min(0, maximum));
    if (integer) value = Math.ceil(value);
    if (maximum !== undefined && value > maximum)
        refuse(path, 'has an empty numeric range');
    return value;
}

function primitive(path, name, constraints, allowed) {
    if (allowed?.length) return allowed[0];
    if (name === 'string') {
        const { min_length: min = 0, max_length: max } = constraints;
        const length = Math.max(min, max === 0 ? 0 : 1);
        if (max !== undefined && length > max)
            refuse(path, 'has an empty length range');
        return 'x'.repeat(length);
    }
    if (name === 'integer' || name === 'number')
        return bounded(path, constraints, name === 'integer');
    if (name === 'boolean') return false;
    if (name === 'null') return null;
    if (name === 'json') return 0;
    if (Object.hasOwn(CANONICAL, name)) return CANONICAL[name];
    return refuse(path, `has type ${name} without a canonical form`);
}

// { type, value } : type TypeScript complet et valeur synthétisée d'un type de
// contrat. `stack` : modèles en cours, pour refuser un cycle.
function synthesize(path, type, field, resolveModel, stack) {
    const constraints = field?.constraints ?? {};
    const supported =
        type.kind === 'primitive'
            ? (SYNTHESIZED_CONSTRAINTS[type.name] ?? [])
            : type.kind === 'array'
              ? SYNTHESIZED_CONSTRAINTS.array
              : [];
    const unknown = Object.keys(constraints).find(
        (key) => !supported.includes(key)
    );
    if (unknown) refuse(path, `has constraint ${unknown}`);
    if (type.kind === 'primitive') {
        if (!Object.hasOwn(TS_PRIMITIVE, type.name))
            refuse(path, `has type ${type.name} without a canonical form`);
        return {
            type: TS_PRIMITIVE[type.name],
            value: primitive(
                path,
                type.name,
                constraints,
                field?.allowed_values
            ),
        };
    }
    if (type.kind === 'array') {
        const item = synthesize(
            `${path}[]`,
            type.items,
            undefined,
            resolveModel,
            stack
        );
        const { min_items: min = 0, max_items: max } = constraints;
        if (max !== undefined && min > max)
            refuse(path, 'has an empty item-count range');
        return {
            type: `ReadonlyArray<${item.type}${type.items_nullable ? ' | null' : ''}>`,
            value: Array.from({ length: min }, () =>
                structuredClone(item.value)
            ),
        };
    }
    if (type.kind === 'model')
        return synthesizeModel(path, type.model_id, resolveModel, stack);
    return refuse(path, `has unsupported type kind ${type.kind}`);
}

function synthesizeModel(path, modelId, resolveModel, stack) {
    if (stack.includes(modelId)) refuse(path, `forms a model cycle ${modelId}`);
    const model = resolveModel(modelId);
    if (!model) refuse(path, `references an unresolved model ${modelId}`);
    if (model.kind === 'array')
        return synthesize(
            path,
            { kind: 'array', items: model.items },
            model,
            resolveModel,
            [...stack, modelId]
        );
    if (model.kind !== 'object')
        return synthesize(path, model.type, model, resolveModel, [
            ...stack,
            modelId,
        ]);
    return synthesizeObject(path, model, resolveModel, [...stack, modelId]);
}

// Objet complet : TOUS les champs, requis ou non. Un champ nullable reçoit une
// valeur non nulle, plus exigeante pour le décodeur.
export function synthesizeObject(path, model, resolveModel, stack = []) {
    const members = [];
    const value = {};
    for (const field of model.fields ?? []) {
        const member = synthesize(
            `${path}.${field.name}`,
            field.type,
            field,
            resolveModel,
            stack
        );
        const type = field.nullable ? `${member.type} | null` : member.type;
        members.push(
            `readonly ${JSON.stringify(field.name)}${field.required ? '' : '?'}: ${type};`
        );
        value[field.name] = member.value;
    }
    // Objet sans champ (ex. objet-valeur fermé) : `{}`, typé sans `{}` vide.
    return {
        type: members.length
            ? `{ ${members.join(' ')} }`
            : 'Readonly<Record<string, never>>',
        value,
    };
}

// Fixture complète d'un élément de liste, et de la page qui le porte ;
// lot 2, commit 8 : une page DÉSIGNÉE (`itemsPointer`) est synthétisée
// entière, ses lignes posées au pointeur par la spec.
export function conformanceFixture({
    item,
    page,
    itemsField,
    itemsPointer,
    resolveModel,
}) {
    const complete = synthesizeObject(item.id, item, resolveModel, [item.id]);
    let pageValue;
    if (page && itemsPointer)
        pageValue = synthesizeObject(page.id, page, resolveModel, [
            page.id,
        ]).value;
    else if (page) {
        const others = {
            ...page,
            fields: page.fields.filter((field) => field.name !== itemsField),
        };
        pageValue = synthesizeObject(page.id, others, resolveModel, [
            page.id,
        ]).value;
    }
    return { itemType: complete.type, item: complete.value, page: pageValue };
}

// X5 C4 : réponse valide d'une lecture compilée, synthétisée depuis son fil
// PROJETÉ (champs lus seulement), pour la spec de contrat de la composition.
export function sampleResponse(query) {
    const item = synthesizeObject(
        query.wire_model.id,
        { fields: query.wire_model.fields },
        () => undefined
    ).value;
    for (const { name, steps } of query.wire_model.fields) {
        if (!steps) continue;
        const keys = pointerTokens(name);
        let target = item;
        for (const key of keys.slice(0, -1)) target = target[key] ??= {};
        target[keys.at(-1)] = item[name];
        delete item[name];
    }
    const { envelope, result } = query.transport;
    // Lot 2, commit 8 : fiche, page désignée, enveloppe `none`.
    if (result.kind === 'object' || result.items_pointer !== undefined) {
        const data =
            result.kind === 'object' && result.record_pointer === undefined
                ? item
                : designatedPage(result, item);
        return envelope.kind === 'object'
            ? {
                  [envelope.error_field]: false,
                  [envelope.message_field]: 'OK',
                  [envelope.data_field]: data,
              }
            : data;
    }
    const data =
        result.kind === 'page'
            ? {
                  [result.items_field]: [item],
                  ...Object.fromEntries(
                      Object.values(result.page_fields).map((field) => [
                          field.source_field,
                          1,
                      ])
                  ),
              }
            : [item];
    // Lot 2, commit 8 : une liste ou une page à enveloppe `none`.
    if (envelope.kind !== 'object') return data;
    return {
        [envelope.error_field]: false,
        [envelope.message_field]: 'OK',
        [envelope.data_field]: data,
    };
}

// Réponse désignée minimale : la fiche à son pointeur, ou la ligne au pointeur
// des lignes et 1 à chaque pointeur de méta.
function designatedPage(result, item) {
    const page = {};
    const place = (pointer, value) => {
        const tokens = pointer
            .slice(1)
            .split('/')
            .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
        let target = page;
        for (const token of tokens.slice(0, -1)) target = target[token] ??= {};
        target[tokens.at(-1)] = value;
    };
    if (result.record_pointer === undefined)
        place(result.items_pointer, [item]);
    else place(result.record_pointer, item);
    for (const field of Object.values(result.page_pointers ?? {}))
        place(field.pointer, 1);
    return page;
}

// Lot 2, commit 10 (L-10-4) : entrée d'exemple d'une lecture, ses
// paramètres de CHEMIN synthétisés depuis leurs types et contraintes ; une
// page liée à sa route en tire ses valeurs de route d'exemple.
export function sampleQueryInput(query) {
    return Object.fromEntries(
        query.transport.parameters
            .filter((binding) => binding.in === 'path')
            .map((binding) => [
                binding.source_field,
                primitive(
                    `$.${binding.source_field}`,
                    binding.type.name,
                    binding.constraints ?? {}
                ),
            ])
    );
}
