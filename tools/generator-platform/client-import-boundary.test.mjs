import { withoutFileTypes } from './test-support/interface-file-mutant.mjs';
import {
    workingTreeName,
    TRANSACTION_GENRES,
} from './core/application-transaction.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { dirname, join, relative } from 'node:path';
import { mkdir, rm, unlink, writeFile } from 'node:fs/promises';
import {
    applicationRoots,
    sealShellManifest,
    productPathZone,
} from './core/application-ownership.mjs';
import { appManifestPath } from './renderers/external-product-layout.mjs';
import { nativeProduct, nxTarget } from './test-support/native-product.mjs';

function checkSources(files) {
    const manifest = appManifestPath('app');
    const inventory = new Set(
        JSON.parse(files[manifest]).generated_files.map((entry) => entry.path)
    );
    for (const project of applicationRoots('app')) {
        const paths = Object.keys(files).filter(
            (path) => path.startsWith(project + '/') && path !== manifest
        );
        assert.ok(paths.length);
        for (const path of paths) {
            const zone = productPathZone('app', path, inventory);
            if (zone === 'owned') continue;
            assert.ok(
                zone === 'free' && path.startsWith(project + '/src/'),
                'Fichier non scellé hors des sources : ' + path
            );
        }
    }
}

// Exécuter les fonctions du contrat rendu, sans changer son API publique.
async function checkContract(root, files) {
    const helper = join(root, '.atelier/support/probe.mjs');
    await writeFile(
        helper,
        files['.atelier/support/check-workspace.mjs'] +
            '\nexport { localImport, localProjects, exactApplication, inspectSources, sources };\n'
    );
    const {
        localImport,
        localProjects,
        exactApplication,
        inspectSources,
        sources,
    } = await import(helper);
    await unlink(helper);
    // nativeProduct rend la coque avant le scellement de create-app.
    const app = sealShellManifest(
        JSON.parse(files[appManifestPath('app')]),
        'a'.repeat(64)
    );
    await exactApplication(app);
    const folder = join(root, 'libs/app-interface/src/evil/pkg');
    await mkdir(folder, { recursive: true });
    const target = '../../../../app-socle/src/session/operation-access.ts';
    const redirect = JSON.stringify({
        main: target,
        module: target,
        browser: target,
    });
    const legacy = await withoutFileTypes(root);
    const clean = async () => {
        await exactApplication(app);
        await legacy.exactApplication(app);
    };
    await clean();
    for (const name of [
        'data.json',
        'package.json',
        'tsconfig.json',
        'tsconfig.app.json',
        'tsconfigExtra.json',
        'Package.json',
    ]) {
        const file = join(folder, name);
        await writeFile(file, name === 'data.json' ? '{}' : redirect);
        try {
            await assert.rejects(exactApplication(app), {
                message: 'INTERFACE_FILE_TYPE ' + relative(root, file),
            });
            if (name === 'data.json') await legacy.exactApplication(app);
            else
                await assert.rejects(legacy.exactApplication(app), {
                    message:
                        'Configuration interdite dans les sources libres : ' +
                        relative(root, file),
                });
        } finally {
            await unlink(file);
        }
        await clean();
    }
    await localProjects('app');
    for (const project of applicationRoots('app')) {
        const extra = join(root, project, 'probe.mjs');
        await writeFile(extra, '');
        await assert.rejects(
            exactApplication(app),
            /Fichier ajouté hors du générateur/
        );
        await unlink(extra);
        const config = project + '/eslint.config.mjs';
        localImport(join(root, config), '../../eslint.config.mjs');
        await writeFile(join(root, config), files[config] + '\n');
        await assert.rejects(
            exactApplication(app),
            /Fichier possédé modifié hors du générateur/
        );
        await writeFile(join(root, config), files[config]);
    }
    const found = [];
    await sources(root, found, new Map());
    const pkg = JSON.parse(files['package.json']);
    inspectSources(
        found,
        { ...pkg.dependencies, ...pkg.devDependencies },
        new Set()
    );
    // Une copie de travail de l'atelier n'est pas une source du produit : ni sa
    // taille ni ses imports ne sont jugés. Un nom voisin, ou la même copie
    // ailleurs dans le produit, le reste.
    const long = '//\n'.repeat(801);
    const id = 'a'.repeat(64);
    const listed = async (folder) => {
        const path = join(root, folder, 'src/session/long.ts');
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, long);
        const seen = [];
        try {
            await sources(root, seen, new Map());
            return seen.some(([file]) => file === path);
        } finally {
            await rm(join(root, folder), { recursive: true });
        }
    };
    const copies = [
        ...TRANSACTION_GENRES.flatMap((genre) =>
            ['previous', 'candidate', 'witness'].map(
                (role) => (name) => workingTreeName(name, genre, role, id)
            )
        ),
        ...['previous', 'candidate'].map(
            (role) => (name) => `.${name}.rename-${role}-${id}`
        ),
    ];
    for (const copy of copies) {
        for (const folder of [
            'apps/' + copy('app'),
            'libs/' + copy('app-socle'),
        ])
            assert.equal(await listed(folder), false, folder);
        for (const folder of [
            'libs/' + copy('app-socle').slice(1),
            'libs/' + copy('app-socle').slice(0, -1),
            'libs/app-interface/src/' + copy('app-socle'),
            'descriptions/' + copy('app-socle'),
        ])
            await assert.rejects(listed(folder), /Poids source/, folder);
    }
    const ui = join(root, 'libs/app-interface/src/probe.ts');
    localImport(ui, '@socle-client/app/books/read');
    localImport(ui, './page');
    assert.throws(
        () => localImport(ui, '../../app-socle/src/index'),
        /Import relatif inter-projets/
    );
    for (const name of [
        '@socle-client/app/../session/operation-access',
        '@socle-client/app/..\\session/operation-access',
        '@socle-client/app//books/read',
        '@socle-client/other/books/read',
        '@socle-coque/app',
    ])
        assert.throws(() => localImport(ui, name), /Alias hors projet/);
    assert.throws(
        () =>
            localImport(
                join(root, 'apps/app/src/probe.ts'),
                '@socle-client/app/books/read'
            ),
        /Alias hors projet/
    );
    return { sources, inspectSources };
}

