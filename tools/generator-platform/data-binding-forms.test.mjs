// Première application réelle (F8, F9, F11) : une page dont les lignes sont
// rangées sous un objet se lie comme une page à plat, et une liaison est jugée
// dès la conception par la règle même du plan de page. Contrats fictifs.
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';

import { validateApplicationDesign } from './core/application-design.mjs';
import { assertQueryOutputBinding } from './core/data-binding-projection.mjs';
import { planExternalPageComposition } from './core/external-page-composition.mjs';
import { ownedAppFile, pagePlanPath } from './core/external-page-plan.mjs';
import { sessionApplication } from './core/external-action-request.mjs';
import { loadJson } from './validate-ir.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';
import {
    ENVELOPED_PAGES,
    envelopedDefinition,
    envelopedPage,
} from './test-support/enveloped-page.mjs';
import {
    compositionFile,
    nullableLabel,
    queryPage,
} from './test-support/external-query-page.mjs';
import { addDetailPage } from './test-support/session-detail-page.mjs';

const TEXT = 'Non renseigné';
const schema = await loadJson(
    new URL('./schemas/application-design.schema.json', import.meta.url)
);

// La lecture compilée de la fixture, sa forme de page remplacée.
const [paged] = await (async () => {
    const data = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    await rm(data.root, { recursive: true, force: true });
    return data.queryModel.queries;
})();
const refusal = (binding, result) => {
    const operation = structuredClone(paged);
    operation.transport.result = { kind: 'page', ...result };
    try {
        assertQueryOutputBinding(
            {
                id: 'rows',
                response_status: 200,
                model_id: 'observatory-item',
                ...binding,
            },
            operation,
            (message) => {
                throw new Error(message);
            }
        );
    } catch (error) {
        return error.message;
    }
    return 'accepted';
};

test('liaison d’une page désignée : le chemin est celui du pointeur, segments décodés', () => {
    const nested = { items_pointer: '/content/rows' };
    assert.equal(
        refusal({ source_path: ['content', 'rows'] }, nested),
        'accepted'
    );
    // Des lignes seules, sans pagination lue.
    assert.equal(
        refusal(
            { source_path: ['content', 'rows'] },
            { ...nested, kind: 'list' }
        ),
        'accepted'
    );
    assert.equal(
        refusal(
            { source_path: ['a/b', 'c~d'] },
            { items_pointer: '/a~1b/c~0d' }
        ),
        'accepted'
    );
    for (const source_path of [
        undefined,
        [],
        ['rows'],
        ['content'],
        ['rows', 'content'],
        ['content', 'rows', 'rows'],
    ])
        assert.equal(
            refusal({ source_path }, nested),
            'rows source path differs from its query primitive; write source_path: ["content","rows"]',
            JSON.stringify(source_path)
        );
});

test('liaison d’une lecture : aucun champ choisi, et le refus dit quoi écrire', () => {
    assert.equal(
        refusal(
            { source_path: ['content', 'rows'], field_names: ['label'] },
            { items_pointer: '/content/rows' }
        ),
        'rows cannot select fields directly from a list response; write field_names: []'
    );
});

// Erreurs de liaison d'une conception retouchée, jugée sans produit ni
// lecture publiée.
async function designErrors(t, domain, edit) {
    const data = await createApplicationSessionFixture({ domain });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const contract = structuredClone(data.contract);
    const design = structuredClone(data.design);
    const own = validateApplicationDesign(
        structuredClone(design),
        schema,
        new Map([[contract.contract.id, { role: 'target', contract }]])
    );
    edit({ contract, design });
    return validateApplicationDesign(
        design,
        schema,
        new Map([[contract.contract.id, { role: 'target', contract }]])
    ).filter((error) => !own.includes(error));
}
// Le résultat de la commande de connexion, lié à sa page.
function bindCommand(design, domain, options) {
    const page = design.pages.find((entry) =>
        entry.actions.some((action) => action.kind === 'backend')
    );
    const action = page.actions.find((entry) => entry.kind === 'backend');
    page.data_bindings.push({
        id: 'outcome',
        operation_ref: structuredClone(action.operation_ref),
        response_status: 200,
        model_id: `${domain}-session-result`,
        field_names: [],
        visible_in_state_ids: [action.success_state_id],
        ...options,
    });
    page.regions[0].elements[0].data_binding_ids.push('outcome');
}
const at = (errors) =>
    errors.map((error) =>
        error.replace(/^\$\.pages\[\d+\]\.data_bindings\[\d+\]/, '@')
    );

test('conception : une page sous enveloppe est admise, à plat ou en liste aussi', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        assert.deepEqual(
            await designErrors(t, domain, envelopedPage(domain, TEXT)),
            [],
            domain
        );
        assert.deepEqual(
            await designErrors(t, domain, nullableLabel(domain, TEXT)),
            [],
            domain
        );
    }
});

