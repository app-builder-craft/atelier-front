// Lot 2, commit 2 (conception v4 § V4.3 et index 8 ; v5 :154 ; revue du 1b,
// A-2) : frontières NATIVES du produit, éprouvées par les outils installés
// (Nx et ESLint du produit, `nx run <projet>:lint`, sortie JSON d'ESLint) sur
// des produits fictifs à deux applis `app` et `other` :
// - le code rendu des trois projets passe la règle (code PUBLIÉ du socle
//   compris) ;
// - les quatre formes qu'ouvrait le 1b, depuis l'interface, sont REFUSÉES :
//   import relatif vers l'entrée de la coque, vers l'interne du socle, vers la
//   coque, et `@socle/<autre>` ; avec `@socle-coque/<app>` (jambe ii) ;
// - AUCUN `import.meta` dans l'interface (défaut D-1 du rattrapage des
//   étapes A à C) : URL relative hors d'un worker, accès calculé, alias,
//   déstructuration et `import.meta.env` sont refusés ;
// - le socle ne dépend pas de l'interface ; la coque n'importe ni le socle
//   d'une autre appli, ni son socle par un chemin relatif ;
// - `check-socle` (L-1) : le `lint` de la coque et celui de l'interface
//   dépendent de la cible de LEUR socle (graphe des tâches) ;
// - R-S (b) : sous Vite, le build React de la coque ne résout pas
//   `@socle-coque/<app>` depuis une page de l'interface ;
// - `create-app` d'une troisième appli laisse l'ESLint racine identique à
//   l'octet ; chaque appli a sa contrainte dans ses trois projets.
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';

import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { applicationProjectRoots } from './core/application-native-controls.mjs';
import { qualifyInlineDirective } from './proof-support/external-application-checks.mjs';
import { prepareAppCatalogs } from './test-support/message-catalog-fixture.mjs';
import { shellFixture } from './test-support/external-application-fixture.mjs';
import {
    nativeEnv,
    nativeProduct,
    nxTarget,
    run,
} from './test-support/native-product.mjs';

const BOUNDARIES = '@nx/enforce-module-boundaries';
const RELATIVE = [BOUNDARIES, 'noRelativeOrAbsoluteImportsAcrossLibraries'];
const ONLY_TAGS = [BOUNDARIES, 'onlyTagsConstraintViolation'];
const RESTRICTED = ['no-restricted-syntax', 'restrictedSyntax'];
const IMPORT_META = [
    ...RESTRICTED,
    "`import.meta` n'est pas une API de l'interface : importer l'API publique du socle.",
];
const IMPORT_META_GLOB = [
    ...RESTRICTED,
    "`import.meta.glob` n'est pas une API de l'interface : importer l'API publique du socle.",
];
const WORKER_PATH = [
    ...RESTRICTED,
    "Un worker construit sur un chemin n'est pas une API de l'interface : importer l'API publique du socle.",
];
const restrictedGlobal = (name, message) => [
    'no-restricted-globals',
    'customMessage',
    `Unexpected use of '${name}'. ${message}`,
];
const FETCH = restrictedGlobal(
    'fetch',
    'Utiliser une lecture ou commande publiée.'
);
const WORKER = restrictedGlobal(
    'Worker',
    'Déléguer la communication au socle.'
);
const GLOBAL_THIS = restrictedGlobal(
    'globalThis',
    'Limiter la lecture au contexte local.'
);

// `lint` d'un projet, sortie JSON d'ESLint : { chemin relatif → [[règle,
// identifiant de message, texte]] }, fichiers sans message omis.
async function lintMessages(root, project) {
    const { code, output } = await nxTarget(root, project, 'lint', [
        '--format=json',
    ]);
    const line = output.split('\n').find((entry) => entry.startsWith('[{'));
    assert.ok(line, `${project} : sortie JSON d'ESLint absente\n${output}`);
    const found = {};
    for (const result of JSON.parse(line))
        if (result.messages.length)
            found[relative(root, result.filePath)] = result.messages.map(
                ({ ruleId, messageId, message }) => [ruleId, messageId, message]
            );
    return { code, found };
}

