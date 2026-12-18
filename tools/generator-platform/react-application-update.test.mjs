// Lot 2, étape D, commit 12 (v3 V3.9 ligne 12 : « update-app sur un produit
// React » ; « contrat retouché → session et client React régénérés ») :
// produit fictif à une appli REACT à session. Le contrat est retouché
// (commandes de l'entité) et la conception couvre ces commandes par sa
// session : le plan d'`update-app` REMPLACE le magasin de session (sa
// configuration rendue change, donc son empreinte) et AJOUTE leurs dossiers au
// client React, sous la décision du Bearer RENDUE ; une opération retirée du
// contrat sort du client (`removed`). Deux domaines.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { CLIENT_REPORT } from './core/application-client.mjs';
import {
    planApplicationUpdate,
    publicApplicationUpdatePlan,
} from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import { pathExists } from './core/external-application-paths.mjs';
import {
    SOCLE_CLIENT_DIR,
    SOCLE_SESSION_DIR,
    socleRoot,
} from './core/socle-names.mjs';
import { TOOLS_ROOT } from './test-support/external-application-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import {
    editSessionClientInputs,
    sessionCoverage,
} from './test-support/session-client-fixture.mjs';
import {
    addEntityCommands,
    COMMAND_ROLES,
} from './test-support/session-command-fixture.mjs';

const clientPath = (report, id) =>
    report.operations.find(
        (entry) => entry.client_id === id && entry.status === 'rendered'
    ).module + '.ts';
const quiet = { run: () => undefined };

async function update(product) {
    const options = { workspaceRoot: TOOLS_ROOT, targetRoot: product.root };
    const plan = await planApplicationUpdate(options);
    const [visible] = publicApplicationUpdatePlan(plan).apps;
    await publishApplicationUpdate(
        { ...options, expectedPlanId: plan.plan_id },
        quiet
    );
    return visible;
}

const changed = (visible, prefix) =>
    visible.files
        .filter(({ path }) => path.startsWith(prefix))
        .map(({ change }) => change);

test('update-app sur un produit React : contrat retouché, session et client React régénérés, puis opération retirée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const product = await sessionApp(t, domain, undefined, 'react-spa');
        const app = product.shell.appName;
        const manifest = JSON.parse(
            await readFile(join(product.root, product.manifestPath), 'utf8')
        );
        assert.equal(manifest.profile, 'react-spa', domain);
        const store = `${socleRoot(app)}/${SOCLE_SESSION_DIR}/session.store.ts`;
        const dir = `${socleRoot(app)}/${SOCLE_CLIENT_DIR}`;
        const report = async () =>
            JSON.parse(
                await readFile(join(product.root, dir, CLIENT_REPORT), 'utf8')
            );
        const before = await report();
        assert.ok(before.rendered > 0, `${domain} : client React vide`);
        const storeBefore = await readFile(join(product.root, store), 'utf8');
        const commands = COMMAND_ROLES.map((role) => `${domain}-${role}`);
        await editSessionClientInputs(
            product,
            domain,
            ({ contract, protocol }) => {
                addEntityCommands(contract, domain);
                protocol.protected_operations.push(
                    ...sessionCoverage(contract, commands)
                );
            }
        );
        const added = await update(product);
        const after = await report();
        assert.deepEqual(
            changed(added, store),
            ['replaced'],
            `${domain} : session React non régénérée`
        );
        const storeAfter = await readFile(join(product.root, store), 'utf8');
        assert.notEqual(storeAfter, storeBefore);
        for (const id of commands) {
            // La configuration est mise en forme par Prettier (guillemets
            // simples) : l'identifiant y est cherché comme chaîne littérale.
            assert.ok(
                !storeAfter.includes(`'${id}'`),
                `${domain} ${id} : encore dans la configuration de session`
            );
            const changes = changed(added, `${dir}/${clientPath(after, id)}`);
            assert.ok(
                changes.length > 0,
                `${domain} ${id} : client React non rendu`
            );
            assert.ok(
                changes.every((change) => change === 'added'),
                `${domain} ${id}`
            );
            const facade = await readFile(
                join(product.root, dir, clientPath(after, id)),
                'utf8'
            );
            assert.ok(facade.includes(`operation_id: '${id}'`));
            assert.match(
                facade,
                /useSyncExternalStore/,
                `${domain} ${id} : façade React`
            );
            assert.doesNotMatch(
                facade,
                /@angular\//,
                `${domain} ${id} : import Angular`
            );
        }
        assert.equal(after.rendered, before.rendered + 5, domain);
        // Opération retirée du contrat (et de la couverture) → `removed`.
        const gone = `${domain}-relocate`;
        await editSessionClientInputs(
            product,
            domain,
            ({ contract, protocol }) => {
                contract.operations = contract.operations.filter(
                    (operation) => operation.id !== gone
                );
                protocol.protected_operations =
                    protocol.protected_operations.filter(
                        (entry) => entry.operation_id !== gone
                    );
            }
        );
        const removed = await update(product);
        const changes = changed(removed, `${dir}/${clientPath(after, gone)}`);
        assert.ok(changes.length > 0, domain);
        assert.ok(
            changes.every((change) => change === 'removed'),
            domain
        );
        assert.equal(
            await pathExists(join(product.root, dir, clientPath(after, gone))),
            false
        );
        assert.deepEqual(changed(removed, store), ['replaced'], domain);
    }
});
