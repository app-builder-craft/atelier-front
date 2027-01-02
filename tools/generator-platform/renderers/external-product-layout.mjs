import { renderPagesApp } from './pages-produit.mjs';
import {
    angularCompiler,
    angularTemplates,
    reactCompiler,
} from '../core/interface-compiler-options.mjs';
import { checkInterfaceFiles } from '../core/interface-file-types.mjs';
import { externalFailure } from '../core/external-application-paths.mjs';
import { socleJournal } from './socle-journal-renderer.mjs';
import { localPaths, bindInterface } from './client-bundle-config.mjs';
import {
    checkSocleDependency,
    json,
    libraryProject,
    STYLELINT_CONFIG,
    COMPILED_CONFIG,
} from './library-project-targets.mjs';
import {
    renderSourceStylelint,
    renderCompiledStylelint,
} from './source-stylelint.mjs';
import { LIBRARY_FILES, SPEC_FILE } from './product-source-weight.mjs';
import { renderAdvice } from './product-interface-advice.mjs';
import { projectEslint } from './product-interface-eslint.mjs';
import { lazyRevocation } from './session-revocation-renderer.mjs';
import { wireBootScreen } from './boot-screen-renderer.mjs';
import { PAGE_FAILURE_STYLES } from './page-load-failure.mjs';
import { frameContent } from './frame-content.mjs';
import { angularFrameEngine } from './frame-engine-angular.mjs';
import { reactFrameEngine } from './frame-engine-react.mjs';
import { angularFrameModel } from './frame-model-angular.mjs';
import { reactFrameModel } from './frame-model-react.mjs';
import { frameShell } from './frame-shell.mjs';
import { adaptReactLocales } from './react-locale-build.mjs';
import { angularExternalI18n } from './angular-external-i18n.mjs';
import {
    angularExternalDelivery,
    localizeRelay,
} from './angular-external-delivery.mjs';
import { adaptAngularExternalTexts } from './angular-external-texts.mjs';
import {
    angularExtractionTarget,
    externalProductTexts,
} from './external-product-texts.mjs';
import { composedSession } from '../core/session-protocol.mjs';
import {
    assertShellThemeColors,
    themeExports,
    themeZone,
} from './shell-theme-wiring.mjs';
// Lot 2 (conception v5, V5.1) : disposition d'une appli EXTÉRIEURE en trois
// racines, structure neutre et contenu natif par pile. La coque
// (`apps/<app>`) garde tout ce qui porte une forme du préfixe ; le socle
// (`libs/<app>-socle`, arbre exact) reçoit la session et, plus tard, tout le
// code publié ; l'interface (`libs/<app>-interface`) n'a de possédé que sa
// configuration et sa carte des pages, ses amorces de page étant libres. Le
// mode interne (sans `--target-root`) garde sa disposition à une racine.
import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { canonicalizeGeneratedFiles } from '../core/canonicalize-generated.mjs';
import {
    appTag,
    COQUE_TAG,
    coqueRoot,
    EMPTY_PAGE_MODULE,
    INTERFACE_ENTRY,
    INTERFACE_FRAME_DIR,
    INTERFACE_FREE_DIR,
    INTERFACE_PAGES_DIR,
    interfaceAlias,
    interfaceRoot,
    PAGE_MODULE,
    SOCLE_COQUE_ENTRY,
    SOCLE_ENTRY,
    SOCLE_FRAME_DIR,
    SOCLE_JOURNAL,
    SOCLE_CLIENT_DIR,
    SOCLE_PAGES_DIR,
    SOCLE_THEME_DIR,
    SOCLE_SESSION_DIR,
    socleAlias,
    socleCoqueAlias,
    socleLibraryName,
    socleRoot,
} from '../core/socle-names.mjs';

export { checkSocleDependency, libraryProject, projectEslint };

export { LIBRARY_FILES, SPEC_FILE };
export const hasSpecs = (paths) => paths.some((path) => SPEC_FILE.test(path));

export const coquePaths = (appName) => localPaths(appName, false);