for (const profile of ['angular-pwa', 'react-spa'])
    test(
        profile +
            ' : les fichiers libres sont sous src et les imports dynamiques respectent le projet',
        async (t) => {
            const { root, files } = await nativeProduct(t, profile, {
                session: true,
            });
            checkSources(files);
            const { sources, inspectSources } = await checkContract(
                root,
                files
            );
            for (const project of applicationRoots('app'))
                assert.throws(
                    () =>
                        checkSources({
                            ...files,
                            [project + '/probe.mjs']: '',
                        }),
                    /Fichier non scellé hors des sources/
                );
            for (const [name, project, denied, allowed] of [
                [
                    'app',
                    'apps/app',
                    '@socle-client/app/books/read',
                    '@interface/app',
                ],
                [
                    'app-interface',
                    'libs/app-interface',
                    '@socle-coque/app',
                    '@socle-client/app/books/read',
                ],
            ]) {
                const probes = [
                    ...(name === 'app' ? ["export * from '@socle/app';"] : []),
                    "export * from '@socle-client/app/..\\\\session/operation-access';",
                    "export * from '@socle-client/app//../session/operation-access';",
                    "export type Hidden=typeof import('@socle-client/app/../session/operation-access');",
                    'export const load=()=>import(\x60@socle-client/app/../session/operation-access\x60);',
                    "export * from '" + denied + "';",
                    "export const load=()=>import('" + denied + "');",
                    'export const load=()=>import(\x60' + denied + '\x60);',
                    "export type Hidden=typeof import('" + denied + "');",
                    "export const load=()=>import('" +
                        denied.replace('@', '\\x40') +
                        "');",
                    'export const load=(path:string)=>import(path);',
                    "export const load=()=>import('@socle-client/app/../session/operation-access');",
                    "export const load=()=>import('@socle-client/app//books/read');",
                ];
                const path = (i) =>
                    project +
                    '/src/probe-' +
                    i +
                    (profile === 'react-spa' ? '.tsx' : '.ts');
                for (const [i, source] of [
                    ...probes,
                    "export const load=()=>import('" + allowed + "');",
                ].entries())
                    await writeFile(join(root, path(i)), source + '\n');
                // Témoins indépendants de la liste du générateur, dont Vite en JS.
                // TypeScript écarte x.tsx si x.ts existe dans le même dossier.
                const cases = [];
                for (const extension of [
                    'js',
                    'jsx',
                    'mjs',
                    'cjs',
                    'ts',
                    'tsx',
                    'mts',
                    'cts',
                ]) {
                    const add = async (label, code, reason) => {
                        const file = `${project}/src/${label}.${extension}-probe.${extension}`;
                        await writeFile(join(root, file), code + '\n');
                        cases.push([file, reason]);
                    };
                    await add(
                        'dynamic',
                        "export const load=()=>import(\x60../../../app-${'socle'}/src/session/operation-access.ts\x60);",
                        /Import calculé interdit/
                    );
                    if (
                        name === 'app-interface' &&
                        ['cts', 'mjs', 'jsx'].includes(extension)
                    )
                        await add(
                            'relative',
                            "export * from '../../app-socle/src/index';",
                            /Import relatif inter-projets/
                        );
                    if (name === 'app-interface')
                        await add(
                            'glob',
                            "export const modules=import.meta.glob('../../app-socle/src/session/*.ts');",
                            /import.meta interdit/
                        );
                }
                const found = [];
                await sources(join(root, project, 'src'), found, new Map());
                const scanned = new Map(found);
                for (const [file, reason] of cases) {
                    const absolute = join(root, file);
                    assert.ok(scanned.has(absolute), file);
                    assert.throws(
                        () =>
                            inspectSources(
                                [[absolute, scanned.get(absolute)]],
                                {},
                                new Set()
                            ),
                        reason,
                        file
                    );
                }
                const { output, code } = await nxTarget(root, name, 'lint', [
                    '--format=json',
                ]);
                const line = output
                    .split('\n')
                    .find((row) => row.startsWith('[{'));
                assert.ok(line, output.slice(-1100));
                const errors = new Map(
                    JSON.parse(line).map((row) => [
                        relative(root, row.filePath),
                        row.messages.map((m) => m.ruleId),
                    ])
                );
                assert.equal(code, 1);
                for (const [file] of cases)
                    assert.ok(
                        errors
                            .get(file)
                            ?.includes(
                                file.includes('/relative.')
                                    ? '@nx/enforce-module-boundaries'
                                    : 'no-restricted-syntax'
                            ),
                        file + ' ' + JSON.stringify(errors.get(file))
                    );
                for (const i of probes.keys())
                    assert.ok(
                        errors
                            .get(path(i))
                            ?.some((rule) =>
                                [
                                    'no-restricted-syntax',
                                    'no-restricted-imports',
                                ].includes(rule)
                            ),
                        probes[i] + JSON.stringify(errors.get(path(i)))
                    );
                assert.deepEqual(errors.get(path(probes.length)), []);
            }
        }
    );