test('conception : rien de publiable n’est refusé, fiche et résultat de commande compris', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        // La fiche entière d'une page à paramètre de route (sa conception
        // complète est prouvée par `external-detail-page.test.mjs`).
        const record = await designErrors(t, domain, (input) =>
            addDetailPage(input, domain)
        );
        assert.deepEqual(
            record.filter((error) => error.includes('data_bindings')),
            [],
            `${domain} : fiche`
        );
        // Le résultat entier d'une commande, puis des champs choisis.
        for (const field_names of [[], ['challenge']])
            assert.deepEqual(
                await designErrors(t, domain, ({ design }) =>
                    bindCommand(design, domain, { field_names })
                ),
                [],
                `${domain} : commande ${field_names}`
            );
    }
});

test('conception : la liaison que le plan refuserait est refusée tout de suite', async (t) => {
    const domain = 'observatory';
    const refused = async (binding) =>
        at(await designErrors(t, domain, envelopedPage(domain, TEXT, binding)));
    assert.deepEqual(
        await refused((rows) => (rows.field_names = ['label'])),
        [
            '@: catalogue-rows cannot select fields directly from a list response; write field_names: []',
        ],
        'champ choisi'
    );
    // Un objet traversé n'est ni une liste de lignes ni la fiche entière.
    assert.deepEqual(
        await refused((rows) => {
            rows.source_path = ['content'];
            rows.model_id = `${domain}-sheet`;
        }),
        [
            '@: catalogue-rows source path /content does not reach the rows of a list (items field must resolve to an array model); a read binds its rows, or its whole record without source_path',
        ],
        'objet traversé'
    );
    // Le corps d'un refus du serveur n'est jamais ce que la lecture rend.
    assert.deepEqual(
        await refused((rows) => {
            rows.response_status = 401;
            rows.model_id = `${domain}-unauthenticated`;
            delete rows.source_path;
        }),
        ['@: catalogue-rows response status differs from its query primitive'],
        'réponse d’erreur'
    );
    // Un étage qui peut manquer : la lecture désignée le refuserait aussi.
    const optional = await designErrors(t, domain, (input) => {
        envelopedPage(domain, TEXT)(input);
        input.contract.models
            .find((model) => model.id === `${domain}-answer`)
            .fields.find((field) => field.name === 'content').nullable = true;
    });
    assert.deepEqual(at(optional), [
        '@: catalogue-rows source path /content/rows does not reach the rows of a list (crosses content, not a required object field); a read binds its rows, or its whole record without source_path',
    ]);
});

test('conception : un texte d’absence sur une commande, ou deux producteurs, refusés comme au plan', async (t) => {
    const domain = 'observatory';
    const command = await designErrors(t, domain, ({ design }) =>
        bindCommand(design, domain, { absent_text: TEXT })
    );
    assert.deepEqual(at(command), [
        '@: PAGE_ABSENT_TEXT_INVALID: outcome absent_text applies to read bindings only',
    ]);
    const twice = await designErrors(t, domain, (input) => {
        envelopedPage(domain, TEXT)(input);
        const page = input.design.pages.find((entry) => entry.loads.length);
        page.loads.push({ ...structuredClone(page.loads[0]), id: 'again' });
    });
    assert.deepEqual(at(twice), [
        `@: catalogue-rows has ambiguous producer nodes for ${domain}-api:${domain}-catalogue; application-design must name producer_node_id`,
    ]);
});

// Le témoin complet : conception, lecture publiée, plan, composition.
for (const profile of ['angular-pwa', 'react-spa'])
    test(`page sous enveloppe à champ nullable : du contrat à la page (${profile})`, async (t) => {
        const domains =
            profile === 'angular-pwa'
                ? SESSION_FIXTURE_DOMAINS
                : ['equipment-hire'];
        for (const domain of domains) {
            const { product, page, options } = await queryPage(
                t,
                domain,
                envelopedPage(domain, TEXT),
                { definition: envelopedDefinition(domain), profile }
            );
            const app = await sessionApplication(
                product.root,
                options.appName,
                'fixture'
            );
            const plan = JSON.parse(
                await ownedAppFile(app, pagePlanPath(options.appName, page.id))
            );
            assert.deepEqual(
                plan.output_bindings.map(({ id, output, absent_text }) => [
                    id,
                    output.kind,
                    output.fields,
                    absent_text,
                ]),
                [['catalogue-rows', 'list', ['id', 'label'], TEXT]],
                domain
            );
            const composition = await planExternalPageComposition(options);
            assert.match(
                compositionFile(composition, 'page-composition.ts'),
                /catalogueRows: 'Non renseigné'/,
                domain
            );
            // La réponse d'exemple de la spec publiée porte l'enveloppe.
            const queries = Object.entries(composition.files)
                .filter(([path]) => path.endsWith('.spec.ts'))
                .map(([, text]) => text)
                .join('\n');
            const [outer, inner] = ENVELOPED_PAGES[domain].path;
            assert.match(
                queries.replaceAll(/["'\s]/g, ''),
                new RegExp(`response:\\{${outer}:\\{${inner}:\\[\\{id:`),
                domain
            );
        }
    });
