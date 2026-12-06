// Lot 2, étape D, commit 14 (conception v3 V3.6 point 2) : contrat d'ESPACE
// du produit, garde-fou permanent. Oracles :
// - l'espace rendu par le générateur COURANT, pour chaque jeu de profils, a
//   EXACTEMENT les empreintes enregistrées dans le dépôt
//   (`workspace-contract.json`, écrit par `workspace-contract.mjs --write
//   --lot <lot>`) ; un écart nomme ses fichiers et le lot de l'empreinte ;
// - le rendu jugé est celui d'`update-app` (`renderWorkspaceFiles`) : un
//   fichier d'espace qu'`update-app` refuserait (`UPDATE_REQUIRES_WORKSPACE_
//   CHANGE`) est vu ici ;
// - la comparaison nomme un fichier ajouté, retiré ou changé ; l'écriture
//   exige un nom de lot.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { renderWorkspaceFiles } from './core/application-update.mjs';
import {
    PROFILE_SETS,
    contractDrift,
    readRecordedContract,
    renderWorkspaceContract,
    writeContract,
} from './workspace-contract.mjs';

test("contrat d'espace : le rendu courant a les empreintes enregistrées, avec son lot", async () => {
    const recorded = await readRecordedContract();
    assert.equal(typeof recorded.lot, 'string');
    assert.ok(recorded.lot.trim().length > 0, "contrat d'espace sans lot");
    assert.deepEqual(
        Object.keys(recorded.profiles),
        PROFILE_SETS.map((profiles) => profiles.join('+'))
    );
    const drift = contractDrift(
        recorded.profiles,
        await renderWorkspaceContract()
    );
    assert.deepEqual(
        drift,
        [],
        `espace changé depuis le lot « ${recorded.lot} » : réécrire l'empreinte par « node tools/generator-platform/workspace-contract.mjs --write --lot <lot> » dans le commit qui le change`
    );
});

test("contrat d'espace : le rendu jugé est celui d'update-app ; un fichier d'espace changé est vu", async () => {
    const recorded = await readRecordedContract();
    // Rendu d'update-app, un fichier d'espace changé (comme le ferait un
    // nouveau paquet de coque) : l'écart nomme le fichier, dans chaque jeu.
    const changed = await renderWorkspaceContract(async (workspace) => {
        const files = await renderWorkspaceFiles(workspace);
        return {
            ...files,
            'package.json': files['package.json'].replace('{', '{ '),
        };
    });
    assert.deepEqual(
        contractDrift(recorded.profiles, changed),
        PROFILE_SETS.map(
            (profiles) => `${profiles.join('+')} changé package.json`
        ).sort(),
        "contrat d'espace : fichier changé non vu"
    );
});

test("contrat d'espace : fichier ajouté, retiré ou changé nommé ; jeu de profils retiré nommé", () => {
    const before = {
        a: { 'nx.json': '1', 'package.json': '2' },
        b: { 'nx.json': '1' },
    };
    assert.deepEqual(contractDrift(before, structuredClone(before)), []);
    assert.deepEqual(
        contractDrift(before, {
            a: { 'nx.json': '1', 'package.json': '3', 'x.json': '4' },
        }),
        ['a changé package.json', 'a ajouté x.json', 'b retiré nx.json'],
        "contrat d'espace : écart mal nommé"
    );
});

test("contrat d'espace : l'écriture exige un nom de lot et l'enregistre", async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-contract-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const file = join(root, 'contract.json');
    const render = async () => ({ 'nx.json': '{}\n' });
    for (const lot of [undefined, '', '   '])
        await assert.rejects(
            () => writeContract(lot, file, render),
            /--lot <nom du lot> requis/
        );
    await writeContract('  lot 9  ', file, render);
    const written = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(written.lot, 'lot 9');
    assert.deepEqual(Object.keys(written.profiles), [
        'angular-pwa',
        'react-spa',
        'angular-pwa+react-spa',
    ]);
});