export const coqueSpecifiers = (appName) => ({
    socle: socleAlias(appName),
    coque: socleCoqueAlias(appName),
    pages: interfaceAlias(appName),
});

export const coqueTags = (appName, experienceId) => [
    COQUE_TAG,
    `experience:${experienceId}`,
    appTag(appName),
];

// C-A3 : en React, la cible `test` est INFÉRÉE par `@nx/vitest` dès qu'une
// configuration Vite existe ; L-5 s'y réalise donc par le RENDU conditionnel
// de `vite.config.mts`, porteur de la section `test` et de
// `resolve.tsconfigPaths`.
function libraryViteConfig(root, name) {
    return `/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/${root}',
    plugins: [react()],
    resolve: { tsconfigPaths: true },
    test: {
        name: ${JSON.stringify(name)},
        watch: false,
        globals: true,
        environment: 'jsdom',
        include: ['src/**/*.spec.{ts,tsx}'],
        reporters: ['default'],
    },
}));
`;
}

// TypeScript 6.0.3 : avec `outDir` et sans `rootDir`, un fichier importé hors
// du dossier du tsconfig est refusé TS6059, même sans émettre (mesuré). Les
// trois projets d'une appli s'importent par leurs alias : `rootDir` est la
// racine du produit, calculée depuis celle du projet.
export const productRootDir = (root) => posix.relative(root, '.');

// Feuille importée par une page React pour son seul effet
// (`import './page.css'`) : TypeScript 6.0 la refuse sans déclaration
// (TS2882). L'interface la reçoit, close : ni valeur exportée, ni les formes
// d'import de Vite (`?raw`, images) qu'ouvrirait `vite/client`.
const styleTypes = (profile, layer) =>
    profile === 'react-spa' && layer === 'interface'
        ? { 'styles.d.ts': "declare module '*.css' {}\n" }
        : {};

export function libraryTsconfigs({ profile, specs, root, layer }) {
    const angular = profile === 'angular-pwa';
    const rootDir = productRootDir(root);
    const references = [{ path: './tsconfig.lib.json' }];
    // Les parcours ont le projet racine que lit Playwright. Cette référence
    // le donne aussi à l'éditeur et au lint, qui partent du dossier.
    if (layer === 'interface')
        references.push({ path: posix.join(rootDir, 'tsconfig.e2e.json') });
    if (specs) references.push({ path: './tsconfig.spec.json' });
    const files = {
        'tsconfig.json': json(
            angular
                ? {
                      extends: '../../tsconfig.base.json',
                      compilerOptions: {
                          ...angularCompiler,
                      },
                      angularCompilerOptions: {
                          ...angularTemplates,
                      },
                      files: [],
                      include: [],
                      references,
                  }
                : {
                      extends: '../../tsconfig.base.json',
                      compilerOptions: {
                          ...reactCompiler,
                      },
                      files: [],
                      include: [],
                      references,
                  }
        ),
        'tsconfig.lib.json': json(
            angular
                ? {
                      extends: './tsconfig.json',
                      compilerOptions: {
                          outDir: '../../dist/out-tsc',
                          rootDir,
                          types: ['@angular/localize'],
                      },
                      include: LIBRARY_FILES.angular,
                      exclude: LIBRARY_FILES.angularExcluded,
                  }
                : {
                      extends: './tsconfig.json',
                      compilerOptions: {
                          outDir: '../../dist/out-tsc',
                          rootDir,
                      },
                      include: [
                          ...LIBRARY_FILES.react,
                          ...Object.keys(styleTypes(profile, layer)),
                      ],
                      exclude: LIBRARY_FILES.reactExcluded,
                  }
        ),
    };
    if (specs)
        files['tsconfig.spec.json'] = json(
            angular
                ? {
                      extends: './tsconfig.json',
                      compilerOptions: {
                          outDir: '../../dist/out-tsc',
                          rootDir,
                          types: ['vitest/globals', '@angular/localize'],
                      },
                      include: LIBRARY_FILES.angularTest,
                  }
                : {
                      extends: './tsconfig.json',
                      compilerOptions: {
                          outDir: '../../dist/out-tsc',
                          rootDir,
                          types: ['vitest/globals', 'vite/client', 'node'],
                      },
                      include: LIBRARY_FILES.reactTest,
                  }
        );
    return files;
}

