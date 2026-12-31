#!/usr/bin/env node
// Joue le cadre et la connexion d'une application construite, dans un
// navigateur, avec un faux service tiré de son contrat, et refuse une
// interface cassée (ADR 0118). Lecture seule ; aucun service réel. Un refus
// dit ce qu'une personne ne peut pas faire, puis quoi écrire et où.
// Usage : node tools/check-frame.mjs --target-root <racine> --app <app>
//           [--details]   (motif technique de chaque refus)
import { pathToFileURL } from 'node:url';
import { readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { toolEnv } from './generator-platform/core/atelier-signature.mjs';
import { readOwnedWorkspace } from './generator-platform/core/application-workspace.mjs';
import {
    coqueRoot,
    interfaceRoot,
    socleRoot,
} from './generator-platform/core/socle-names.mjs';
import { frameReport } from './generator-platform/proof-support/frame-report.mjs';
import { frameSubject } from './generator-platform/proof-support/frame-subject.mjs';
import { playFrame } from './generator-platform/proof-support/session-browser-challenge.mjs';
import { repositoryRoot } from './generator-platform/validate-ir.mjs';

const CLI_USAGE = toolEnv('CLI_USAGE');
// Un élément absent se dit vite : la page est servie depuis le disque.
const PATIENCE = 5000;
const LANES = 4;

const fail = (message) => {
    throw Object.assign(new Error(message), { code: CLI_USAGE });
};

export function parseArgs(argv) {
    const options = { details: false };
    const names = {
        '--target-root': 'targetRoot',
        '--repository-root': 'repositoryRoot',
        '--app': 'app',
    };
    const seen = new Set();
    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (seen.has(argument)) fail('Une option ne peut pas être répétée.');
        seen.add(argument);
        if (argument === '--details') options.details = true;
        else if (Object.hasOwn(names, argument)) {
            const value = argv[++index];
            if (!value || value.startsWith('--'))
                fail('Valeur d’option requise.');
            options[names[argument]] = value;
        } else fail('Argument inconnu ou option interdite.');
    }
    if (!options.targetRoot || !options.app)
        fail('--target-root et --app sont requis.');
    return options;
}

const newest = async (root) => {
    const files = await readdir(root, { recursive: true, withFileTypes: true });
    const times = files
        .filter((entry) => entry.isFile())
        .map(
            async (entry) =>
                (await stat(join(entry.parentPath, entry.name))).mtimeMs
        );
    return Math.max(0, ...(await Promise.all(times)));
};

// La construction jouée est celle des sources présentes : sinon le verdict
// porterait sur une autre interface.
export async function assertBuilt(productRoot, { app, build, locale }) {
    const built = await stat(join(build, locale, 'index.html')).catch(
        () => undefined
    );
    const roots = [
        ...[coqueRoot, socleRoot, interfaceRoot].map((of) =>
            join(productRoot, of(app), 'src')
        ),
        join(productRoot, coqueRoot(app), 'public'),
    ];
    const written = Math.max(...(await Promise.all(roots.map(newest))));
    if (!built || built.mtimeMs < written)
        fail(
            `La construction de ${app} ${built ? 'est plus ancienne que ses sources' : 'est absente'} : lancer nx run ${app}:build:production --skipNxCache, puis recommencer.`
        );
}

async function main(argv = process.argv.slice(2)) {
    const {
        targetRoot,
        repositoryRoot: parent,
        app,
        details,
    } = parseArgs(argv);
    const productRoot = resolve(targetRoot);
    await readOwnedWorkspace({
        workspaceRoot: repositoryRoot,
        targetRoot,
        repositoryRoot: parent,
        command: 'check:frame',
    });
    await assertBuilt(productRoot, await frameSubject({ productRoot, app }));
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    try {
        const result = await playFrame(
            browser,
            { productRoot, app },
            { patience: PATIENCE, lanes: LANES }
        );
        const { accepted, text } = frameReport(result, { details });
        process.stdout.write(text);
        process.exitCode = accepted ? 0 : 1;
    } finally {
        await browser.close();
    }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
    main().catch((error) => {
        const known =
            error.code === CLI_USAGE ||
            error.message.startsWith('external application:') ||
            error.message.startsWith('APP_SOURCES_STALE');
        process.stderr.write(
            `${known ? error.message : 'Contrôle impossible ; inspecter le produit localement.'}\n`
        );
        process.exitCode = 1;
    });
