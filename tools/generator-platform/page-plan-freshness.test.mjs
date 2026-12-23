// Après une évolution (première application réelle, A5) : dire si le plan et la
// composition des autres pages sont à republier, ou que ce n'est pas nécessaire.
// La page lue ici est ouverte à toute personne connectée : son plan et sa
// composition se publient comme ceux de toute page.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { planApplicationUpdate } from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import {
    planExternalPageComposition,
    publishExternalPageComposition,
} from './core/external-page-composition.mjs';
import {
    planExternalPagePlan,
    publishExternalPagePlan,
} from './core/external-page-plan.mjs';
import { pagePlanLines } from './core/page-plan-freshness.mjs';
import { completeTexts } from './test-support/application-update-fixture.mjs';
import { TOOLS_ROOT } from './test-support/external-application-fixture.mjs';
import { queryPage } from './test-support/external-query-page.mjs';
import { addOwnPages } from './test-support/own-pages.mjs';

const quiet = { run: () => undefined };
const code = (plan, pageId) =>
    Object.fromEntries(
        Object.entries(plan.files).filter(([path]) =>
            path.includes(`/${pageId}/composition/src/`)
        )
    );

for (const [profile, domain] of [
    ['angular-pwa', 'observatory'],
    ['react-spa', 'equipment-hire'],
])
    test(`${profile} : plans des autres pages après une évolution`, async (t) => {
        const { product, page, options } = await queryPage(
            t,
            domain,
            ({ design }) => {
                design.pages.find(
                    ({ loads }) => loads.length
                ).access.any_signed_in_user = true;
            },
            { profile }
        );
        const composition = async () => {
            const plan = await planExternalPageComposition(options);
            await publishExternalPageComposition(
                { ...options, expectedPlanId: plan.plan_id },
                quiet
            );
            return code(plan, page.id);
        };
        const before = await composition();
        assert.ok(Object.keys(before).length > 2);
        const designPath = join(product.root, product.input.designPath);
        const evolve = async (edit) => {
            const design = JSON.parse(await readFile(designPath, 'utf8'));
            edit(design);
            await writeFile(designPath, JSON.stringify(design, null, 2) + '\n');
            await completeTexts(product, design);
            const target = {
                workspaceRoot: TOOLS_ROOT,
                targetRoot: product.root,
            };
            const plan = await planApplicationUpdate(target);
            const { pagePlans } = await publishApplicationUpdate(
                { ...target, expectedPlanId: plan.plan_id },
                quiet
            );
            return pagePlans;
        };
        const app = options.appName;
        // Des pages ajoutées ailleurs : même travail pour celle-ci.
        const added = await evolve((design) => addOwnPages(design));
        assert.deepEqual(added, {
            [app]: [{ page_id: page.id, republish: false }],
        });
        assert.deepEqual(pagePlanLines(added), [
            'PLANS_DE_PAGE: RIEN À REPUBLIER (1 plan(s) publié(s), même travail)',
        ]);
        // L'affirmation est vraie : republiés, plan et composition rendent le
        // même code.
        const renewed = await planExternalPagePlan(options);
        await publishExternalPagePlan(
            { ...options, expectedPlanId: renewed.plan_id },
            quiet
        );
        assert.deepEqual(await composition(), before);
        // La page elle-même change : son plan ne convient plus.
        const changed = await evolve((design) => {
            const [load] = design.pages.find(({ id }) => id === page.id).loads;
            load.id += '-bis';
        });
        assert.deepEqual(changed, {
            [app]: [
                {
                    page_id: page.id,
                    republish: true,
                    reason: 'the page changed',
                },
            ],
        });
        assert.deepEqual(pagePlanLines(changed), [
            `PLANS_DE_PAGE: À REPUBLIER ${app} ${page.id} (the page changed) ; compile:page-execution-plan puis generate:page-composition`,
        ]);
    });

test('sans plan publié, aucune ligne ; une lecture impossible est dite', () => {
    assert.deepEqual(pagePlanLines({}), []);
    assert.deepEqual(pagePlanLines({ app: [] }), []);
    assert.deepEqual(pagePlanLines(null), ['PLANS_DE_PAGE: NON VÉRIFIÉS']);
});
