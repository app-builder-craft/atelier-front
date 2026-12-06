#!/usr/bin/env node
// Lot 2, étape D, commit 14 (conception v3 V3.6 point 2) : contrat d'ESPACE
// du produit, garde-fou permanent. L'espace d'un produit de banc est rendu par
// le générateur COURANT, par la fonction même qu'emploie `update-app` pour
// juger un écart (`renderWorkspaceFiles`, hors `bun.lock` et manifeste
// d'espace, que ce rendu ne produit pas), pour chaque jeu de profils ; chaque
// fichier a son empreinte. L'empreinte ENREGISTRÉE vit dans le dépôt
// (`workspace-contract.json`), avec le nom du lot qui l'a changée, et ne
// s'écrit que par cette commande :
//   node tools/generator-platform/workspace-contract.mjs --write --lot "<lot>"
// Sans argument, la commande compare et nomme chaque fichier qui diffère.
// Tout changement d'un fichier d'espace fait donc échouer le test
// `workspace-contract.test.mjs` tant que l'empreinte n'est pas réécrite dans
// le même commit, avec son lot : le changement devient VISIBLE en revue, et
// la règle « le produit réel naît après le dernier lot qui change l'espace »
// devient vérifiable (`UPDATE_REQUIRES_WORKSPACE_CHANGE` sinon).
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { renderWorkspaceFiles } from './core/application-update.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { repositoryRoot as TOOLS_ROOT } from './validate-ir.mjs';

export const CONTRACT_FILE = new URL(
    './workspace-contract.json',
    import.meta.url
);
// Jeux de profils d'un produit : chacun rend son propre espace.
export const PROFILE_SETS = Object.freeze([
    Object.freeze(['angular-pwa']),
    Object.freeze(['react-spa']),
    Object.freeze(['angular-pwa', 'react-spa']),
]);
// Champs du manifeste d'un produit de banc (aucune donnée réelle).
const BENCH_MANIFEST = Object.freeze({
    github_repository: 'fixture-laboratory/native-shells',
    review_owner: 'fixture-reviewer',
    identity: Object.freeze({ prefix: 'ns' }),
});

// Empreintes de l'espace rendu, par jeu de profils puis par chemin.
export async function renderWorkspaceContract(render = renderWorkspaceFiles) {
    const contract = {};
    for (const profiles of PROFILE_SETS) {
        const files = await render({
            toolsRoot: TOOLS_ROOT,
            productRoot: '/produit-de-banc',
            profiles: [...profiles],
            manifest: BENCH_MANIFEST,
        });
        contract[profiles.join('+')] = Object.fromEntries(
            Object.keys(files)
                .sort()
                .map((path) => [path, sha256(files[path])])
        );
    }
    return contract;
}

// Écarts entre l'empreinte enregistrée et le rendu courant : une ligne par
// jeu de profils et par fichier ajouté, retiré ou changé.
export function contractDrift(recorded, current) {
    const drift = [];
    for (const set of [
        ...new Set([...Object.keys(recorded), ...Object.keys(current)]),
    ].sort()) {
        const before = recorded[set] ?? {};
        const after = current[set] ?? {};
        for (const path of [
            ...new Set([...Object.keys(before), ...Object.keys(after)]),
        ].sort()) {
            if (!Object.hasOwn(before, path))
                drift.push(`${set} ajouté ${path}`);
            else if (!Object.hasOwn(after, path))
                drift.push(`${set} retiré ${path}`);
            else if (before[path] !== after[path])
                drift.push(`${set} changé ${path}`);
        }
    }
    return drift;
}

export async function readRecordedContract(file = CONTRACT_FILE) {
    return JSON.parse(await readFile(file, 'utf8'));
}

// Écriture : le nom du lot est OBLIGATOIRE et non vide.
export async function writeContract(lot, file = CONTRACT_FILE, render) {
    if (typeof lot !== 'string' || !lot.trim())
        throw new Error('workspace contract: --lot <nom du lot> requis');
    const document = {
        lot: lot.trim(),
        profiles: await renderWorkspaceContract(render),
    };
    await writeFile(file, `${JSON.stringify(document, null, 4)}\n`);
    return document;
}

async function main(argv) {
    if (argv[0] === '--write') {
        if (argv[1] !== '--lot' || argv.length !== 3)
            throw new Error('usage : --write --lot <nom du lot>');
        const { lot } = await writeContract(argv[2]);
        process.stdout.write(`contrat d'espace écrit (lot : ${lot})\n`);
        return 0;
    }
    if (argv.length) throw new Error('usage : [--write --lot <nom du lot>]');
    const recorded = await readRecordedContract();
    const drift = contractDrift(
        recorded.profiles,
        await renderWorkspaceContract()
    );
    for (const line of drift) process.stdout.write(`ÉCART ${line}\n`);
    process.stdout.write(
        drift.length
            ? `contrat d'espace : ${drift.length} écart(s) depuis le lot « ${recorded.lot} » ; réécrire par --write --lot <nom du lot qui change l'espace>\n`
            : `contrat d'espace : conforme (lot « ${recorded.lot} »)\n`
    );
    return drift.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    process.exitCode = await main(process.argv.slice(2));