// Sondes écrites, `lint` du projet, sondes retirées ; chaque sonde porte
// EXACTEMENT les refus attendus (règle et identifiant de message) et le
// texte du message natif est cité ; rien d'autre n'est refusé. `cite`
// inscrit au journal du test chaque sonde (chemin, import écrit).
async function refused(root, project, probes, cite = () => undefined) {
    for (const [path, { source }] of Object.entries(probes))
        await writeFile(join(root, path), source);
    if (Object.keys(probes).length)
        cite(
            `${project} sondes ${JSON.stringify(Object.fromEntries(Object.entries(probes).map(([path, { source }]) => [path, source.trim()])))}`
        );
    try {
        const { code, found } = await lintMessages(root, project);
        const expected = Object.fromEntries(
            Object.entries(probes)
                .filter(([, { refusals }]) => refusals.length)
                .map(([path, { refusals }]) => [path, refusals])
        );
        assert.deepEqual(
            Object.fromEntries(
                Object.entries(found).map(([path, messages]) => [
                    path,
                    messages.map(([rule, id]) => [rule, id]),
                ])
            ),
            Object.fromEntries(
                Object.entries(expected).map(([path, refusals]) => [
                    path,
                    refusals.map(([rule, id]) => [rule, id]),
                ])
            ),
            `${project} : refus\n${JSON.stringify(found, null, 2)}`
        );
        for (const [path, refusals] of Object.entries(expected)) {
            for (const [index, [, , text]] of refusals.entries()) {
                if (text !== undefined)
                    assert.equal(
                        found[path][index][2],
                        text,
                        `${path} : message ${index + 1}`
                    );
            }
        }
        assert.equal(code === 0, Object.keys(expected).length === 0, project);
        return found;
    } finally {
        for (const path of Object.keys(probes))
            await rm(join(root, path), { force: true });
    }
}

// Un fichier INTERNE du socle de l'appli (ni son API, ni l'entrée de la
// coque), lu dans le rendu ; même chose pour la coque.
const internal = (files, prefix, excluded) =>
    Object.keys(files)
        .filter(
            (path) =>
                path.startsWith(prefix) &&
                /\.tsx?$/.test(path) &&
                !/\.spec\.tsx?$/.test(path) &&
                !excluded.includes(path)
        )
        .sort()[0];
