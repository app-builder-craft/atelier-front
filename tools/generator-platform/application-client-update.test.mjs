// Lot 2, commit 11 (T-C1, suite du commit 7c ; v3 V3.9 ligne 11 ; ADR 0111) :
// `update-app` re-rend le client du socle. Contrat retouché (commandes de
// l'entité) et couverture de session ajoutée à la conception → le plan
// AJOUTE leurs dossiers au client, et leur opération est dans la
// configuration de session qui décide du Bearer ; puis une opération retirée
// du contrat → le plan RETIRE son dossier (`removed`). Deux produits fictifs.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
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
import { emfile, injectPipelineFault } from './test-support/pipeline-fault.mjs';
import {
    contractPath,
    sessionCoverage,
} from './test-support/session-client-fixture.mjs';
import {
    addEntityCommands,
    COMMAND_ROLES,
} from './test-support/session-command-fixture.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const quiet = { run: () => undefined };

async function edit(product, domain, change) {
    const uri = contractPath(domain);
    const contract = JSON.parse(
        await readFile(join(product.root, uri), 'utf8')
    );
    const design = JSON.parse(
        await readFile(join(product.root, product.input.designPath), 'utf8')
    );
    change({ contract, session: design.experiences[0].session });
    await writeFile(join(product.root, uri), json(contract));
    await writeFile(join(product.root, product.input.designPath), json(design));
}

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

// Correction après les relecteurs A et B (A-4, B-2 ; ADR 0111 § 4) : une
// erreur d'environnement passagère pendant le rendu du client par
// `update-app` fait échouer le PLAN ; elle ne devient jamais un refus qui
// omettrait ou retirerait (`removed`) une opération. Relancé, le plan ajoute
// les commandes. Placé en premier : la mémoire du pipeline (celle du
// processus) ne connaît pas encore le contrat retouché.
test('ADR 0111 § 4 : update-app sous une panne passagère échoue sans rien retirer, puis ajoute les commandes', async (t) => {
    const domain = 'observatory';
    const fault = injectPipelineFault(t);
    const product = await sessionApp(t, domain);
    const dir = `${socleRoot(product.shell.appName)}/${SOCLE_CLIENT_DIR}`;
    const reportPath = join(product.root, dir, CLIENT_REPORT);
    const before = await readFile(reportPath, 'utf8');
    const commands = COMMAND_ROLES.map((role) => `${domain}-${role}`);
    await edit(product, domain, ({ contract, session }) => {
        addEntityCommands(contract, domain);
        session.protected_operations.push(
            ...sessionCoverage(contract, commands)
        );
    });
    fault.once(emfile);
    await assert.rejects(
        planApplicationUpdate({
            workspaceRoot: TOOLS_ROOT,
            targetRoot: product.root,
        }),
        (error) => error?.code === 'EMFILE',
        'update-app : la panne fait échouer le plan, sans refus nommé'
    );
    assert.equal(fault.armed, false, 'panne consommée par le pipeline');
    assert.equal(await readFile(reportPath, 'utf8'), before, 'socle inchangé');
    const added = await update(product);
    for (const id of commands) {
        const changes = changed(added, `${dir}/${id}/`);
        assert.ok(changes.length > 0, id);
        assert.ok(
            changes.every((change) => change === 'added'),
            id
        );
    }
    assert.deepEqual(
        changed(added, `${dir}/`).filter((change) => change === 'removed'),
        []
    );
    const after = JSON.parse(await readFile(reportPath, 'utf8'));
    assert.equal(after.rendered, JSON.parse(before).rendered + 5);
    assert.ok(
        after.operations.every((entry) => !/EMFILE/.test(entry.reason ?? ''))
    );
});

test('T-C1 : update-app ajoute au client les commandes du contrat retouché, sous leur Bearer, puis retire une opération retirée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const product = await sessionApp(t, domain);
        const app = product.shell.appName;
        const dir = `${socleRoot(app)}/${SOCLE_CLIENT_DIR}`;
        const report = async () =>
            JSON.parse(
                await readFile(join(product.root, dir, CLIENT_REPORT), 'utf8')
            );
        const before = await report();
        assert.ok(before.rendered > 0, domain);
        const commands = COMMAND_ROLES.map((role) => `${domain}-${role}`);
        for (const id of commands)
            assert.equal(await pathExists(join(product.root, dir, id)), false);
        // L'auteur retouche le contrat et couvre les commandes par la session.
        await edit(product, domain, ({ contract, session }) => {
            addEntityCommands(contract, domain);
            session.protected_operations.push(
                ...sessionCoverage(contract, commands)
            );
        });
        const added = await update(product);
        for (const id of commands) {
            const changes = changed(added, `${dir}/${id}/`);
            assert.ok(changes.length > 0, `${domain} ${id}`);
            assert.ok(
                changes.every((change) => change === 'added'),
                `${domain} ${id}`
            );
        }
        assert.deepEqual(changed(added, `${dir}/${CLIENT_REPORT}`), [
            'replaced',
        ]);
        const after = await report();
        assert.equal(after.contract_operations, before.contract_operations + 5);
        assert.equal(after.rendered, before.rendered + 5, domain);
        // Le Bearer : chaque commande rendue est une opération protégée de la
        // configuration de session (méthode et gabarit), sur son service.
        const store = await readFile(
            join(
                product.root,
                socleRoot(app),
                SOCLE_SESSION_DIR,
                'session.store.ts'
            ),
            'utf8'
        );
        for (const id of commands)
            assert.match(
                store,
                new RegExp(`operation_id: '${id}'`),
                `${domain} ${id}`
            );
        // Opération retirée du contrat (et de la couverture) → `removed`.
        const gone = `${domain}-relocate`;
        await edit(product, domain, ({ contract, session }) => {
            contract.operations = contract.operations.filter(
                (operation) => operation.id !== gone
            );
            session.protected_operations = session.protected_operations.filter(
                (entry) => entry.operation_id !== gone
            );
        });
        const removed = await update(product);
        const changes = changed(removed, `${dir}/${gone}/`);
        assert.ok(changes.length > 0, domain);
        assert.ok(
            changes.every((change) => change === 'removed'),
            domain
        );
        assert.equal(await pathExists(join(product.root, dir, gone)), false);
        assert.equal((await report()).rendered, after.rendered - 1, domain);
    }
});
