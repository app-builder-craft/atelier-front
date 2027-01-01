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
// le même commit, avec son lot : le changement devient VISIBLE en revue. Les
// produits existants le reçoivent par le plan d'espace d'`update-app`.
//
// Décision « 2 B » du propriétaire (2026-12-07, correction 8 de l'étape D,
// PR Dependabot) : le contrat garde la STRUCTURE de l'espace (tout fichier
// rendu, la LISTE des paquets, la table de chacun, les scripts et les autres
// champs), mais plus la VALEUR des versions. Dans un `package.json` rendu, à
// la forme exacte du rendu (`JSON.stringify(…, null, 2)`), la valeur texte
// de chaque entrée des tables de versions (`VERSION_TABLES` : les tables de
// dépendances des paquets de coque, et `overrides`, que le robot de
// réparation de sécurité réécrit) est masquée avant l'empreinte ; toute autre
// forme est jugée à l'octet. Les versions sont enregistrées à part : une
// montée de version seule s'affiche comme INFORMATION (rc 0), une différence
// de structure reste un ÉCART (rc 1). Les versions restent gardées par le
// `check-workspace` du produit (installé = déclaré = manifeste), par
// `sourceToolchain` (installé = verrou de l'atelier), par `bun install
// --frozen-lockfile` en CI, par la qualification des bibliothèques
// (`library-ci-impact.mjs`) et par la politique Dependabot (minimums de
// sécurité des surcharges).
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { renderWorkspaceFiles } from './core/application-update.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { SHELL_PACKAGES } from './renderers/application-workspace-renderer.mjs';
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

// Tables de versions d'un `package.json` rendu : celles des paquets de coque
// (source unique : `SHELL_PACKAGES`), puis les surcharges.
export const VERSION_TABLES = Object.freeze([
    ...Object.keys(SHELL_PACKAGES.common),
    'overrides',
]);
const VERSION_MARK = '<version>';
const renderedJson = (value) => `${JSON.stringify(value, null, 2)}\n`;
const isTable = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

// `package.json` à la forme exacte du rendu, analysé ; sinon `null`.
function renderedPackage(path, content) {
    if (path !== 'package.json' && !path.endsWith('/package.json')) return null;
    let value;
    try {
        value = JSON.parse(content);
    } catch {
        return null;
    }
    return isTable(value) && renderedJson(value) === content ? value : null;
}

// Contenu jugé par l'empreinte : celui du fichier, versions masquées dans un
// `package.json` rendu (noms, tables et tout le reste gardés).
export function workspaceStructure(path, content) {
    const value = renderedPackage(path, content);
    if (!value) return content;
    const structure = { ...value };
    for (const table of VERSION_TABLES)
        if (isTable(value[table]))
            structure[table] = Object.fromEntries(
                Object.entries(value[table]).map(([name, version]) => [
                    name,
                    typeof version === 'string' ? VERSION_MARK : version,
                ])
            );
    return renderedJson(structure);
}

// Versions d'un `package.json` rendu : { table: { paquet: version } }.
export function workspaceVersions(path, content) {
    const value = renderedPackage(path, content);
    const versions = {};
    for (const table of VERSION_TABLES)
        if (value && isTable(value[table]))
            versions[table] = Object.fromEntries(
                Object.entries(value[table]).filter(
                    ([, version]) => typeof version === 'string'
                )
            );
    return versions;
}

// Rendu de l'espace, par jeu de profils : empreintes de structure par
// chemin, et versions du `package.json`.
export async function renderWorkspaceRecord(
    render = renderWorkspaceFiles,
    { includeWeb = true } = {}
) {
    const profiles = {};
    const web = {};
    const versions = {};
    for (const set of PROFILE_SETS) {
        const workspace = {
            toolsRoot: TOOLS_ROOT,
            productRoot: '/produit-de-banc',
            profiles: [...set],
            manifest: BENCH_MANIFEST,
        };
        const files = await render(workspace);
        const key = set.join('+');
        const fingerprints = (entries) =>
            Object.fromEntries(
                Object.keys(entries)
                    .sort()
                    .map((path) => [
                        path,
                        sha256(workspaceStructure(path, entries[path])),
                    ])
            );
        profiles[key] = fingerprints(files);
        if (includeWeb) {
            const nested = fingerprints(
                await render({
                    ...workspace,
                    repositoryRoot: workspace.productRoot,
                    productRoot: workspace.productRoot + '/web',
                })
            );
            // Enregistrer le delta d’empreintes et les retraits, sans dupliquer les fichiers communs.
            web[key] = Object.fromEntries(
                [
                    ...new Set([
                        ...Object.keys(profiles[key]),
                        ...Object.keys(nested),
                    ]),
                ]
                    .filter((path) => nested[path] !== profiles[key][path])
                    .map((path) => [path, nested[path] ?? null])
            );
        }
        versions[key] = workspaceVersions(
            'package.json',
            files['package.json'] ?? ''
        );
    }
    return { profiles, versions, web };
}

// Empreintes de l'espace rendu, par jeu de profils puis par chemin.
export async function renderWorkspaceContract(render = renderWorkspaceFiles) {
    return (await renderWorkspaceRecord(render, { includeWeb: false }))
        .profiles;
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

// Montées de version (information) : un paquet présent des deux côtés, dans
// la même table, dont la version diffère. Un ajout ou un retrait est un écart
// de structure, nommé par `contractDrift`.
export function versionChanges(recorded = {}, current = {}) {
    const lines = [];
    for (const set of Object.keys(current).sort())
        for (const table of VERSION_TABLES)
            for (const name of Object.keys(
                current[set]?.[table] ?? {}
            ).sort()) {
                const before = recorded[set]?.[table]?.[name];
                const after = current[set][table][name];
                if (before !== undefined && before !== after)
                    lines.push(
                        `${set} ${table} ${name} : ${before} → ${after}`
                    );
            }
    return lines;
}

// Comparaison d'un contrat enregistré et d'un rendu : écarts de structure
// (rc 1) et montées de version (information, rc 0).
export function contractReport(recorded, current) {
    const drift = [
        ...contractDrift(recorded.profiles, current.profiles),
        ...contractDrift(recorded.web ?? {}, current.web ?? {}).map(
            (line) => 'web/ ' + line
        ),
    ];
    const information = versionChanges(recorded.versions, current.versions);
    const lines = [
        ...information.map((line) => `INFORMATION version ${line}`),
        ...drift.map((line) => `ÉCART ${line}`),
        drift.length
            ? `contrat d'espace : ${drift.length} écart(s) depuis le lot « ${recorded.lot} » ; réécrire par --write --lot <nom du lot qui change l'espace>`
            : `contrat d'espace : conforme (lot « ${recorded.lot} »)${information.length ? ` ; ${information.length} montée(s) de version, information seulement` : ''}`,
    ];
    return {
        drift,
        information,
        text: `${lines.join('\n')}\n`,
        rc: drift.length ? 1 : 0,
    };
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
        ...(await renderWorkspaceRecord(render)),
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
    const report = contractReport(
        await readRecordedContract(),
        await renderWorkspaceRecord()
    );
    process.stdout.write(report.text);
    return report.rc;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    process.exitCode = await main(process.argv.slice(2));