// API publique du socle (V3.4 point 3, V5.4) : la session publique de l'appli
// (état, déconnexion, menu) et, PAR PAGE de l'expérience, l'espace de noms de
// son module de page. Lot 2, étape D, commit 12 : en React, la session
// publique est lue par ses hooks ; le socle lui-même (transport) n'en sort
// pas.
const PUBLIC_SESSION = Object.freeze({
    'angular-pwa': [
        `export { ApplicationSession } from './session/session.store';`,
    ],
    'react-spa': [
        `export { useApplicationSession, useSessionSnapshot } from './session/session.context';`,
    ],
});
// Interface libre (ADR 0118) : le moteur du cadre et de la connexion, pour
// l'interface qui les dessine ; la coque n'en reçoit que ce qui les monte.
const FRAME = './cadre/frame';
const SIGN_IN = './cadre/sign-in';
const PUBLIC_FRAME = Object.freeze({
    'angular-pwa': (session, signIn) => [
        `export { ApplicationFrame${session ? ', FrameContent, FrameMenuButton' : ''} } from '${FRAME}';`,
        `export type { FrameLanguage${session ? ', FrameMenuItem' : ''} } from '${FRAME}';`,
        ...(signIn
            ? [
                  `export { injectSignIn, SignInForm, SignInInput, SignInTitle } from '${SIGN_IN}';`,
                  `export type { SignIn, SignInField } from '${SIGN_IN}';`,
              ]
            : []),
    ],
    'react-spa': (session, signIn) => [
        `export { useFrame } from '${FRAME}';`,
        `export type { Frame, FrameLanguage${session ? ', FrameMenuItem' : ''} } from '${FRAME}';`,
        ...(signIn
            ? [
                  `export { useSignIn } from '${SIGN_IN}';`,
                  `export type { SignIn, SignInField } from '${SIGN_IN}';`,
              ]
            : []),
    ],
});
const COQUE_FRAME = Object.freeze({
    'angular-pwa': (session) =>
        `export { ApplicationFrame${session ? ', FrameContent' : ''} } from '${FRAME}';\n`,
    'react-spa': (session) =>
        `export { FrameProvider${session ? ', useFrame' : ''} } from '${FRAME}';\n`,
});
function socleIndex(profile, pages, session, frame) {
    const lines = ["export { debug, info, warn } from './journal';"];
    if (session) lines.push(...PUBLIC_SESSION[profile]);
    if (frame)
        lines.push(
            ...PUBLIC_FRAME[profile](
                Boolean(session),
                Object.hasOwn(frame, 'sign-in.ts')
            )
        );
    for (const page of pages)
        lines.push(
            `export * as ${page.id} from './${posix.relative('src', `${SOCLE_PAGES_DIR}/${page.id}/${posix.dirname(PAGE_MODULE)}`)}';`
        );
    return `${lines.join('\n')}\n`;
}

