import { pointerTokens } from './list-query-entity.mjs';
import { synthesizeObject } from './synthesize-contract.mjs';
export { synthesizeObject };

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
    const fields = query.transport.parameters
        .filter((binding) => binding.in === 'path')
        .map(({ source_field: name, type, constraints: declared }) => {
            const { pattern: _pattern, ...constraints } = declared ?? {};
            return { name, type, constraints };
        });
    return synthesizeObject('$', { fields }, () => undefined).value;
}