const specifier = (path) => path.replace(/\.tsx?$/, '');

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`${profile} : une directive locale seule fait échouer le lint de l’interface`, async (t) => {
        const { root, files } = await nativeProduct(t, profile);
        const suffix =
            profile === 'angular-pwa' ? '/page.component.ts' : '/page.tsx';
        const page = Object.keys(files).find(
            (path) =>
                path.startsWith('libs/app-interface/src/pages/') &&
                path.endsWith(suffix)
        );
        assert.ok(page);
        const session = { lines: [], save: async () => undefined };
        await qualifyInlineDirective(session, root, page, async () => {
            const { code, output } = await nxTarget(
                root,
                'app-interface',
                'lint'
            );
            if (code !== 0) {
                assert.equal(code, 1, output);
                assert.match(output, /0 errors, 1 warning/);
                assert.match(output, /noInlineConfig/);
            }
            return { status: code, stdout: output, stderr: '' };
        });
        assert.deepEqual(
            session.lines,
            ['before', 'red', 'restored'].map(
                (step) =>
                    `PASS mutation/${page}/${step} exit=${step === 'red' ? 1 : 0}`
            )
        );
    });

    test(
        `${profile} : frontières natives du produit, quatre formes du 1b refusées, sortie d'ESLint citée`,
        { timeout: 420_000 },
        async (t) => {
            const { root, files } = await nativeProduct(t, profile);
            const cite = (line) => t.diagnostic(line);
            // Code rendu : les trois projets de l'appli passent la règle ; le
            // socle PUBLIÉ n'importe que le socle et des paquets.
            for (const project of ['app', 'app-socle', 'app-interface'])
                await refused(root, project, {});
            const ui = 'libs/app-interface/src';
            const socleInternal = internal(files, 'libs/app-socle/src/', [
                'libs/app-socle/src/index.ts',
                'libs/app-socle/src/coque.ts',
            ]);
            const coqueFile = internal(files, 'apps/app/src/', []);
            assert.ok(socleInternal && coqueFile, profile);
            const fromUi = (path) => relative(join(root, ui), join(root, path));
            const cited = await refused(
                root,
                'app-interface',
                {
                    // Formes ouvertes au 1b (revue, carnet 5), toutes refusées.
                    [`${ui}/probe-entree-coque-relative.ts`]: {
                        source: `export * from '${specifier(fromUi('libs/app-socle/src/coque.ts'))}';\n`,
                        refusals: [RELATIVE],
                    },
                    [`${ui}/probe-journal-prive.ts`]: {
                        source: `export { warn } from '${specifier(fromUi('libs/app-socle/src/journal.ts'))}';\n`,
                        refusals: [RELATIVE],
                    },
                    [`${ui}/probe-socle-interne-relatif.ts`]: {
                        source: `export * from '${specifier(fromUi(socleInternal))}';\n`,
                        refusals: [RELATIVE],
                    },
                    [`${ui}/probe-coque-relative.ts`]: {
                        source: `export * from '${specifier(fromUi(coqueFile))}';\n`,
                        refusals: [RELATIVE],
                    },
                    [`${ui}/probe-autre-socle.ts`]: {
                        source: "export * from '@socle/other';\n",
                        refusals: [ONLY_TAGS],
                    },
                    // Jambe (ii), gardée.
                    [`${ui}/probe-entree-coque.ts`]: {
                        source: "export * from '@socle-coque/app';\n",
                        refusals: [
                            [
                                'no-restricted-imports',
                                'patternWithCustomMessage',
                            ],
                        ],
                    },
                    // Revue de l'étape A, B-3 : formes de Vite hors de la
                    // règle de Nx (un chemin passé au globbing ou à un worker,
                    // types de Vite tirés par une directive) ; refusées par
                    // deux règles standard de l'ESLint de l'interface.
                    // Chaque forme à `import.meta` porte AUSSI le refus de
                    // l'invariant « aucun import.meta dans l'interface ».
                    [`${ui}/probe-vite-glob.ts`]: {
                        source: `/// <reference types="vite/client" />\nexport const coque = import.meta.glob('${fromUi('libs/app-socle/src/coque.ts')}', { eager: true });\n`,
                        refusals: [
                            [
                                '@typescript-eslint/triple-slash-reference',
                                'tripleSlashReference',
                                'Do not use a triple slash reference for vite/client, use `import` style instead.',
                            ],
                            IMPORT_META_GLOB,
                            IMPORT_META,
                        ],
                    },
                    [`${ui}/probe-worker-url.ts`]: {
                        source: `export const worker = new Worker(new URL('${fromUi('libs/app-socle/src/coque.ts')}', import.meta.url), { type: 'module' });\n`,
                        refusals: [WORKER, WORKER_PATH, IMPORT_META],
                    },
                    // Réserve R3 de la validation de l'étape A : réécritures
                    // que Vite SUIT jusqu'au fichier visé (mesuré par une
                    // construction), refusées par le même sélecteur.
                    [`${ui}/probe-worker-url-href.ts`]: {
                        source: `export const worker = new Worker(new URL('${fromUi('libs/app-socle/src/coque.ts')}', import.meta.url).href, { type: 'module' });\n`,
                        refusals: [WORKER, WORKER_PATH, IMPORT_META],
                    },
                    [`${ui}/probe-worker-url-chaine.ts`]: {
                        source: `export const worker = new Worker(new URL('${fromUi('libs/app-socle/src/coque.ts')}', import.meta.url).toString(), { type: 'module' });\n`,
                        refusals: [WORKER, WORKER_PATH, IMPORT_META],
                    },
                    // Rattrapage des étapes A à C, défaut D-1 : une URL
                    // relative à `import.meta.url` HORS d'un appel `Worker`
                    // fait publier par la construction Vite la source brute
                    // du fichier visé (socle, ou fichier du produit).
                    // Le refus d'import.meta reste attendu sur chaque forme.
                    [`${ui}/probe-meta-fetch.ts`]: {
                        source: `void fetch(new URL('${fromUi('libs/app-socle/src/coque.ts')}', import.meta.url));\nexport {};\n`,
                        refusals: [FETCH, IMPORT_META],
                    },
                    [`${ui}/probe-meta-hors-appel.ts`]: {
                        source: `const url = new URL('${fromUi('libs/app-socle/src/coque.ts')}', import.meta.url);\nexport const worker = new Worker(url, { type: 'module' });\n`,
                        refusals: [IMPORT_META, WORKER],
                    },
                    [`${ui}/probe-meta-globalthis.ts`]: {
                        source: `export const worker = new globalThis.Worker(new URL('${fromUi('libs/app-socle/src/coque.ts')}', import.meta.url), { type: 'module' });\n`,
                        refusals: [GLOBAL_THIS, WORKER, IMPORT_META],
                    },
                    [`${ui}/probe-meta-fichier-produit.ts`]: {
                        source: `void fetch(new URL('${fromUi('.env')}', import.meta.url));\nexport {};\n`,
                        refusals: [FETCH, IMPORT_META],
                    },
                    [`${ui}/probe-meta-calcule.ts`]: {
                        source: `export const url = new URL('${fromUi('libs/app-socle/src/coque.ts')}', import.meta['url']);\n`,
                        refusals: [IMPORT_META],
                    },
                    [`${ui}/probe-meta-alias.ts`]: {
                        source: `const meta = import.meta;\nexport const url = new URL('${fromUi('libs/app-socle/src/coque.ts')}', meta.url);\n`,
                        refusals: [IMPORT_META],
                    },
                    [`${ui}/probe-meta-destructure.ts`]: {
                        source: `const { url: base } = import.meta;\nexport const url = new URL('${fromUi('libs/app-socle/src/coque.ts')}', base);\n`,
                        refusals: [IMPORT_META],
                    },
                    [`${ui}/probe-meta-env.ts`]: {
                        source: 'export const env = import.meta.env;\n',
                        refusals: [IMPORT_META],
                    },
                    // Admis : l'API publique du socle de l'appli.
                    [`${ui}/probe-admis.ts`]: {
                        source: "export * from '@socle/app';\n",
                        refusals: [],
                    },
                },
                cite
            );
            // Textes natifs cités (`@nx/eslint-plugin` 24.0.3), et inscrits
            // au journal du test (sortie JSON d'ESLint, chemins du produit).
            t.diagnostic(`interface ${JSON.stringify(cited)}`);
            assert.match(
                cited[`${ui}/probe-entree-coque-relative.ts`][0][2],
                /^Projects cannot be imported by a relative or absolute path, and must begin with a npm scope$/
            );
            assert.match(
                cited[`${ui}/probe-autre-socle.ts`][0][2],
                /^A project tagged with "app:app" can only depend on libs tagged with "app:app"$/
            );
            // D-1 s'applique aussi à toute nouvelle sonde de cette famille.
            const META = /^`import\.meta` n'est pas une API de l'interface/;
            for (const [path, messages] of Object.entries(cited))
                if (/\/probe-(?:meta|vite-glob|worker)/.test(path))
                    assert.ok(
                        messages.some(([, , text]) => META.test(text)),
                        `${path} : invariant import.meta\n${JSON.stringify(messages)}`
                    );
            // L'arête implicite et les fichiers de l'interface qui importent le
            // socle (cadre, pages) produisent un cycle. Isoler ensuite la
            // contrainte de couche.
            const config = 'libs/app-interface/project.json';
            const project = JSON.parse(files[config]);
            assert.deepEqual(project.implicitDependencies, ['app-socle']);
            const probe = 'libs/app-socle/src/probe-interface.ts';
            const reverse = "export * from '@interface/app';\n";
            const linked = Object.keys(files).filter(
                (path) =>
                    path.startsWith(ui + '/') &&
                    /\.tsx?$/.test(path) &&
                    files[path].includes("from '@socle/app'")
            );
            assert.ok(linked.length > 0);
            {
                const cycle = await refused(
                    root,
                    'app-socle',
                    {
                        [probe]: {
                            source: reverse,
                            refusals: [[BOUNDARIES, 'noCircularDependencies']],
                        },
                    },
                    cite
                );
                assert.match(
                    cycle[probe][0][2],
                    /app-socle -> app-interface -> app-socle/
                );
            }
            try {
                await writeFile(
                    join(root, config),
                    JSON.stringify({ ...project, implicitDependencies: [] })
                );
                for (const path of linked)
                    await writeFile(join(root, path), 'export {};\n');
                // Le socle ne dépend ni de l'interface, ni d'un autre socle.
                const socleCited = await refused(
                    root,
                    'app-socle',
                    {
                        [probe]: {
                            source: reverse,
                            refusals: [ONLY_TAGS],
                        },
                        'libs/app-socle/src/probe-autre-socle.ts': {
                            source: "export * from '@socle/other';\n",
                            refusals: [ONLY_TAGS],
                        },
                    },
                    cite
                );
                t.diagnostic(`socle ${JSON.stringify(socleCited)}`);
                assert.match(
                    socleCited[probe][0][2],
                    /^A project tagged with "layer:socle" can only depend on libs tagged with "layer:socle"$/
                );
            } finally {
                await writeFile(join(root, config), files[config]);
                for (const path of linked)
                    await writeFile(join(root, path), files[path]);
            }
            // La coque : ni le socle d'une autre appli, ni un chemin relatif.
            const coqueCited = await refused(
                root,
                'app',
                {
                    'apps/app/src/probe-autre-socle.ts': {
                        source: "export * from '@socle/other';\n",
                        refusals: [ONLY_TAGS],
                    },
                    'apps/app/src/probe-socle-relatif.ts': {
                        source: `export * from '${specifier(relative(join(root, 'apps/app/src'), join(root, 'libs/app-socle/src/index.ts')))}';\n`,
                        refusals: [RELATIVE],
                    },
                },
                cite
            );
            t.diagnostic(`coque ${JSON.stringify(coqueCited)}`);
        }
    );
}

