import assert from 'node:assert/strict';
import {
    mkdir,
    readFile,
    readdir,
    rename,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';

import { planExternalApplicationShell } from '../core/application-workspace.mjs';
import { filesUnder } from '../core/application-transaction.mjs';
import { canonicalizeGeneratedFiles } from '../core/canonicalize-generated.mjs';
import { renderAngularPwaShell } from '../renderers/angular-pwa-shell-renderer.mjs';
import { renderReactSpaShell } from '../renderers/react-spa-shell-renderer.mjs';
import {
    renderApplicationWorkspace,
    workspacePluginConsumers,
} from '../renderers/application-workspace-renderer.mjs';
import {
    baselineRenderer,
    fixtureParent,
    writeExternalDesign,
    TOOLS_ROOT,
    hash,
    shellFixture,
} from './external-application-fixture.mjs';
import { FIXTURE_PREFIX } from './application-design-fixture.mjs';
import { boundExternalDesign } from './bound-external-design.mjs';
import { lot2SourcesDelta, nx24ShellDelta } from './nx24-shell-delta.mjs';
import { wireShellTheme } from '../renderers/shell-theme-wiring.mjs';
import { SIGNATURE_FILES, SIGNATURE } from '../core/atelier-signature.mjs';

// Le renderer historique range ses métadonnées sous SA signature, lue dans sa
// sortie (son unique manifeste d'appli), comme son préfixe implicite. Avant le
// delta Nx24, ce dossier est renommé vers la signature courante (lot MARQUE,
// commit 4) : chemins et entrées du manifeste, puis empreinte de l'arbre. Le
// renommage ne touche aucun contenu : un fichier qui citerait l'ancien dossier
// fait échouer l'oracle.
async function withCurrentSignature(files) {
    const manifests = Object.keys(files).filter((path) =>
        /^\.[a-z][a-z0-9-]*\/app-manifest\.json$/.test(path)
    );
    assert.equal(manifests.length, 1, 'manifeste historique introuvable');
    const from = manifests[0].split('/')[0];
    const rename = (path) =>
        path.startsWith(`${from}/`)
            ? `${SIGNATURE.dir}${path.slice(from.length)}`
            : path;
    const renamed = Object.fromEntries(
        Object.entries(files).map(([path, content]) => [rename(path), content])
    );
    const manifestPath = rename(manifests[0]);
    for (const [path, content] of Object.entries(renamed))
        if (path !== manifestPath)
            assert.ok(!content.includes(`${from}/`), `${path} cite ${from}/`);
    const manifest = JSON.parse(renamed[manifestPath]);
    for (const entry of manifest.generated_files)
        entry.path = rename(entry.path);
    manifest.tree_sha256 = hash(
        manifest.generated_files
            .map((entry) => `${entry.path}\0${entry.sha256}`)
            .join('\0')
    );
    return {
        ...renamed,
        ...(await canonicalizeGeneratedFiles({
            [manifestPath]: JSON.stringify(manifest, null, 2),
        })),
    };
}

test('T13 : configurations strictes et compilation/test/lint natifs locaux des deux cibles', async (t) => {
    for (const profile of ['angular-pwa', 'react-spa']) {
        const fixture = await shellFixture(t, profile);
        const plan = await planExternalApplicationShell(fixture.shell);
        // Lot 2 : fichiers de la coque, relatifs à elle.
        const coque = filesUnder(plan.files, `apps/${plan.app_name}`);
        const project = JSON.parse(coque['project.json']);
        const nx = JSON.parse(fixture.plan.files['nx.json']);
        assert.equal(project.targets.lint.executor, undefined);
        assert.deepEqual(project.targets.lint.options, {
            config: 'eslint.config.mjs',
            'max-warnings': 0,
        });
        assert.deepEqual(nx.targetDefaults.lint, {
            cache: false,
            options: { 'max-warnings': 0 },
        });
        assert.equal(nx.targetDefaults.typecheck.cache, false);
        const plugins = Object.fromEntries(
            nx.plugins.map((p) => [p.plugin, p.options])
        );
        assert.deepEqual(plugins['@nx/eslint/plugin'], { targetName: 'lint' });
        if (profile === 'angular-pwa') {
            assert.equal(
                project.targets.test.executor,
                '@angular/build:unit-test'
            );
        } else {
            assert.deepEqual(plugins['@nx/js/typescript'], {
                typecheck: { targetName: 'typecheck' },
            });
            assert.deepEqual(plugins['@nx/vitest'], {
                testTargetName: 'test',
                testMode: 'run',
            });
            assert.ok(Object.hasOwn(plugins, '@nx/vite/plugin'));
            // Le catalogue de la fixture fixe les langues attendues, indépendamment
            // des cibles rendues. Chaque bundle doit conserver la commande Vite.
            const catalog = JSON.parse(
                await readFile(
                    join(fixture.root, fixture.input.design.texts.catalog_uri),
                    'utf8'
                )
            );
            const locales = [catalog.source_locale, ...catalog.target_locales];
            const bundles = locales.map((locale) => `bundle-${locale}`);
            const production = {
                defaultConfiguration: 'production',
                configurations: { production: { mode: 'production' } },
            };
            assert.deepEqual(project.targets.build, {
                executor: 'nx:run-commands',
                cache: false,
                ...production,
                dependsOn: ['^build', 'typecheck', '^typecheck', ...bundles],
                options: { command: 'node -e "void 0"', forwardAllArgs: false },
            });
            assert.deepEqual(
                Object.keys(project.targets)
                    .filter((name) => name.startsWith('bundle-'))
                    .sort(),
                [...bundles].sort()
            );
            for (const locale of locales) {
                assert.deepEqual(project.targets[`bundle-${locale}`], {
                    executor: 'nx:run-commands',
                    cache: false,
                    ...production,
                    options: {
                        cwd: `apps/${plan.app_name}`,
                        command: 'vite build --config vite.config.mts',
                        env: { VITE_LOCALE: locale },
                        forwardAllArgs: false,
                    },
                });
            }
            assert.deepEqual(project.targets.test, {
                options: { config: 'vite.config.mts', watch: false },
            });
            assert.deepEqual(project.targets['serve-static'].readyWhen, {
                signal: true,
            });
            assert.deepEqual(project.targets['serve-static'].dependsOn, [
                'build',
            ]);
        }
        assert.ok(
            !JSON.stringify(project).includes('tools/generator-platform')
        );
        assert.doesNotMatch(
            coque[profile === 'angular-pwa' ? 'src/main.ts' : 'src/main.tsx'],
            /console\./
        );
    }
});

test('T13 : seuls les plugins natifs réellement déclarés sont des consommateurs', () => {
    const declared = {
        '@nx/eslint': '24.0.2',
        '@nx/js': '24.0.2',
        foreign: '1.0.0',
    };
    assert.deepEqual(
        [
            ...workspacePluginConsumers(
                ['@nx/eslint/plugin', { plugin: '@nx/js/typescript' }],
                declared
            ),
        ],
        ['@nx/eslint', '@nx/js']
    );
    assert.equal(workspacePluginConsumers([], declared).has('foreign'), false);
    for (const plugin of [
        '@nx/vite/plugin',
        '../foreign',
        '/foreign',
        '@nx/js/../../foreign',
        '',
        null,
    ]) {
        assert.throws(
            () => workspacePluginConsumers([{ plugin }], declared),
            /Plugin/
        );
    }
});

async function lot3ThemeDelta(profile, options, original) {
    const files = { ...original, 'src/styles.scss': 'body { margin: 0; }\n' };
    const index = profile === 'angular-pwa' ? 'src/index.html' : 'index.html';
    files[index] = files[index].replace(
        /^ *<meta name="theme-color"[^>]*>\n/m,
        ''
    );
    wireShellTheme(files, { ...options, profile, externalWorkspace: false });
    if (profile === 'react-spa') {
        const anchor = '        reportCompressedSize: true,\n';
        const vite = files['vite.config.mts'];
        assert.equal(vite.split(anchor).length, 2);
        // Delta du lot 3 : garder light-dark() sous le contrôle de color-scheme,
        // sans l’abaissement vers la seule préférence système par Lightning CSS.
        files['vite.config.mts'] = vite.replace(
            anchor,
            anchor +
                '        // Le navigateur doit résoudre light-dark() selon le schéma du socle.\n' +
                '        cssTarget: false,\n'
        );
    }
    const changed = Object.fromEntries(
        Object.entries(files).filter(
            ([path, content]) => original[path] !== content
        )
    );
    const allowed =
        profile === 'angular-pwa'
            ? [
                  'project.json',
                  'public/manifest.webmanifest',
                  'src/app/app.config.ts',
                  'src/index.html',
              ]
            : ['index.html', 'src/main.tsx', 'vite.config.mts'];
    assert.deepEqual(
        Object.keys(changed).sort(),
        [
            ...allowed,
            'src/styles.scss',
            'src/theme/color-scheme.ts',
            'src/theme/theme.ts',
        ].sort()
    );
    Object.assign(files, await canonicalizeGeneratedFiles(changed));
    const manifestPath = SIGNATURE_FILES.appManifest;
    const manifest = JSON.parse(files[manifestPath]);
    manifest.generated_files = [
        ...new Set([
            ...manifest.generated_files.map(({ path }) => path),
            ...Object.keys(changed),
        ]),
    ]
        .sort()
        .map((path) => ({
            path,
            bytes: Buffer.byteLength(files[path]),
            sha256: hash(files[path]),
        }));
    manifest.tree_sha256 = hash(
        manifest.generated_files
            .map(({ path, sha256 }) => path + '\0' + sha256)
            .join('\0')
    );
    Object.assign(
        files,
        await canonicalizeGeneratedFiles({
            [manifestPath]: JSON.stringify(manifest, null, 2),
        })
    );
    return files;
}

// L'ancien système de bibliothèques livrait sa liste dans chaque application.
// Une application déclare maintenant ses bibliothèques dans package.json.
function withoutLibraryList(files) {
    const list = Object.keys(files).filter((path) =>
        path.endsWith('/libraries.json')
    );
    assert.equal(list.length, 1, 'liste historique des bibliothèques');
    const { [list[0]]: _removed, ...kept } = files;
    const manifest = JSON.parse(kept[SIGNATURE_FILES.appManifest]);
    manifest.generated_files = manifest.generated_files.filter(
        ({ path }) => path !== list[0]
    );
    kept[SIGNATURE_FILES.appManifest] = JSON.stringify(manifest, null, 2);
    return kept;
}

test('T16 : référence historique exhaustive et deltas qualifiés', async (t) => {
    const fixture = await shellFixture(t);
    for (const profile of ['angular-pwa', 'react-spa']) {
        const reference = await baselineRenderer(profile);
        const fn =
            profile === 'angular-pwa'
                ? 'renderAngularPwaShell'
                : 'renderReactSpaShell';
        const render =
            profile === 'angular-pwa'
                ? renderAngularPwaShell
                : renderReactSpaShell;
        const options = {
            design: fixture.input.design,
            experienceId: fixture.input.experienceId,
            appName: 'historical-shell',
            designPath: fixture.input.designPath,
            designSha256: hash(
                await readFile(join(fixture.root, fixture.input.designPath))
            ),
        };
        const historical = await withCurrentSignature(
            (await reference[fn](options)).files
        );
        // Le renderer historique a un préfixe implicite, lu dans sa sortie :
        // rendu au même préfixe, le renderer actuel n'en diffère que du delta
        // Nx24.
        const access =
            historical[
                profile === 'angular-pwa'
                    ? 'src/app/access.guard.ts'
                    : 'src/app/access-policy.tsx'
            ];
        const implicit = /window\.__([a-z][a-z0-9]{1,5})AppAccessContext/.exec(
            access ?? ''
        );
        assert.ok(implicit, `${profile} : préfixe historique introuvable`);
        options.prefix = implicit[1];
        const actual = (await render(options)).files;
        // Red witness: unmodified historical bytes must reject the migrated renderer.
        assert.throws(() => assert.deepEqual(actual, historical), {
            code: 'ERR_ASSERTION',
        });
        // Deltas qualifiés : Nx24, sources du lot 2 et charte du lot 3.
        const expected = await lot3ThemeDelta(
            profile,
            options,
            await lot2SourcesDelta(
                await nx24ShellDelta(profile, withoutLibraryList(historical))
            )
        );
        assert.deepEqual(actual, expected);
        assert.deepEqual(
            (await render({ ...options, externalWorkspace: false })).files,
            expected
        );
        for (const mutant of await missingNx24Elements(profile, expected)) {
            assert.throws(() => assert.deepEqual(actual, mutant), {
                code: 'ERR_ASSERTION',
            });
        }
        const main = profile === 'angular-pwa' ? 'src/main.ts' : 'src/main.tsx';
        assert.throws(
            () =>
                assert.deepEqual(
                    { ...actual, [main]: actual[main] + '\n' },
                    expected
                ),
            { code: 'ERR_ASSERTION' }
        );
    }
});

// L'archive d'origine (empreinte de manifeste ci-dessous) comptait six paires ;
// les trois paires d'applications retirées de l'atelier en ont été ôtées. Les
// trois paires restantes gardent leurs octets et leurs empreintes propres.
test('T16 : le même delta égale les trois sorties natives Nx 24.0.2 archivées', async () => {
    const fixture = JSON.parse(
        await readFile(
            new URL('./fixtures/nx24-shell-migrations.json', import.meta.url),
            'utf8'
        )
    );
    assert.equal(fixture.nx_version, '24.0.2');
    assert.equal(
        fixture.base_commit,
        '2afa2d7792f6189f01aefa98286c6bc47ccc702f'
    );
    assert.equal(
        fixture.archive_manifest_sha256,
        'c87f922b0a825776738829592e105d4332fb576e691604be88b789868ad9167c'
    );
    assert.equal(fixture.pairs.length, 3);
    for (const pair of fixture.pairs) {
        assert.equal(hash(pair.before), pair.before_sha256);
        assert.equal(hash(pair.after), pair.after_sha256);
        const path = basename(pair.path);
        const result = await nx24ShellDelta(pair.profile, {
            [path]: pair.before,
        });
        assert.equal(result[path], pair.after, pair.path);
    }
});

async function missingNx24Elements(profile, files) {
    const mutants = [];
    if (profile === 'angular-pwa') {
        for (const key of ['serve', 'serve-static', 'dependsOn', 'tags']) {
            let project = JSON.parse(files['project.json']);
            if (key === 'dependsOn')
                delete project.targets['serve-static'].dependsOn;
            else if (key === 'tags') {
                const { i18n, tags, targets, ...rest } = project;
                project = { ...rest, tags, i18n, targets };
            } else delete project.targets[key].readyWhen;
            mutants.push({
                ...files,
                ...(await canonicalizeGeneratedFiles({
                    'project.json': JSON.stringify(project, null, 2),
                })),
            });
        }
    } else {
        for (const removed of [
            "import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';\n",
            ', nxReadySignal()',
        ]) {
            assert.ok(files['vite.config.mts'].includes(removed));
            mutants.push({
                ...files,
                'vite.config.mts': files['vite.config.mts'].replace(
                    removed,
                    ''
                ),
            });
        }
    }
    for (const mutant of mutants)
        assert.notDeepEqual(mutant, files, 'Mutant sans effet');
    return mutants;
}

// Exercise the real installed Nx/Vite commands, not an executor stub. This is a
// disposable native test fixture, not a qualified external installation.
test(
    'T13 : le build React natif refuse sa configuration absente et repart après restauration',
    { timeout: 55_000 },
    async (t) => {
        const root = join(await fixtureParent(t), 'native');
        await mkdir(root);
        const input = await writeExternalDesign(root);
        const appName = 'native-react';
        const source = JSON.parse(
            await readFile(join(TOOLS_ROOT, 'package.json'))
        );
        const packages = Object.fromEntries(
            ['dependencies', 'devDependencies'].flatMap((group) =>
                Object.entries(source[group] ?? {}).map(([name, version]) => [
                    name,
                    { group, version },
                ])
            )
        );
        const workspace = await renderApplicationWorkspace({
            profiles: ['react-spa'],
            packages,
            packageManager: source.packageManager,
            engines: source.engines,
            githubRepository: 'fixture-laboratory/native-shells',
            reviewOwner: 'fixture-reviewer',
        });
        const { design } = await boundExternalDesign(
            input.design,
            'observatory',
            appName
        );
        const shell = await renderReactSpaShell({
            design,
            experienceId: input.experienceId,
            appName,
            designPath: input.designPath,
            designSha256: hash(await readFile(join(root, input.designPath))),
            externalWorkspace: true,
            // Préfixe que la préparation propose pour ce dépôt fictif.
            prefix: FIXTURE_PREFIX,
        });
        // Lot 2 : la coque extérieure est rendue sur ses trois racines,
        // chemins relatifs au produit ; la construction de la coque paquette
        // l'interface (alias, `resolve.tsconfigPaths`) après la vérification
        // de types des bibliothèques (`^typecheck`).
        const files = {
            ...workspace,
            'bun.lock': await readFile(join(TOOLS_ROOT, 'bun.lock')),
            ...shell.files,
            ...shell.seeds,
        };
        for (const [path, content] of Object.entries(files)) {
            await mkdir(dirname(join(root, path)), { recursive: true });
            await writeFile(join(root, path), content);
        }
        // Own the directory in which Vite writes .vite-temp. Package payloads are
        // read through links; caches never alias the installed source directory.
        await mkdir(join(root, 'node_modules'));
        for (const entry of await readdir(join(TOOLS_ROOT, 'node_modules'))) {
            if (['.cache', '.vite', '.vite-temp', '.nx'].includes(entry))
                continue;
            await symlink(
                join(TOOLS_ROOT, 'node_modules', entry),
                join(root, 'node_modules', entry)
            );
        }
        const nxPackage = JSON.parse(
            await readFile(join(root, 'node_modules/nx/package.json'))
        );
        const nx = join(root, 'node_modules/nx', nxPackage.bin.nx);
        const env = {
            PATH: [
                dirname(process.execPath),
                join(root, 'node_modules/.bin'),
                '/usr/bin',
                '/bin',
            ].join(':'),
            HOME: root,
            TMPDIR: root,
            CI: 'true',
            NX_DAEMON: 'false',
            NX_NO_CLOUD: 'true',
            NX_ISOLATE_PLUGINS: 'false',
            NX_WORKSPACE_DATA_DIRECTORY: join(root, '.nx/workspace-data'),
            NX_CACHE_DIRECTORY: join(root, '.nx/cache'),
        };
        const { default: native } = await import('nx/src/native');
        assert.equal(typeof native.killProcessTreeGraceful, 'function');
        const build = async (phase) => {
            t.signal.throwIfAborted();
            let child;
            let cleanup;
            const stop = () => {
                if (!child?.pid || cleanup) return;
                cleanup = native.killProcessTreeGraceful(
                    child.pid,
                    'SIGTERM',
                    1_000
                );
                cleanup.catch(() => undefined);
            };
            try {
                const result = await new Promise((resolve) => {
                    child = execFile(
                        process.execPath,
                        [
                            nx,
                            'run',
                            `${appName}:build:production`,
                            '--skipNxCache',
                            '--outputStyle=stream',
                        ],
                        {
                            cwd: root,
                            env,
                            encoding: 'utf8',
                            maxBuffer: 1024 * 1024,
                        },
                        (error, stdout, stderr) =>
                            resolve({
                                error:
                                    error && typeof error.code !== 'number'
                                        ? error
                                        : undefined,
                                status: error ? error.code : 0,
                                signal: error?.signal ?? null,
                                stdout,
                                stderr,
                            })
                    );
                    t.signal.addEventListener('abort', stop, { once: true });
                });
                await cleanup;
                assert.equal(
                    result.error,
                    undefined,
                    `${phase}: native child must finish`
                );
                assert.equal(result.signal, null);
                t.diagnostic(`${phase}: exit=${result.status}`);
                return result;
            } finally {
                t.signal.removeEventListener('abort', stop);
                await cleanup;
            }
        };
        const before = await build('before');
        assert.equal(before.status, 0, before.stdout + before.stderr);
        const index = join(root, 'dist/apps', appName, 'fr/index.html');
        assert.match(await readFile(index, 'utf8'), /<html/);
        const config = join(root, 'apps', appName, 'vite.config.mts');
        const original = await readFile(config);
        const displaced = join(root, 'displaced-vite-config');
        await rename(config, displaced);
        let missing;
        try {
            missing = await build('missing-vite-config');
        } finally {
            await rename(displaced, config);
        }
        assert.deepEqual(await readFile(config), original);
        const restored = await build('restored');
        assert.equal(restored.status, 0, restored.stdout + restored.stderr);
        assert.notEqual(
            missing.status,
            0,
            'a missing Vite config must not turn build into a successful noop'
        );
        assert.match(missing.stdout + missing.stderr, /vite\.config\.mts/);
    }
);
