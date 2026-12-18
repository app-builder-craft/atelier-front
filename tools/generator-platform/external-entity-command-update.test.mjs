// Lot 2, commit 7c (décision T-C2 du pilote, T-C1 ; avis A-5 du relecteur A) :
// l'ÉVOLUTION d'un produit existant dont le contrat gagne des commandes sur
// une entité. Contrat retouché → la publication de la commande est REFUSÉE
// → `update-app`, puis déclaration de la commande au protocole → la publication est
// ACCEPTÉE. Deux produits fictifs. Le refus est celui de la garde M-2
// (`core/external-action-request.mjs`, appliquée au rendu, avant la garde de
// fraîcheur des sources) : décision du pilote sur la remise du 7c (T-C1,
// option c), il est NOMMÉ (`APP_PAGES_CONTRACT_STALE`) et donne le remède.
// La preuve « `update-app` fait apparaître la commande », sous la couverture
// de session qui décide de son Bearer, est au commit 11 (client sur tout le
// contrat) : `application-client-update.test.mjs`.
import {
    editSessionClientInputs,
    sessionCoverage,
} from './test-support/session-client-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
    planApplicationUpdate,
    publicApplicationUpdatePlan,
} from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import { UPDATE_TOOL } from './core/application-ownership.mjs';
import {
    actionOutputRoot,
    planExternalActionRequest,
    publishExternalActionRequest,
} from './core/external-action-request.mjs';
import {
    hash,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import {
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import {
    addEntityCommands,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

test('T-C1 : contrat retouché, publication refusée APP_PAGES_CONTRACT_STALE (garde M-2), update-app, publication acceptée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const product = await sessionApp(t, domain);
        const app = product.shell.appName;
        const base = `descriptions/session-${domain}`;
        const uri = `${base}/backend.json`;
        // L'auteur retouche le contrat du produit : les commandes de l'entité.
        const contract = addEntityCommands(
            JSON.parse(await readFile(join(product.root, uri), 'utf8')),
            domain
        );
        const document = Buffer.from(json(contract));
        await writeFile(join(product.root, uri), document);
        const definitions = entityCommandDefinitions(
            { contract, document, uri, sha256: hash(document) },
            domain
        );
        const definitionPath = `${base}/actions/${domain}-relocate.json`;
        await mkdir(dirname(join(product.root, definitionPath)), {
            recursive: true,
        });
        await writeFile(
            join(product.root, definitionPath),
            json(definitions.relocate)
        );
        const options = { ...product.base, definitionPath };
        const before = await readManifest(product);
        await assert.rejects(
            planExternalActionRequest(options),
            new RegExp(
                `^Error: external application: APP_PAGES_CONTRACT_STALE ${app} contract ${escape(contract.contract.id)} : backend contract differs from the contract declared by the application pages ; lancer update-app --target-root <racine> --dry-run$`
            )
        );
        assert.deepEqual(await readManifest(product), before);
        // `update-app` : plan relu, puis appliqué ; seul le contrat a changé.
        const update = { workspaceRoot: TOOLS_ROOT, targetRoot: product.root };
        const plan = await planApplicationUpdate(update);
        const [visible] = publicApplicationUpdatePlan(plan).apps;
        assert.equal(visible.app_name, app);
        assert.deepEqual(
            visible.sources.map(({ genre, path, change }) => [
                genre,
                path,
                change,
            ]),
            [['contract', uri, 'modified']]
        );
        await publishApplicationUpdate(
            { ...update, expectedPlanId: plan.plan_id },
            { run: () => undefined }
        );
        const updated = await readManifest(product);
        assert.equal(updated.ownership.publications.at(-1).tool, UPDATE_TOOL);
        // Le contrat est désormais à jour. L’opération protégée reste
        // interdite tant que la session ne la déclare pas explicitement.
        await assert.rejects(
            planExternalActionRequest(options),
            /SESSION_OPERATION_UNDECLARED/
        );
        await editSessionClientInputs(
            product,
            domain,
            ({ contract, protocol }) => {
                protocol.protected_operations.push(
                    ...sessionCoverage(contract, [domain + '-relocate'])
                );
            }
        );
        const covered = await planApplicationUpdate(update);
        await publishApplicationUpdate(
            { ...update, expectedPlanId: covered.plan_id },
            { run: () => undefined }
        );
        // La même publication est ACCEPTÉE, sous la sortie de la commande.
        const accepted = await planExternalActionRequest(options);
        const output = actionOutputRoot(app, `${domain}-relocate`);
        assert.ok(
            accepted.changes.length > 0 &&
                accepted.changes.every(
                    ({ path, change }) =>
                        path.startsWith(`${output}/`) && change === 'added'
                )
        );
        await publishExternalActionRequest(
            { ...options, expectedPlanId: accepted.plan_id },
            { run: () => undefined }
        );
        const record = (await readManifest(product)).ownership.publications.at(
            -1
        );
        assert.equal(record.tool, 'generate:action-request');
        assert.equal(record.plan_id, accepted.plan_id);
    }
});