test(
    'L-1 : le lint de la coque et celui de l’interface dépendent du `check-socle` de LEUR socle (graphe des tâches Nx)',
    { timeout: 240_000 },
    async (t) => {
        for (const profile of ['angular-pwa', 'react-spa']) {
            const { root, files } = await nativeProduct(t, profile);
            const { stdout } = await run(
                process.execPath,
                [
                    join(root, 'node_modules/nx/dist/bin/nx.js'),
                    'run-many',
                    '--target=lint',
                    '--projects=app,app-interface,app-socle,other,other-interface,other-socle',
                    '--graph=stdout',
                ],
                {
                    cwd: root,
                    env: nativeEnv(root),
                    maxBuffer: 64 * 1024 * 1024,
                }
            );
            const { tasks } = JSON.parse(stdout.slice(stdout.indexOf('{')));
            const dependencies = (project) =>
                tasks.dependencies[`${project}:lint`]
                    .map(({ id }) => id)
                    .sort();
            for (const app of ['app', 'other']) {
                const ownSocle = `${app}-socle:check-socle`;
                assert.deepEqual(dependencies(app), [ownSocle]);
                // Lot 5 : le CSS source puis le CSS compilé sont jugés avant
                // ESLint (`interface-m7-style-wiring` éprouve ces arêtes).
                const interfaceLint = [
                    `${app}-interface:check-interface-styles`,
                    `${app}-interface:lint-styles`,
                    ...(profile === 'angular-pwa'
                        ? [`${app}-socle:check-messages`]
                        : []),
                    ownSocle,
                ];
                assert.deepEqual(
                    dependencies(`${app}-interface`),
                    interfaceLint,
                    `Dépendances de ${app}-interface:lint (${profile})`
                );
                assert.deepEqual(
                    dependencies(`${app}-socle`),
                    [],
                    `${profile} ${app}-socle`
                );
            }
            // La cible lance le vérificateur scellé du produit, PAR APPLI
            // (commit 3, v2 R2.4 point 4).
            const socle = JSON.parse(files['libs/app-socle/project.json']);
            assert.deepEqual(socle.targets['check-socle'], {
                executor: 'nx:run-commands',
                options: {
                    command: 'node .atelier/support/check-socle.mjs --app app',
                },
            });
        }
    }
);

