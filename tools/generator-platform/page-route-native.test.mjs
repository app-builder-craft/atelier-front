// Lot 2, commit 10 : preuve NATIVE de la page paramétrée. Un produit
// extérieur à session (deux produits fictifs) reçoit la page à paramètre de
// route ; la fiche, le plan et la composition sont publiés sous plan par les
// outils de l'atelier, puis les cibles natives scellées tournent sur les
// dépendances de l'atelier liées : socle `typecheck` (ngc strict), `lint` et
// `test` (dont la spec de contrat de la composition : fiche, valeur de route
// refusée → `not-found` sans requête), coque `lint` et `build` de production
// (routes ordonnées, `withComponentInputBinding`).
import assert from 'node:assert/strict';
import {
    mkdir,
    readdir,
    readFile,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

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
import {
    hash,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import { nxTarget } from './test-support/native-product.mjs';
import {
    addDetailPage,
    detailPageId,
} from './test-support/session-detail-page.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';

const native = () => ({ run: () => undefined });

async function publishDetailPage(product, domain) {
    const base = `descriptions/session-${domain}`;
    const uri = `${base}/backend.json`;
    const document = await readFile(join(product.root, uri));
    const backend = {
        contract: JSON.parse(document.toString('utf8')),
        document,
        uri,
        sha256: hash(document),
    };
    const definitionPath = `${base}/queries/${domain}-inspect.json`;
    await mkdir(dirname(join(product.root, definitionPath)), {
        recursive: true,
    });
    await writeFile(
        join(product.root, definitionPath),
        `${JSON.stringify(entityReadDefinitions(backend, domain).inspect, null, 2)}\n`
    );
    const read = { ...product.base, definitionPath };
    const readPlan = await planExternalListQuery(read);
    await publishExternalListQuery(
        { ...read, expectedPlanId: readPlan.plan_id },
        native()
    );
    const options = { ...product.base, pageId: detailPageId(domain) };
    for (const [plan, publish] of [
        [planExternalPagePlan, publishExternalPagePlan],
        [planExternalPageComposition, publishExternalPageComposition],
    ]) {
        const planned = await plan(options);
        await publish(
            { ...options, expectedPlanId: planned.plan_id },
            native()
        );
    }
}

// Dépendances de l'atelier liées à la place des seules métadonnées.
async function linkDependencies(root) {
    await rm(join(root, 'node_modules'), { recursive: true, force: true });
    await mkdir(join(root, 'node_modules'));
    for (const entry of await readdir(join(TOOLS_ROOT, 'node_modules')))
        if (!['.cache', '.vite', '.vite-temp', '.nx'].includes(entry))
            await symlink(
                join(TOOLS_ROOT, 'node_modules', entry),
                join(root, 'node_modules', entry)
            );
}

test(
    'page paramétrée : cibles natives du socle et de la coque, deux domaines',
    { timeout: 1_200_000 },
    async (t) => {
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const product = await sessionApp(t, domain, (context) =>
                addDetailPage(context, domain)
            );
            await publishDetailPage(product, domain);
            await linkDependencies(product.root);
            const app = product.shell.appName;
            for (const [project, target] of [
                [`${app}-socle`, 'typecheck'],
                [`${app}-socle`, 'lint'],
                [`${app}-socle`, 'test'],
                [app, 'lint'],
                [app, 'build'],
            ]) {
                const run = await nxTarget(product.root, project, target);
                assert.equal(
                    run.code,
                    0,
                    `${domain} ${project}:${target}\n${run.output.slice(-4000)}`
                );
                if (target === 'test')
                    // Douze cas : deux généraux, dix pour la fiche liée à la
                    // route, dont la valeur de route refusée (`not-found`).
                    assert.match(
                        run.output,
                        /page-composition\.queries\.spec\.ts \(12 tests\)/,
                        domain
                    );
            }
        }
    }
);
