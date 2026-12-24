#!/usr/bin/env node
/**
 * Dit si un diff touche à ce qu'établit `check:publication-durability`, donc
 * si la CI doit demander une machine Mac pour la rejouer.
 *
 * Les entrées ne sont écrites nulle part : elles partent des fichiers que
 * lance le script de package.json, puis de tout chemin cité entre guillemets
 * par ces fichiers (import, réexport, donnée lue, processus enfant). C'est une
 * sur-approximation voulue : un chemin cité mais absent compte aussi, pour que
 * la suppression d'un module reste un impact. Un fichier de racine que rien ne
 * classe (versions, verrou, configuration) est un impact.
 *
 * Toute erreur fait échouer l'étape, sans rien écrire sur la sortie standard.
 *
 * Usage : node tools/publication-ci-impact.mjs --base <référence Git>
 */

import { readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    changedPathsSince,
    isRootConfiguration,
} from './library-ci-impact.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROOF = 'check:publication-durability';
// Ce qui lance la preuve et ce qui décide de la lancer.
const MECHANISM = [
    '.github/workflows/ci.yml',
    'tools/library-ci-impact.mjs',
    'tools/publication-ci-impact.mjs',
    'tools/publication-ci-impact.test.mjs',
];
const CITED_PATH = /(['"])([^'"\s]+\.\w+)\1/g;

const isFile = (path) =>
    statSync(path, { throwIfNoEntry: false })?.isFile() === true;

/** Chemins, relatifs à `root`, dont dépend la preuve de durabilité. */
export function durabilityInputs(root = ROOT) {
    const { scripts } = JSON.parse(
        readFileSync(join(root, 'package.json'), 'utf8')
    );
    const entrypoints = (scripts?.[PROOF] ?? '')
        .split(/\s+/)
        .filter((token) => token.includes('/'));
    if (
        entrypoints.length === 0 ||
        !entrypoints.every((path) => isFile(join(root, path)))
    )
        throw new Error(
            `package.json › ${PROOF} : fichiers de la preuve introuvables, son impact ne peut pas être calculé`
        );
    const inputs = new Set();
    const pending = [...entrypoints];
    while (pending.length > 0) {
        const path = pending.pop();
        if (inputs.has(path)) continue;
        inputs.add(path);
        if (!/\.[cm]?js$/.test(path) || !isFile(join(root, path))) continue;
        const source = readFileSync(join(root, path), 'utf8');
        for (const [, , cited] of source.matchAll(CITED_PATH))
            pending.push(posix.join(posix.dirname(path), cited), cited);
    }
    return new Set([...inputs, ...MECHANISM]);
}

/** Chemins modifiés qui exigent la preuve ; vide si aucun. */
export function durabilityReasons(changedPaths, inputs = durabilityInputs()) {
    return [...new Set(changedPaths)]
        .filter((path) => inputs.has(path) || isRootConfiguration(path))
        .sort();
}

function main() {
    const [option, base, ...extra] = process.argv.slice(2);
    if (option !== '--base' || !base || extra.length)
        throw new Error(
            'Usage : node tools/publication-ci-impact.mjs --base <référence Git>'
        );
    const changedPaths = changedPathsSince(base);
    const reasons = durabilityReasons(changedPaths);
    console.error(
        reasons.length
            ? `[publication:impact] preuve de durabilité requise : ${JSON.stringify(reasons)}`
            : `[publication:impact] preuve de durabilité non concernée (${changedPaths.length} chemin(s) modifié(s))`
    );
    console.log(`durability=${reasons.length > 0}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