// Entrée réservée à la coque (V3.7.10) : les fournisseurs du socle (la session
// et son intercepteur, seul point de passage des requêtes, jamais exporté ;
// les points d'accès du relais), la garde de route et la configuration de
// session. Sans session, rien à fournir. Les points d'accès du relais ne sont
// fournis que si le module de relais est rendu (`relay-endpoints.ts`).
const RELAY_MODULE = 'relay-endpoints';
// React (étape D, commit 12) : la création du socle (session reprise de
// l'onglet, au module de la coque), son fournisseur, la garde de route et la
// configuration de session ; commit 13 : les liaisons du relais, que la coque
// passe à `createSocle`, si le module de relais est rendu.
const reactSocleCoque = (
    relay
) => `export { createSocle, SocleProvider } from './session/session.context';
export { SessionGuard } from './session/session.guard';
export { SESSION_CONFIGURATION } from './session/session.store';
${relay ? `export { relayEndpoints } from './session/${RELAY_MODULE}';\n` : ''}`;
function socleCoque(profile, session) {
    if (!session) return 'export {};\n';
    const relay = Object.hasOwn(session, `${RELAY_MODULE}.ts`);
    if (profile === 'react-spa') return reactSocleCoque(relay);
    return `import { provideHttpClient, withInterceptors } from '@angular/common/http';
import type { EnvironmentProviders, Provider } from '@angular/core';

${relay ? `import { RELAY_ENDPOINTS } from './session/${RELAY_MODULE}';\n` : ''}import { applicationSessionInterceptor } from './session/session.interceptor';
import {RESPONSE_LIMIT,responseLimit} from './session/response-limits';
import { ApplicationSession } from './session/session.store';
import { APPLICATION_SESSION } from './session/session.types';

export { applicationSessionGuard } from './session/session.guard';
export { SESSION_CONFIGURATION } from './session/session.store';
export { SESSION_STORAGE_KEY } from './session/session.types';

export function provideSocle(options:{responseBytesLimit?:number}={}): (Provider | EnvironmentProviders)[] {
    return [
        {provide:RESPONSE_LIMIT,useValue:responseLimit(options.responseBytesLimit)},
        provideHttpClient(withInterceptors([applicationSessionInterceptor])),
        { provide: APPLICATION_SESSION, useExisting: ApplicationSession },${relay ? '\n        RELAY_ENDPOINTS,' : ''}
    ];
}
`;
}

// Carte des pages de l'interface (V5.1 règle 6) : un chargeur paresseux par
// page, vers son amorce (ou la page que l'IA a écrite au même module), et le
// cadre de l'application.
const FRAME_ENTRY = Object.freeze({
    'angular-pwa':
        "export { CadreComponent } from './cadre/cadre.component';\n",
    'react-spa':
        "export const cadre = () => import('./cadre/cadre').then((m) => m.Cadre);\n",
});
export function interfaceIndex(profile, pages) {
    const loaders = pages.map((page) =>
        profile === 'angular-pwa'
            ? `    ${page.id}: () => import('./pages/${page.id}/page.component').then((m) => m.PageComponent),`
            : `    ${page.id}: () => import('./pages/${page.id}/page').then((m) => m.Page),`
    );
    return `${FRAME_ENTRY[profile]}export const pages = {\n${loaders.join('\n')}\n};\n`;
}

// Chemins relatifs à la racine de chaque bibliothèque → chemins du produit.
const under = (root, files) =>
    Object.fromEntries(
        Object.entries(files).map(([path, content]) => [
            `${root}/${path}`,
            content,
        ])
    );