// R-S (b), revues A et B de l'étape D (A-5, B-9) : la cause attendue du
// `typecheck` est celle de la conception, TS2307 sur le spécifieur
// `@socle-coque/app` lui-même (forme de la preuve du socle, 92713329). La page
// fautive LIE donc le module (espace de noms, utilisé) : un import à effet de
// bord seul rend TS2882 sous TypeScript 6.0 (`noUncheckedSideEffectImports`),
// et un alias RÉSOLU vers du JavaScript sans types rend TS7016 ; aucun des
// deux n'est la cause, le motif les refuse.
const COQUE_ALIAS_IMPORT = (value) =>
    `import * as coque from '@socle-coque/app';\n${value}\nvoid coque;\n`;
const COQUE_ALIAS_REFUSAL =
    /error TS2307: Cannot find module '@socle-coque\/app'/;

test('R-S (b) : motif du `typecheck` : TS2307 sur `@socle-coque/app` seul ; ni TS2882, ni TS7016, ni un autre module', () => {
    assert.match(
        "libs/app-interface/src/pages/p/page.tsx(1,23): error TS2307: Cannot find module '@socle-coque/app' or its corresponding type declarations.",
        COQUE_ALIAS_REFUSAL
    );
    for (const [label, line] of [
        [
            'TS2882 (import à effet de bord)',
            "error TS2882: Cannot find module or type declarations for side-effect import of '@socle-coque/app'.",
        ],
        [
            'TS7016 (alias résolu, sans types)',
            "error TS7016: Could not find a declaration file for module '@socle-coque/app'. '/produit/coque/index.js' implicitly has an 'any' type.",
        ],
        [
            'TS2307 d’un autre module',
            "error TS2307: Cannot find module '@socle-coque/app/src/main' or its corresponding type declarations.",
        ],
    ])
        assert.doesNotMatch(line, COQUE_ALIAS_REFUSAL, label);
});

