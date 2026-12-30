// Lot 2, étape D, commit 12 (v1 § 4.6 et § 12.14 ligne 8 ; v3 V3.9 ligne 12) :
// preuve NATIVE du socle React de bout en bout, par les commandes de
// l'atelier. Pour chaque domaine : un produit fictif React à session, à TOUTES
// les opérations de l'entité, créé par `create-app` (client sur tout le
// contrat) ; puis, sous plan, les commandes de session de la fixture
// (`generate:action-request`), la lecture « catalogue »
// (`generate:list-query`), le plan et la composition de chaque page qui en a
// (`compile:page-execution-plan`, `generate:page-composition`). Les cibles
// natives scellées tournent ensuite sur les dépendances de l'atelier liées :
// `typecheck` du socle et de l'interface, `lint` des trois projets
// (jsx-a11y-x et React Hooks compris), `test` du socle (specs rendues de la
// session, de conformité du client et des compositions, sous jsdom), et la
// construction de production de la coque.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { CLIENT_REPORT } from './core/application-client.mjs';
import {
    planExternalActionRequest,
    publishExternalActionRequest,
} from './core/external-action-request.mjs';
import {
    planExternalListQuery,
    publishExternalListQuery,
} from './core/external-list-query.mjs';
import {
    planExternalPageComposition,
    publishExternalPageComposition,
} from './core/external-page-composition.mjs';
import {
    planExternalPagePlan,
    publishExternalPagePlan,
} from './core/external-page-plan.mjs';
import { SOCLE_CLIENT_DIR, socleRoot } from './core/socle-names.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import {
    SESSION_FIXTURE_DOMAINS,
    writeExternalActionDefinitions,
    writeExternalQueryDefinition,
} from './test-support/external-session-fixture.mjs';
import { linkDependencies, nxTarget } from './test-support/native-product.mjs';
import { addAllOperations } from './test-support/session-client-fixture.mjs';

// Publication sous plan relu ; le runner ne lance rien (les contrôles
// natifs tournent à la fin, sur les dépendances liées).
async function published(plan, publish, options) {
    const reviewed = await plan(options);
    await publish(
        { ...options, expectedPlanId: reviewed.plan_id },
        { run: () => undefined }
    );
    return reviewed;
}

test(
    'socle React de bout en bout : client, commandes, lecture, compositions ; cibles natives, deux domaines',
    { timeout: 1_800_000 },
    async (t) => {
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const product = await sessionApp(
                t,
                domain,
                (context) => addAllOperations(context, domain),
                'react-spa'
            );
            const app = product.shell.appName;
            const report = JSON.parse(
                await readFile(
                    join(
                        product.root,
                        socleRoot(app),
                        SOCLE_CLIENT_DIR,
                        CLIENT_REPORT
                    ),
                    'utf8'
                )
            );
            const reads = report.operations.filter(
                (entry) => entry.status === 'rendered' && entry.verb === 'read'
            );
            assert.ok(
                reads.length > 0 && report.rendered > reads.length,
                `${domain} : client React sans lecture ni commande`
            );
            const { definitions } = await writeExternalActionDefinitions(
                product.root,
                domain
            );
            for (const definitionPath of Object.values(definitions).sort())
                await published(
                    planExternalActionRequest,
                    publishExternalActionRequest,
                    { ...product.base, definitionPath }
                );
            await published(planExternalListQuery, publishExternalListQuery, {
                ...product.base,
                definitionPath: await writeExternalQueryDefinition(
                    product.root,
                    domain
                ),
            });
            const pages = product.input.design.pages.filter(
                (page) =>
                    page.loads.length > 0 ||
                    page.actions.some((action) => action.kind === 'backend')
            );
            assert.ok(pages.length > 1, `${domain} : pages à plan`);
            for (const page of pages) {
                const options = { ...product.base, pageId: page.id };
                await published(
                    planExternalPagePlan,
                    publishExternalPagePlan,
                    options
                );
                await published(
                    planExternalPageComposition,
                    publishExternalPageComposition,
                    options
                );
            }
            await linkDependencies(product.root);
            for (const [project, target] of [
                [`${app}-socle`, 'typecheck'],
                [`${app}-interface`, 'typecheck'],
                [`${app}-socle`, 'lint'],
                [`${app}-interface`, 'lint'],
                [app, 'lint'],
                [`${app}-socle`, 'test'],
                [app, 'build:production'],
            ]) {
                const run = await nxTarget(product.root, project, target);
                assert.equal(
                    run.code,
                    0,
                    `${domain} ${project}:${target}\n${run.output.slice(-6000)}`
                );
                if (target !== 'test') continue;
                // Specs rendues lancées : conformité de chaque lecture du
                // client, et chaque composition publiée.
                for (const entry of report.operations.filter(
                    (op) => op.status === 'rendered'
                ))
                    assert.match(
                        run.output,
                        new RegExp(
                            `client/${entry.module}\\.contract\\.spec\\.ts`
                        ),
                        `${domain} ${entry.client_id}`
                    );
                for (const page of pages)
                    assert.match(
                        run.output,
                        new RegExp(
                            `pages/${page.id}/composition/src/page-composition\\.(?:contract|queries)\\.spec\\.ts`
                        ),
                        `${domain} composition ${page.id}`
                    );
            }
        }
    }
);