// Disposition d'une appli extérieure. `coque` : fichiers de la coque, relatifs
// à `apps/<app>` ; `session` : fichiers de session, relatifs au dossier de
// session du socle ; `seeds` : amorces de page de l'interface, relatives à son
// dossier de pages. Rend `{ owned, seeds }`, chemins relatifs au produit :
// `owned` entre dans l'inventaire de l'appli, `seeds` jamais.
export function layoutExternalProduct({
    profile,
    appName,
    pages,
    coque,
    session,
    revocation,
    client,
    theme,
    texts,
    seeds,
    frame,
}) {
    const socle = socleRoot(appName);
    const ui = interfaceRoot(appName);
    const socleSources = {
        [SOCLE_JOURNAL]: socleJournal(profile),
        [SOCLE_ENTRY]: socleIndex(
            profile,
            pages,
            Boolean(session),
            frame?.engine
        ),
        [SOCLE_COQUE_ENTRY]:
            (session ? PUBLIC_SESSION[profile].join('\n') + '\n' : '') +
            (frame ? COQUE_FRAME[profile](Boolean(session)) : '') +
            socleCoque(profile, session),
    };
    const closing = lazyRevocation(profile, revocation, client);
    if (closing) socleSources[`${SOCLE_SESSION_DIR}/revocation.ts`] = closing;
    for (const [path, content] of Object.entries(frame?.engine ?? {}))
        socleSources[`${SOCLE_FRAME_DIR}/${path}`] = content;
    Object.assign(socleSources, externalProductTexts(profile, texts));
    if (texts && profile === 'react-spa')
        for (const entry of [SOCLE_ENTRY, SOCLE_COQUE_ENTRY])
            socleSources[entry] +=
                "export { m, LOCALE } from './i18n/messages';\n";
    if (theme) {
        Object.assign(socleSources, themeZone(profile, theme));
        const css =
            profile === 'react-spa' ? "import './theme/theme.css';\n" : '';
        socleSources[SOCLE_ENTRY] =
            css +
            socleSources[SOCLE_ENTRY] +
            themeExports(profile, 'interface');
        socleSources[SOCLE_COQUE_ENTRY] =
            css +
            socleSources[SOCLE_COQUE_ENTRY] +
            themeExports(profile, 'coque');
    }
    for (const [path, content] of Object.entries(session ?? {}))
        socleSources[`${SOCLE_SESSION_DIR}/${path}`] = content;
    for (const [path, content] of Object.entries(client ?? {}))
        socleSources[`${SOCLE_CLIENT_DIR}/${path}`] = content;
    for (const page of pages)
        socleSources[`${SOCLE_PAGES_DIR}/${page.id}/${PAGE_MODULE}`] =
            EMPTY_PAGE_MODULE;
    const socleSpecs = hasSpecs(Object.keys(socleSources));
    const socleFiles = {
        'project.json': libraryProject({
            profile,
            appName,
            layer: 'socle',
            root: socle,
            specs: socleSpecs,
            localized: Boolean(texts),
        }),
        ...libraryTsconfigs({ profile, specs: socleSpecs, root: socle }),
        'eslint.config.mjs': projectEslint({
            profile,
            layer: 'socle',
            appName,
            root: socle,
        }),
        ...socleSources,
    };
    if (profile === 'react-spa' && socleSpecs)
        socleFiles['vite.config.mts'] = libraryViteConfig(
            socle,
            socleLibraryName(appName)
        );
    const interfaceSeeds = {
        ...under(`${ui}/${INTERFACE_FRAME_DIR}`, frame?.model ?? {}),
        ...under(`${ui}/${INTERFACE_PAGES_DIR}`, seeds),
    };
    checkInterfaceFiles(
        profile,
        `${ui}/${INTERFACE_FREE_DIR}/`,
        Object.keys(interfaceSeeds),
        externalFailure
    );
    // L'interface n'a aucune spec à sa création : pas de cible `test` (L-5) ;
    // le lot 7 la crée avec la première spec.
    const interfaceFiles = {
        'project.json': libraryProject({
            profile,
            appName,
            layer: 'interface',
            root: ui,
            specs: false,
            localized: Boolean(texts),
        }),
        ...libraryTsconfigs({
            profile,
            specs: false,
            root: ui,
            layer: 'interface',
        }),
        ...styleTypes(profile, 'interface'),
        [STYLELINT_CONFIG]: renderSourceStylelint(),
        [COMPILED_CONFIG]: renderCompiledStylelint(),
        'eslint.config.mjs': projectEslint({
            profile,
            layer: 'interface',
            appName,
            root: ui,
        }),
        ...renderAdvice(profile, appName),
        [INTERFACE_ENTRY]: interfaceIndex(profile, pages),
    };
    bindInterface(interfaceFiles, appName);
    return {
        owned: {
            ...under(coqueRoot(appName), coque),
            ...under(socle, socleFiles),
            ...under(ui, interfaceFiles),
        },
        seeds: interfaceSeeds,
    };
}

const sha256 = (content) => createHash('sha256').update(content).digest('hex');

// Interface libre (ADR 0118) : le moteur, au socle ; le modèle du cadre et de
// la page de connexion par code, amorces de l'interface ; la coque qui monte le
// cadre.
function applicationFrame(profile, coque, aliases, application) {
    const content = frameContent(application);
    const angular = profile === 'angular-pwa';
    const model = (angular ? angularFrameModel : reactFrameModel)(
        content,
        aliases
    );
    return {
        engine: (angular ? angularFrameEngine : reactFrameEngine)(content),
        model: model.frame,
        signIn: Object.fromEntries(
            Object.entries(model.signIn).map(([path, text]) => [
                `${content.signIn.pageId}/${path}`,
                text,
            ])
        ),
        shell: frameShell(profile, content, coque, aliases),
    };
}