test(
    'R-S (b) : sous Vite, le build React de la coque ne résout pas `@socle-coque/<app>` depuis une page de l’interface ; `typecheck` de l’interface ROUGE (TS2307)',
    { timeout: 240_000 },
    async (t) => {
        const { root, files } = await nativeProduct(t, 'react-spa');
        const page = Object.keys(files).find((path) =>
            /^libs\/app-interface\/src\/pages\/[^/]+\/page\.tsx$/.test(path)
        );
        assert.ok(page);
        // Viser directement Vite pour que le typecheck ne masque pas son refus.
        const { targets } = JSON.parse(files['apps/app/project.json']);
        const bundle = targets.build.dependsOn.find((name) =>
            name.startsWith('bundle-')
        );
        assert.ok(bundle);
        assert.equal(
            targets[bundle].options.command,
            'vite build --config vite.config.mts'
        );
        const before = await nxTarget(root, 'app', bundle);
        assert.equal(before.code, 0, before.output);
        const original = await readFile(join(root, page), 'utf8');
        await writeFile(join(root, page), COQUE_ALIAS_IMPORT(original));
        const build = await nxTarget(root, 'app', bundle);
        const typecheck = await nxTarget(root, 'app-interface', 'typecheck');
        await writeFile(join(root, page), original);
        assert.notEqual(build.code, 0, build.output);
        assert.match(
            build.output,
            /Rolldown failed to resolve import "@socle-coque\/app" from "[^"]+\/libs\/app-interface\/src\/pages\/[^/]+\/page\.tsx"/
        );
        assert.notEqual(typecheck.code, 0, typecheck.output);
        assert.match(
            typecheck.output,
            COQUE_ALIAS_REFUSAL,
            `typecheck : cause autre que TS2307 sur @socle-coque/app\n${typecheck.output}`
        );
    }
);

