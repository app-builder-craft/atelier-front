// Page de lignes SOUS une enveloppe déclarée dans le modèle lui-même (forme
// d'un service qui enveloppe toutes ses réponses, enveloppe `none` au
// contrat), avec un champ de ligne nullable. Deux domaines fictifs, noms
// différents ; equipment-hire répète le même nom aux deux étages, ce qui
// interdit de confondre l'enveloppe et ses lignes.
import { nullableLabel } from './external-query-page.mjs';

export const ENVELOPED_PAGES = Object.freeze({
    observatory: Object.freeze({
        path: Object.freeze(['content', 'rows']),
        page: Object.freeze({
            currentPage: 'position',
            lastPage: 'last',
            pageSize: 'size',
            totalItems: 'count',
        }),
    }),
    'equipment-hire': Object.freeze({
        path: Object.freeze(['data', 'data']),
        page: Object.freeze({
            currentPage: 'page_number',
            lastPage: 'page_count',
            pageSize: 'page_length',
            totalItems: 'row_count',
        }),
    }),
});

// Crochet `edit` d'une conception extérieure. `absentText` : absent, la
// liaison n'en déclare pas ; `binding` retouche la liaison déclarée.
export const envelopedPage =
    (domain, absentText, binding) =>
    ({ contract, design }) => {
        nullableLabel(domain, absentText)({ contract, design });
        const { path, page } = ENVELOPED_PAGES[domain];
        const operation = contract.operations.find(
            (entry) => entry.id === `${domain}-catalogue`
        );
        const success = operation.responses.find(
            (entry) => entry.outcome === 'success'
        );
        const base = contract.models.find(
            (entry) => entry.id === `${domain}-item`
        );
        const field = (name, type) => ({
            ...structuredClone(base.fields[0]),
            name,
            type,
        });
        const model = (name, fields) => ({
            ...structuredClone(base),
            id: `${domain}-${name}`,
            fields,
        });
        const primitive = (name) => ({ kind: 'primitive', name });
        contract.models.push(
            model('answer', [
                field('refused', primitive('boolean')),
                field('comment', primitive('string')),
                field(path[0], { kind: 'model', model_id: `${domain}-sheet` }),
            ]),
            model('sheet', [
                field(path[1], {
                    kind: 'array',
                    items: { kind: 'model', model_id: `${domain}-item` },
                }),
                ...Object.values(page).map((name) =>
                    field(name, primitive('integer'))
                ),
            ])
        );
        success.body.model_id = `${domain}-answer`;
        success.body.envelope = { kind: 'none' };
        const rows = design.pages
            .flatMap((entry) => entry.data_bindings)
            .find((entry) => entry.id === 'catalogue-rows');
        Object.assign(rows, {
            model_id: `${domain}-item`,
            source_path: [...path],
        });
        binding?.(rows);
    };

// La lecture publiée de cette page : pagination DÉSIGNÉE par pointeurs.
export const envelopedDefinition = (domain) => (definition) => {
    const { path, page } = ENVELOPED_PAGES[domain];
    definition.operations[0].result = {
        kind: 'page',
        items_pointer: `/${path.join('/')}`,
        page_pointers: Object.fromEntries(
            Object.entries(page).map(([name, field]) => [
                name,
                `/${path[0]}/${field}`,
            ])
        ),
    };
};
