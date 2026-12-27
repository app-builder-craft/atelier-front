import { pointerTokens } from '../core/list-query-entity.mjs';
// X5 C3b : test de conformité de contrat, généré dans le produit à côté de la
// lecture extérieure (D-X5-2, mécanisme 1). Il s'exécute avec le vitest
// installé du produit :
// - la fixture COMPLÈTE et typée du contrat (tous les champs de l'élément, lus
//   ou non) est acceptée, et la sortie ne porte que les champs lus ;
// - un champ NON lu modifié, SUPPRIMÉ (O-C3b-1, Fable), ou un champ ajouté,
//   est accepté et absent de la sortie ;
// - un champ LU de mauvais type est refusé.
import { isFileResult } from '../core/list-query-file.mjs';
import { renderFileConformanceSpec } from './angular-external-file-read.mjs';
import { pascalCase } from './shared.mjs';

// Valeur d'un autre type JSON que celui du champ lu ; un champ `json` admet
// toute valeur JSON : aucune (lot 2, commit 8).
function wrongValue(field) {
    if (field.type.kind === 'primitive' && field.type.name === 'json')
        return undefined;
    if (field.type.kind === 'primitive' && field.type.name === 'string')
        return 42;
    return 'x';
}

export function renderListQueryConformanceSpec(query, fixture) {
    // Lot 2, commit 9 : lecture de fichier (statut, type de média, nom).
    if (isFileResult(query.transport.result))
        return renderFileConformanceSpec(query);
    const decoder = `decode${pascalCase(query.id)}Response`;
    const envelope = query.transport.envelope;
    const isPage = query.transport.result.kind === 'page';
    const read = query.read_model.fields.map((field) => [
        field.name,
        field.source_field,
    ]);
    const nested = read.some(([, source]) => source.startsWith('/'));
    const sources = new Set(
        read.map(([, source]) =>
            source.startsWith('/') ? pointerTokens(source)[0] : source
        )
    );
    const unread = Object.keys(fixture.item).filter(
        (name) => !sources.has(name)
    );
    let added = 'conformance_added_field';
    while (Object.hasOwn(fixture.item, added)) added += '_';
    const wrong = Object.fromEntries(
        query.wire_model.fields.map((field) => [field.name, wrongValue(field)])
    );
    // Lot 2, commit 8 : fiche (l'élément est le résultat), page désignée
    // (lignes posées au pointeur), enveloppe `none`, champs `json` non
    // éprouvés par un mauvais type.
    const result = query.transport.result;
    const pointer = result.record_pointer ?? result.items_pointer;
    const designated = pointer !== undefined;
    const placed = result.kind === 'object' ? 'item' : '[item]';
    const collection = designated
        ? `atPointer(PAGE, ${JSON.stringify(pointer)}, ${placed})`
        : result.kind === 'object'
          ? 'item'
          : isPage
            ? `{ ...PAGE, ${JSON.stringify(result.items_field)}: [item] }`
            : '[item]';
    const first = result.kind === 'object' ? '' : isPage ? '.items[0]' : '[0]';
    const checked = read.filter(([, source]) => {
        const field = query.wire_model.fields.find(
            (entry) => entry.name === source
        );
        return wrongValue(field) !== undefined;
    });
    const wrongList = checked.length === read.length ? 'READ' : 'CHECKED';
    // Quand tous les champs lus sont json, aucune paire à déstructurer :
    // [] as const donne never. Éprouver alors la forme de l'élément lui-même.
    const subset =
        checked.length && wrongList === 'CHECKED'
            ? `\nconst CHECKED = ${JSON.stringify(checked)} as const;`
            : '';
    const wrongValues = checked.length
        ? `\nconst WRONG: Readonly<Record<string, unknown>> = ${JSON.stringify(wrong)};`
        : '';
    const wrongItem = nested
        ? "field.startsWith('/') ? atPointer(COMPLETE_ITEM, field, WRONG[field]) : { ...COMPLETE_ITEM, [field]: WRONG[field] }"
        : '{ ...COMPLETE_ITEM, [field]: WRONG[field] }';
    const negativeTest = checked.length
        ? `    it('un champ lu de mauvais type est refusé', () => {
        for (const [, field] of ${wrongList})
            expect(() => decodeItem(${wrongItem})).toThrow();
    });`
        : `    it('un tableau à la place de l’objet est refusé', () => {
        expect(() => decodeItem([])).toThrow();
    });`;
    const payload =
        envelope.kind === 'object'
            ? `{
        ${JSON.stringify(envelope.error_field)}: false,
        ${JSON.stringify(envelope.message_field)}: 'OK',
        ${JSON.stringify(envelope.data_field)}: ${collection},
    }`
            : collection;
    const pointerHelper =
        designated || nested
            ? `
function atPointer(page: unknown, pointer: string, items: unknown): unknown {
    const copy = structuredClone(page) as Record<string, unknown>;
    const tokens = pointer.slice(1).split('/').map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
    let target = copy;
    for (const token of tokens.slice(0, -1)) target = target[token] as Record<string, unknown>;
    target[tokens[tokens.length - 1]] = items;
    return copy;
}
`
            : '';
    return `// Généré par l'atelier (X5, D-X5-2) : conformité de la lecture ${query.id}
// au contrat backend complet. Ne pas modifier : régénérer.
import { describe, expect, it } from 'vitest';

import { ${decoder} } from './${query.id}.decoder';

type CompleteItem = ${fixture.itemType};

// Fixture complète et typée, synthétisée depuis les types du contrat.
const COMPLETE_ITEM: CompleteItem = ${JSON.stringify(fixture.item)};
${isPage || designated ? `const PAGE = ${JSON.stringify(fixture.page)};\n` : ''}const READ = ${JSON.stringify(read)} as const;${subset}
const UNREAD: readonly string[] = ${JSON.stringify(unread)};${wrongValues}

${pointerHelper}function decodeItem(item: unknown): unknown {
    return ${decoder}(${payload})${first};
}

const source = (name: string): unknown =>
    ${
        nested
            ? `name.startsWith('/') ? name.slice(1).split('/').reduce<unknown>((value,key) =>
        (value as Readonly<Record<string,unknown>>)[key.replaceAll('~1','/').replaceAll('~0','~')],COMPLETE_ITEM) :
    `
            : ''
    }(COMPLETE_ITEM as Readonly<Record<string, unknown>>)[name];
const expected = Object.fromEntries(READ.map(([name, field]) => [name, source(field)]));

describe('conformité du contrat : ${query.id}', () => {
    it('la fixture complète et typée est acceptée ; la sortie ne porte que les champs lus', () => {
        expect(decodeItem(COMPLETE_ITEM)).toEqual(expected);
    });

    it('un champ non lu modifié, supprimé, ou un champ ajouté, est accepté et absent de la sortie', () => {
        for (const field of UNREAD) {
            expect(decodeItem({ ...COMPLETE_ITEM, [field]: { changed: true } })).toEqual(expected);
            expect(decodeItem(Object.fromEntries(Object.entries(COMPLETE_ITEM).filter(([key]) => key !== field)))).toEqual(expected);
        }
        expect(decodeItem({ ...COMPLETE_ITEM, ${JSON.stringify(added)}: 1 })).toEqual(expected);
    });

${negativeTest}
});
`;
}