const SESSION_SOURCES = 'src/app/session/';
const PAGE_SOURCE = /^src\/app\/pages\/(page_[a-f0-9]{16})\/(.+)$/;

// Partition d'une coque rendue à une racine : la session (au socle), les
// amorces de page (à l'interface), la coque. Une seule règle, lue aussi par
// la coque React pour sa section `test` de Vite (L-5).
export function partitionShellFiles(files) {
    const coque = {};
    const session = {};
    const seeds = {};
    for (const [path, content] of Object.entries(files)) {
        const page = PAGE_SOURCE.exec(path);
        if (path.startsWith(SESSION_SOURCES))
            session[path.slice(SESSION_SOURCES.length)] = content;
        else if (page) seeds[`${page[1]}/${page[2]}`] = content;
        else coque[path] = content;
    }
    return { coque, session, seeds };
}

// Coque extérieure rendue à une racine (même rendu que le mode interne, plus
// les adaptations extérieures) → trois racines. La session va au socle, les
// amorces de page à l'interface (hors inventaire) ; la coque garde le reste,
// porte les tags de l'appli, des chemins re-basés vers les bibliothèques
// (§V4.4) et l'accroche de leur vérification de types (index 7 de la v4), et
// n'a de cible `test` que si elle garde une spec (L-5 : une coque à session
// n'en a plus). Chemins du résultat relatifs au produit.
export async function externalShellProduct({
    profile,
    files,
    appName,
    prefix,
    pages,
    experience,
    designPath,
    designSha256,
    sources,
    theme,
    texts,
    client,
    design,
    challenge,
    refresh,
}) {
    const { coque, session, seeds } = partitionShellFiles(files);
    const project = JSON.parse(coque['project.json']);
    project.implicitDependencies = [socleLibraryName(appName)];
    project.tags = coqueTags(appName, experience.id);
    // Commit 2 : ESLint de la coque (frontières) et `check-socle` avant son
    // `lint` (L-1).
    coque['eslint.config.mjs'] = projectEslint({
        profile,
        layer: 'coque',
        appName,
        root: coqueRoot(appName),
    });
    project.targets.lint = {
        ...project.targets.lint,
        dependsOn: [checkSocleDependency(appName)],
    };
    project.targets.build.dependsOn = [
        ...new Set([...(project.targets.build.dependsOn ?? []), '^typecheck']),
    ];
    const tsconfig = JSON.parse(coque['tsconfig.json']);
    tsconfig.compilerOptions.paths = coquePaths(appName);
    if (!hasSpecs(Object.keys(coque))) {
        delete project.targets.test;
        delete coque['tsconfig.spec.json'];
        tsconfig.references = tsconfig.references.filter(
            (reference) => reference.path !== './tsconfig.spec.json'
        );
    }
    for (const name of ['tsconfig.app.json', 'tsconfig.spec.json'])
        if (coque[name]) {
            const config = JSON.parse(coque[name]);
            if (name === 'tsconfig.app.json')
                config.compilerOptions.paths = {
                    ...tsconfig.compilerOptions.paths,
                    ...localPaths(appName, true),
                };
            config.compilerOptions.rootDir = productRootDir(coqueRoot(appName));
            coque[name] = json(config);
        }
    const hasSession = Boolean(experience.session);
    if (texts && profile === 'angular-pwa') {
        project.targets['extract-i18n'] = angularExtractionTarget(appName);
        adaptAngularExternalTexts(coque, project, texts, pages);
        angularExternalI18n(project, appName, texts.catalog);
        angularExternalDelivery(coque, texts.catalog, prefix, hasSession);
    }
    if (texts && profile === 'react-spa') {
        adaptReactLocales(coque, project, appName, texts.catalog);
        coque['src/main.tsx'] =
            `import { LOCALE } from '${socleCoqueAlias(appName)}';\n` +
            coque['src/main.tsx'];
        localizeRelay(coque, texts.catalog, prefix);
    }
    let bootColors = {};
    if (texts && theme) {
        const root = coqueRoot(appName);
        bootColors = wireBootScreen(coque, profile, project, root);
    }
    const frame = applicationFrame(profile, coque, coqueSpecifiers(appName), {
        design,
        experience,
        challenge,
        refresh,
    });
    Object.assign(coque, frame.shell);
    coque['src/styles.scss'] += PAGE_FAILURE_STYLES;
    const pending = {};
    for (const [path, content] of Object.entries(frame.signIn)) {
        if (Object.hasOwn(seeds, path)) pending[path] = seeds[path];
        seeds[path] = content;
    }
    coque['project.json'] = json(project);
    coque['tsconfig.json'] = json(tsconfig);
    const { owned, seeds: interfaceSeeds } = layoutExternalProduct({
        profile,
        appName,
        pages,
        coque,
        session: experience.session ? session : undefined,
        revocation: composedSession(experience.session)?.logout_operation_ref,
        theme,
        texts,
        client,
        seeds,
        frame,
    });
    Object.assign(
        owned,
        renderPagesApp({
            appName,
            design,
            experience,
            challenge,
            prefix,
            profile,
        })
    );
    // Lot 2, commit 11 : les fichiers du client arrivent canoniques, mis en
    // forme une fois à leur chemin du produit (`core/application-client.mjs`).
    if (theme)
        assertShellThemeColors(
            { ...owned, ...interfaceSeeds },
            theme,
            `${socleRoot(appName)}/${SOCLE_THEME_DIR}/theme.css`,
            bootColors
        );
    const clientBase = `${socleRoot(appName)}/${SOCLE_CLIENT_DIR}/`;
    const canonical = {
        ...owned,
        ...(await canonicalizeGeneratedFiles(
            Object.fromEntries(
                Object.entries({ ...owned, ...interfaceSeeds }).filter(
                    ([path]) => !path.startsWith(clientBase)
                )
            )
        )),
    };
    const product = Object.fromEntries(
        Object.keys(owned).map((path) => [path, canonical[path]])
    );
    const seedFiles = Object.fromEntries(
        Object.keys(interfaceSeeds).map((path) => [path, canonical[path]])
    );
    // Inventaire de l'appli : chemins RELATIFS AU PRODUIT (V3.1 point 4), sur
    // les trois racines ; les amorces n'y entrent jamais.
    const artifacts = Object.entries(product)
        .map(([path, content]) => ({
            path,
            bytes: Buffer.byteLength(content),
            sha256: sha256(content),
        }))
        .sort((left, right) => left.path.localeCompare(right.path));
    const manifest = {
        schema_version: '1.0.0',
        kind: 'application-shell-manifest',
        app_name: appName,
        profile,
        design_ref: { path: designPath, sha256: designSha256 },
        sources,
        experience_id: experience.id,
        generated_files: artifacts,
        tree_sha256: sha256(
            artifacts
                .map((entry) => `${entry.path}\0${entry.sha256}`)
                .join('\0')
        ),
    };
    // Amorce d'attente que le modèle de la connexion remplace : `update-app` la
    // reconnaît dans un produit créé avant lui.
    const pendingFiles = await canonicalizeGeneratedFiles(
        under(`${interfaceRoot(appName)}/${INTERFACE_PAGES_DIR}`, pending)
    );
    const manifestPath = appManifestPath(appName);
    product[manifestPath] = (
        await canonicalizeGeneratedFiles({ [manifestPath]: json(manifest) })
    )[manifestPath];
    return {
        files: product,
        seeds: seedFiles,
        pending: pendingFiles,
        manifest,
        experience,
        pages,
    };
}

// Manifeste d'une appli extérieure, relatif au produit.
export const appManifestPath = (appName) =>
    `${coqueRoot(appName)}/${SIGNATURE_FILES.appManifest}`;
