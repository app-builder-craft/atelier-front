import assert from 'node:assert/strict';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

import { frameData } from '../proof-support/frame-data.mjs';

export const productRoot = process.cwd();
const fromRoot = (path) => join(productRoot, path);
const manifestOf = (app) => 'apps/' + app + '/' + '__APP_MANIFEST__';
const settingsOf = (app) => 'libs/' + app + '-socle/testing/cadre.json';
export const reportPath = fromRoot('tmp/pages/bilan.json');

export function applications() {
    return readdirSync(fromRoot('apps'), { withFileTypes: true })
        .filter((entry) => !entry.name.startsWith('.'))
        .map((entry) => {
            assert.ok(
                entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name),
                'ENTREE_APPLICATION_INVALIDE'
            );
            const manifest = JSON.parse(
                readFileSync(fromRoot(manifestOf(entry.name)), 'utf8')
            );
            assert.equal(
                manifest.app_name,
                entry.name,
                'MANIFESTE_APPLICATION_INVALIDE'
            );
            return { app: entry.name, profile: manifest.profile };
        });
}

const read = (path) => {
    const absolute = resolve(productRoot, path);
    assert.ok(absolute.startsWith(productRoot + sep), 'FICHIER_HORS_PRODUIT');
    assert.equal(realpathSync(absolute), absolute, 'LIEN_HORS_PRODUIT');
    return JSON.parse(readFileSync(absolute, 'utf8'));
};

const subjects = new Map();
export function readSubject(app, locale) {
    const key = app + '/' + (locale ?? '');
    if (!subjects.has(key)) subjects.set(key, loadSubject(app, locale));
    return subjects.get(key);
}

function loadSubject(app, locale) {
    const manifest = read(manifestOf(app));
    const { session, challenge, links, header } = read(settingsOf(app));
    const designPath = manifest.design_ref.path;
    const design = read(designPath);
    const experience = design.experiences.find(
        ({ id }) => id === manifest.experience_id
    );
    assert.ok(experience, 'EXPERIENCE_ABSENTE ' + app);
    const catalogs = manifest.sources
        .filter(({ genre }) => genre === 'texts')
        .map(({ path }) => read(path));
    const matches = catalogs.filter(({ kind }) => kind === 'message-catalog');
    assert.equal(matches.length, 1, 'CATALOGUE_ABSENT_OU_AMBIGU ' + app);
    const contracts = new Map();
    for (const reference of design.backend_contracts ?? [])
        contracts.set(reference.id, {
            ...reference,
            contract: read(reference.snapshot_uri),
        });
    const react = manifest.profile === 'react-spa';
    const build = fromRoot(
        join('dist/apps', app, ...(react ? [] : ['browser']))
    );
    return frameData({
        app,
        manifest,
        locale,
        react,
        design,
        designPath,
        experience,
        catalog: matches[0],
        contracts,
        session,
        challenge,
        links,
        headers: {
            'content-security-policy': header,
            'cross-origin-opener-policy': 'same-origin',
        },
        build,
    });
}

async function newest(directory, essais = false) {
    const entries = await readdir(directory, {
        withFileTypes: true,
        recursive: true,
    }).catch((error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
    });
    const testDirectory = join(directory, 'essais') + sep;
    let time = 0;
    for (const entry of entries) {
        assert.ok(!entry.isSymbolicLink(), 'LIEN_DANS_SOURCE');
        if (
            entry.isFile() &&
            !(
                essais &&
                entry.name.endsWith('.ts') &&
                (entry.parentPath + sep).startsWith(testDirectory)
            ) &&
            !entry.name.endsWith('.e2e.ts') &&
            !entry.name.endsWith('.exemple.json')
        )
            time = Math.max(
                time,
                (await lstat(join(entry.parentPath, entry.name))).mtimeMs
            );
    }
    return time;
}

export async function assertBuilt(root, { app, build, languages }) {
    const written = Math.max(
        ...(await Promise.all(
            [
                'apps/' + app + '/src',
                'apps/' + app + '/public',
                'libs/' + app + '-socle/src',
                'libs/' + app + '-interface/src',
            ].map((path) =>
                newest(join(root, path), path.endsWith('-interface/src'))
            )
        ))
    );
    for (const { code } of languages) {
        const file = join(build, code, 'index.html');
        const built = await lstat(file).catch((error) => {
            if (error.code === 'ENOENT') return undefined;
            throw error;
        });
        assert.ok(
            built?.isFile() &&
                (await realpath(file)) === file &&
                built.mtimeMs >= written,
            'CONSTRUCTION_ABSENTE_OU_PERIMEE ' +
                app +
                '/' +
                code +
                ' : lancer bun run build'
        );
    }
}

export function playArguments(args) {
    if (!args.length) return 'full';
    if (args.length === 1 && args[0] === '--list') return 'list';
    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (arg === '--headed' || /^(--grep(?:-invert)?=.+|[^-].*)$/.test(arg))
            continue;
        if (
            ['-g', '--grep', '--grep-invert'].includes(arg) &&
            args[index + 1] &&
            !args[index + 1].startsWith('-')
        ) {
            index++;
            continue;
        }
        throw new Error('OPTION_PAGES_INTERDITE ' + arg);
    }
    return 'partial';
}

/** @returns {import('@playwright/test').Project} */
export function projectOf(app) {
    return {
        name: app,
        use: {
            browserName: /** @type {const} */ ('chromium'),
            serviceWorkers: /** @type {const} */ ('block'),
            reducedMotion: /** @type {const} */ ('reduce'),
        },
        testMatch: [
            '**/libs/' + app + '-socle/testing/*.pw.ts',
            '**/libs/' + app + '-interface/src/**/*.e2e.ts',
        ],
    };
}
