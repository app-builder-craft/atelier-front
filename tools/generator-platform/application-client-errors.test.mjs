// Correction après les relecteurs A et B de l'étape C (A-4, B-2 ; ADR 0111
// § 4) : une erreur qui n'est pas un refus du pipeline fait ÉCHOUER le rendu
// du client (donc `create-app` ou `update-app`), sans rien mémoriser ; la
// commande relancée rend toutes les opérations. Preuve du relecteur B
// rejouée : `EMFILE` injecté une fois dans la lecture du contrat par le
// pipeline faisait passer le client de 13 à 12 opérations sur 14, refus
// mémorisé pour le processus. Fichier à part : la mémoire du pipeline est
// celle du processus, et ces cas doivent la trouver vide pour leur contrat.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { renderApplicationClient } from './core/application-client.mjs';
import { bindSessionProtocols } from './core/session-protocol.mjs';
import { prepareFixture } from './test-support/external-application-fixture.mjs';
import { writeExternalSessionDesign } from './test-support/external-session-fixture.mjs';
import { emfile, injectPipelineFault } from './test-support/pipeline-fault.mjs';
import { addAllOperations } from './test-support/session-client-fixture.mjs';

async function clientCall(t, domain) {
    const fixture = await prepareFixture(t);
    const input = await writeExternalSessionDesign(
        fixture.root,
        domain,
        (context) => addAllOperations(context, domain)
    );
    await bindSessionProtocols(input.design, (path) =>
        readFile(join(fixture.root, path))
    );
    return () =>
        renderApplicationClient({
            productRoot: fixture.root,
            appName: `session-${domain}`,
            design: input.design,
            experienceId: input.experienceId,
            profile: 'angular-pwa',
        });
}

// Seule la page sans champ simple est refusée (même compte que le témoin
// d'`application-client.test.mjs`) : aucune autre opération ne manque.
function assertWhole(report, domain) {
    assert.deepEqual(
        report.operations
            .filter((entry) => entry.status === 'refused')
            .map((entry) => entry.reason),
        [`CLIENT_READ_FIELDS: ${domain}-history has no readable field`],
        `${domain} : client entier après la panne`
    );
    assert.equal(report.rendered, report.contract_operations - 1, domain);
}

test('EMFILE passager dans le pipeline : la commande échoue, rien n’est mémorisé, la suivante rend tout', async (t) => {
    const fault = injectPipelineFault(t);
    const call = await clientCall(t, 'observatory');
    fault.once(emfile);
    await assert.rejects(
        call(),
        (error) => error?.code === 'EMFILE',
        'EMFILE : la commande échoue au lieu d’un refus nommé'
    );
    assert.equal(fault.armed, false, 'panne consommée par le pipeline');
    assertWhole((await call()).report, 'observatory');
});

test('erreur de programmation dans le pipeline : la commande échoue, la suivante rend tout', async (t) => {
    const fault = injectPipelineFault(t);
    const call = await clientCall(t, 'equipment-hire');
    fault.once(() => new TypeError('panne de programmation injectée'));
    await assert.rejects(
        call(),
        (error) =>
            error instanceof TypeError &&
            error.message === 'panne de programmation injectée',
        'TypeError : la commande échoue au lieu d’un refus nommé'
    );
    assert.equal(fault.armed, false, 'panne consommée par le pipeline');
    assertWhole((await call()).report, 'equipment-hire');
});