for (const profile of ['angular-pwa', 'react-spa'])
    test(`${profile} : \`create-app\` d’une troisième appli : ESLint racine identique à l’octet ; chaque appli a sa contrainte dans ses trois projets`, async (t) => {
        // Revue de l'étape A, A-6 : les deux piles (React importe aussi
        // `eslint-plugin-react-hooks`).
        const fixture = await shellFixture(t, profile);
        const rootEslint = () =>
            readFile(join(fixture.root, 'eslint.config.mjs'), 'utf8');
        const before = await rootEslint();
        // Oracle écrit ici (v4 § V4.3 point 1) : les seules contraintes de
        // COUCHE, en données exportées, et la règle déclarée avec elles.
        assert.ok(
            normalized(before).includes(
                normalized(
                    'export const LAYER_CONSTRAINTS = [' +
                        '{"sourceTag":"type:app","onlyDependOnLibsWithTags":["layer:socle","layer:interface"]},' +
                        '{"sourceTag":"layer:interface","onlyDependOnLibsWithTags":["layer:socle"]},' +
                        '{"sourceTag":"layer:socle","onlyDependOnLibsWithTags":["layer:socle"]}];'
                )
            ),
            before
        );
        assert.doesNotMatch(before, /app:/);
        // Chaque paquet importé par un ESLint du produit est DÉCLARÉ par le
        // produit, sur l'espace réellement planifié par l'atelier (paquets choisis
        // par ses tables) : son vérificateur l'exige (« Import non déclaré »).
        const product = JSON.parse(
            await readFile(join(fixture.root, 'package.json'), 'utf8')
        );
        const declared = {
            ...product.dependencies,
            ...product.devDependencies,
        };
        const imported = new Set();
        const assertDeclared = (path, text) => {
            for (const [, name] of text.matchAll(
                /from '((?:@[^/']+\/)?[^/'.][^/']*)/g
            )) {
                imported.add(name);
                assert.ok(Object.hasOwn(declared, name), `${path} : ${name}`);
            }
        };
        assertDeclared('eslint.config.mjs', before);
        assert.ok(imported.has('@nx/eslint-plugin'), [...imported].join());
        const apps = ['alpha', 'beta', 'gamma'];
        await prepareAppCatalogs(fixture.root, fixture.input.design, apps);
        for (const appName of apps) {
            const options = { ...fixture.shell, appName };
            const plan = await planExternalApplicationShell(options);
            // Le plan n'écrit que les trois racines de l'appli.
            assert.deepEqual(plan.roots.map(({ root }) => root).sort(), [
                `apps/${appName}`,
                `libs/${appName}-interface`,
                `libs/${appName}-socle`,
            ]);
            await publishExternalApplicationShell(
                { ...options, expectedPlanId: plan.plan_id },
                { run: () => undefined }
            );
            assert.equal(await rootEslint(), before, appName);
            for (const projectRoot of applicationProjectRoots(appName)) {
                const text = await readFile(
                    join(fixture.root, projectRoot, 'eslint.config.mjs'),
                    'utf8'
                );
                assert.ok(
                    normalized(text).includes(
                        normalized(
                            `depConstraints: [...LAYER_CONSTRAINTS, { sourceTag: 'app:${appName}', onlyDependOnLibsWithTags: ['app:${appName}'] }]`
                        )
                    ),
                    `${projectRoot} : contrainte de l'appli\n${text}`
                );
                assertDeclared(`${projectRoot}/eslint.config.mjs`, text);
            }
        }
    });

// Texte sans blancs, guillemets ni virgules finales, pour retrouver une
// donnée rendue par Prettier (clés sans guillemets, chaînes entre
// apostrophes, virgule finale des listes sur plusieurs lignes).
const normalized = (text) =>
    text.replace(/[\s'"]/g, '').replace(/,(?=[\]}])/g, '');
