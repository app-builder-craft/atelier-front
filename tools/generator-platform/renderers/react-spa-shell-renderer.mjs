import { reactCompiler } from '../core/interface-compiler-options.mjs';
import { boundApplicationTexts } from '../core/application-texts.mjs';
import {
    assertShellThemeColors,
    wireShellTheme,
} from './shell-theme-wiring.mjs';
import {
    canonicalPagePath,
    rankedPages,
    routeParameters,
} from '../core/application-page-routes.mjs';
import { applicationRoutePattern } from '../core/application-route-pattern.mjs';
import { createHash } from 'node:crypto';

import { sessionRenderConfiguration } from '../core/application-design-session.mjs';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { canonicalizeGeneratedFiles } from '../core/canonicalize-generated.mjs';
import { productForms } from '../core/product-identity.mjs';
// Contrat de page : une donnée NEUTRE, la même pour les deux piles (lot 2,
// étape D, commit 12 : il porte la configuration de session d'une appli à
// session, que lit le plan de page).
import { pageContract } from './angular-pwa-shell-renderer.mjs';
import { adaptExternalShellFiles } from './application-workspace-renderer.mjs';
import {
    coqueSpecifiers,
    externalShellProduct,
    hasSpecs,
    partitionShellFiles,
} from './external-product-layout.mjs';
import {
    RELAY_FILES,
    renderExternalRelayFiles,
} from './external-relay-renderer.mjs';
import { renderReactApplicationSession } from './react-application-session-renderer.mjs';
import { REACT_SESSION_STYLES } from './react-session-coque.mjs';
import { REACT_SIGN_IN_STYLES } from './session-sign-in-renderer.mjs';

function sha256(content) {
    return createHash('sha256').update(content).digest('hex');
}

function json(value) {
    return `${JSON.stringify(value, null, 2)}\n`;
}

function quoted(value) {
    return JSON.stringify(value);
}

function escapedMarkup(value) {
    return Array.from(
        value,
        (character) => `&#${character.codePointAt(0)};`
    ).join('');
}

const VITE_PLUGINS = '    plugins: [react(), nxReadySignal()],';

// Section `test` de la configuration Vite de la coque. Lot 2, étape D,
// commit 12 : la cible `test` d'un projet React n'est inférée par
// `@nx/vitest` que si cette section existe ; règle L-5, la coque ne la garde
// que si elle garde une spec (une coque à session n'en a plus : sa garde est
// au socle).
const viteTestSection = (root, appName) => `    test: {
        name: ${quoted(appName)},
        watch: false,
        globals: true,
        environment: 'jsdom',
        include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
        reporters: ['default'],
        coverage: {
            reportsDirectory: '../../coverage/${root}',
            provider: 'v8' as const,
        },
    },
`;

function componentName(page) {
    return `Page${page.id.replace(/[^a-zA-Z0-9]/g, '')}`;
}

// Lot 2 (V5.1 règle 6), mode extérieur : chaque page est chargée
// paresseusement par la carte des pages de l'interface (`layout.pages`) ;
// le mode interne garde ses imports statiques.
function renderRoutes(pages, entryPage, layout, localized) {
    const guardImport = pages.some((page) => page.access.mode !== 'public')
        ? "import { AppAccessGate } from './access-policy';\n"
        : '';
    const imports = layout
        ? pages
              .map(
                  (page) =>
                      `const ${componentName(page)} = lazy(() =>\n    import('${layout.pages}').then((module) => module.pages.${page.id}()).then((Page) => ({ default: Page }))\n);`
              )
              .join('\n')
        : pages
              .map(
                  (page) =>
                      `import { ${componentName(page)} } from './pages/${page.id}/page';`
              )
              .join('\n');
    // Lot 2, commit 10 (P-1, V2-P3) : chemin canonique, rang unique.
    const policies = localized
        ? pages
              .filter((page) => page.access.mode !== 'public')
              .map(
                  (page) =>
                      `const ACCESS_${componentName(page)} = ${JSON.stringify(page.access)} as const;`
              )
              .join('\n')
        : '';
    const routes = rankedPages(pages)
        .map((page) => {
            const title = localized
                ? `<RouteTitle value={m[${quoted(page.id + '.route-title')}]()} />`
                : '';
            const element = layout
                ? `<Suspense fallback={null}>${title}<${componentName(page)} /></Suspense>`
                : `<${componentName(page)} />`;
            const guarded =
                page.access.mode === 'public'
                    ? element
                    : `<AppAccessGate policy={${localized ? 'ACCESS_' + componentName(page) : JSON.stringify(page.access)}}>${element}</AppAccessGate>`;
            return `            <Route path=${quoted(canonicalPagePath(page.path))} element={${guarded}} />`;
        })
        .join('\n');

    return `${layout ? "import { lazy, Suspense } from 'react';\n" : ''}import { Navigate, Route, Routes } from 'react-router';

${localized ? `import { m } from '${layout.coque}';\nimport { RouteTitle } from './route-title';\n` : ''}${guardImport}${imports}
${policies}

export function AppRoutes() {
    return (
        <Routes>
${routes}
            <Route path="*" element={<Navigate replace to=${quoted(entryPage.path)} />} />
        </Routes>
    );
}
`;
}

function accessPolicy(forms, layout, localized) {
    return `import type { ReactNode } from 'react';
${localized ? `import { m } from '${layout.coque}';\n` : ''}

export interface AppAccessDecisionPort {
    isAuthenticated(): boolean;
    hasPermission(permission: string): boolean;
}

export interface AppAccessPolicy {
    mode: 'public' | 'authenticated' | 'authorized';
    permissions: readonly string[];
}

declare global {
    interface Window {
        /** Contexte public injecté par le host avant le bootstrap React. */
        ${forms.global}AppAccessContext?: unknown;
    }
}

function denyAll(): AppAccessDecisionPort {
    return Object.freeze({
        isAuthenticated: () => false,
        hasPermission: () => false,
    });
}

export function createBrowserAccessDecision(
    raw: unknown
): AppAccessDecisionPort {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return denyAll();
    }

    const context = raw as Record<string, unknown>;
    const keys = Object.keys(context).sort();
    if (
        keys.length !== 2 ||
        keys[0] !== 'authenticated' ||
        keys[1] !== 'permissions' ||
        context['authenticated'] !== true ||
        !Array.isArray(context['permissions']) ||
        !context['permissions'].every(
            (permission) =>
                typeof permission === 'string' && permission.length > 0
        )
    ) {
        return denyAll();
    }

    const permissions = new Set(context['permissions'] as readonly string[]);
    return Object.freeze({
        isAuthenticated: () => true,
        hasPermission: (permission: string) => permissions.has(permission),
    });
}

export function evaluateAppAccess(
    policy: AppAccessPolicy | null | undefined,
    decision: AppAccessDecisionPort | null
): boolean {
    if (!policy || !Array.isArray(policy.permissions)) return false;
    if (policy.mode === 'public') return policy.permissions.length === 0;
    if (!decision?.isAuthenticated()) return false;
    if (policy.mode === 'authenticated') return policy.permissions.length === 0;
    if (policy.mode !== 'authorized') return false;
    if (policy.permissions.length === 0) return false;
    return policy.permissions.every(
        (permission) =>
            permission.length > 0 && decision.hasPermission(permission)
    );
}

export function AppAccessGate({
    policy,
    children,
}: {
    policy: AppAccessPolicy;
    children: ReactNode;
}) {
    const decision = createBrowserAccessDecision(
        window.${forms.global}AppAccessContext
    );
    if (evaluateAppAccess(policy, decision)) return children;

    return (
        <main tabIndex={-1}>
            <h1>${localized ? "{m['socle.access.denied.title']()}" : 'Accès refusé'}</h1>
            <p>${localized ? "{m['socle.access.denied.body']()}" : 'Vous ne disposez pas des droits nécessaires pour consulter cette page.'}</p>
        </main>
    );
}
`;
}

function accessPolicySpec() {
    return `import { describe, expect, it } from 'vitest';

import {
    createBrowserAccessDecision,
    evaluateAppAccess,
} from './access-policy';
import type { AppAccessDecisionPort } from './access-policy';

function decision(
    authenticated: boolean,
    granted: readonly string[] = []
): AppAccessDecisionPort {
    return {
        isAuthenticated: () => authenticated,
        hasPermission: (permission) => granted.includes(permission),
    };
}

describe('evaluateAppAccess', () => {
    it('autorise une page publique sans port', () => {
        expect(evaluateAppAccess({ mode: 'public', permissions: [] }, null)).toBe(true);
    });

    it('refuse une page connectée sans session', () => {
        expect(evaluateAppAccess({ mode: 'authenticated', permissions: [] }, null)).toBe(false);
        expect(evaluateAppAccess({ mode: 'authenticated', permissions: [] }, decision(false))).toBe(false);
    });

    it('exige toutes les permissions d’une page autorisée', () => {
        const policy = { mode: 'authorized' as const, permissions: ['reports.read', 'reports.write'] };
        expect(evaluateAppAccess({ mode: 'authorized', permissions: [] }, decision(true))).toBe(false);
        expect(evaluateAppAccess(policy, decision(true, ['reports.read']))).toBe(false);
        expect(evaluateAppAccess(policy, decision(true, policy.permissions))).toBe(true);
    });

    it('refuse une politique absente ou incohérente', () => {
        expect(evaluateAppAccess(undefined, decision(true))).toBe(false);
        expect(evaluateAppAccess({ mode: 'public', permissions: ['unexpected'] }, null)).toBe(false);
    });
});

describe('createBrowserAccessDecision', () => {
    it.each([
        undefined,
        null,
        true,
        {},
        { authenticated: false, permissions: [] },
        { authenticated: true, permissions: 'users.create' },
        { authenticated: true, permissions: [''] },
        { authenticated: true, permissions: [1] },
        {
            authenticated: true,
            permissions: ['users.create'],
            unexpected: true,
        },
    ])('échoue fermé pour un contexte absent ou invalide', (raw) => {
        const access = createBrowserAccessDecision(raw);

        expect(access.isAuthenticated()).toBe(false);
        expect(access.hasPermission('users.create')).toBe(false);
    });

    it('expose uniquement les permissions explicites du host', () => {
        const access = createBrowserAccessDecision({
            authenticated: true,
            permissions: ['users.create'],
        });

        expect(access.isAuthenticated()).toBe(true);
        expect(access.hasPermission('users.create')).toBe(true);
        expect(access.hasPermission('users.delete')).toBe(false);
    });
});
`;
}

// Relais de même origine (lot 2, étape D, commit 13) : fichiers possédés de
// la coque (gabarit nginx, en-têtes, validation des amonts, README), liaisons
// de même origine du socle (`relay-endpoints.ts`), que le point d'entrée de
// la coque passe à `createSocle`, et proxy du serveur de développement de
// Vite, lu au SERVICE seulement (ni construction, ni aperçu, ni inférence des
// cibles par Nx, qui résout la configuration en `build`).
const VITE_EXPORT = 'export default defineConfig(() => ({';
const VITE_SERVER = `    server: {
        port: 4200,
        host: '127.0.0.1',
    },`;
const SOCLE_IMPORT = 'import { createSocle, SocleProvider } from ';
const SOCLE_CREATION =
    /const socle = createSocle\(\{ storageKey: ("[^"]*") \}\);/;
function addExternalRelay(files, appName, design, experience, prefix) {
    const relay = renderExternalRelayFiles({
        appName,
        config: sessionRenderConfiguration(design, experience),
        prefix,
        profile: 'react-spa',
    });
    Object.assign(files, relay.files);
    for (const anchor of [VITE_EXPORT, VITE_SERVER])
        if (files['vite.config.mts'].split(anchor).length !== 2)
            throw new Error(
                'application shell: vite.config is not the shell config'
            );
    const main = files['src/main.tsx'];
    if (
        main.split(SOCLE_IMPORT).length !== 2 ||
        (main.match(new RegExp(SOCLE_CREATION.source, 'g')) ?? []).length !== 1
    )
        throw new Error('application shell: main.tsx is not the session entry');
    files['src/main.tsx'] = main
        .replace(
            SOCLE_IMPORT,
            'import { createSocle, relayEndpoints, SocleProvider } from '
        )
        .replace(
            SOCLE_CREATION,
            'const socle = createSocle({ storageKey: $1, endpoints: relayEndpoints() });'
        );
    files['vite.config.mts'] = files['vite.config.mts']
        .replace(
            VITE_EXPORT,
            'export default defineConfig(async ({ command, isPreview }) => ({'
        )
        .replace(
            VITE_SERVER,
            `    server: {
        port: 4200,
        host: '127.0.0.1',
        // Relais de développement : même table de chemins que nginx.
        proxy: command === 'serve' && !isPreview ? (await import('./${RELAY_FILES.devProxy}')).default : undefined,
    },`
        );
}

// Amorce de page. Lot 2, mode extérieur : le module de page de l'interface
// exporte `Page`, nom que lit la carte des pages (V5.1 règle 6). Étape D,
// commit 12 : une appli à session rend sa page dans le `main` de la coque ;
// l'amorce est alors une section (comme l'amorce Angular).
function placeholderPage(page, layout, session = false, localized = false) {
    const element = session ? 'section' : 'main';
    return `${localized ? `import { m } from '${layout.socle}';\n` : ''}export function ${layout ? 'Page' : componentName(page)}() {
    return (
        <${element} tabIndex={-1}>
            <h1>${localized ? `{m[${JSON.stringify(page.id + '.title')}]()}` : escapedMarkup(page.title)}</h1>
            <p>${localized ? "{m['socle.page.pending']()}" : 'Cette page doit être réalisée depuis son contrat validé.'}</p>
        </${element}>
    );
}
`;
}

export async function renderReactSpaShell({
    design,
    experienceId,
    appName,
    designPath,
    designSha256,
    // Lot 2, commit 3 : liaison des sources de l'appli, rendue au manifeste.
    sources = [],
    externalWorkspace = false,
    prefix,
    // Lot 2, étape D, commit 12 : client du socle (`core/application-client.mjs`).
    client,
}) {
    // Lot 2, étape D, commit 12 : la session React naît dans le socle séparé,
    // donc en mode EXTÉRIEUR seulement ; le mode interne la refuse toujours.
    if (
        !externalWorkspace &&
        design.experiences?.find((entry) => entry.id === experienceId)?.session
    )
        throw new Error('APP_SESSION_REACT_UNSUPPORTED');
    // Formes du préfixe du produit (globale du navigateur).
    const forms = productForms(prefix);
    if (!/^[a-z][a-z0-9-]*$/.test(appName ?? ''))
        throw new Error('application shell: app name must be kebab-case');
    if (design.design?.status !== 'approved')
        throw new Error('application shell: design must be approved');
    const experience = design.experiences.find(
        (entry) => entry.id === experienceId
    );
    if (!experience)
        throw new Error(
            `application shell: unknown experience ${experienceId}`
        );
    if (experience.channel !== 'web')
        throw new Error(
            'application shell: react-spa supports only the web channel'
        );
    if (experience.offline_policy !== 'none')
        throw new Error(
            'application shell: react-spa does not claim an offline policy'
        );
    const pageById = new Map(design.pages.map((page) => [page.id, page]));
    const pages = experience.page_ids.map((id) => pageById.get(id));
    if (pages.some((page) => !page))
        throw new Error(
            'application shell: experience contains an unresolved page'
        );
    const entryPage = pageById.get(experience.entry_page_id);
    if (!entryPage || !experience.page_ids.includes(entryPage.id))
        throw new Error(
            'application shell: experience entry page is unresolved'
        );

    const root = `apps/${appName}`;
    // Lot 2 : en mode extérieur, la coque charge les pages par l'alias de
    // l'interface ; le mode interne garde sa disposition à une racine.
    const layout = externalWorkspace ? coqueSpecifiers(appName) : undefined;
    const escapedTitle = escapedMarkup(design.design.title);
    const files = {
        [SIGNATURE_FILES.libraries]: json({
            schema_version: '1.0.0',
            kind: 'app-library-manifest',
            platform: 'react',
            libraries: [],
        }),
        'project.json': json({
            name: appName,
            $schema: '../../node_modules/nx/schemas/project-schema.json',
            sourceRoot: `${root}/src`,
            projectType: 'application',
            tags: ['type:app', `experience:${experience.id}`],
        }),
        'vite.config.mts': `/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/${root}',
    server: {
        port: 4200,
        host: '127.0.0.1',
    },
    preview: {
        port: 4300,
        host: '127.0.0.1',
    },
    plugins: [react(), nxReadySignal()],
    build: {
        outDir: '../../dist/${root}',
        emptyOutDir: true,
        reportCompressedSize: true,
        // Le navigateur doit résoudre light-dark() selon le schéma du socle.
        cssTarget: false,
        commonjsOptions: { transformMixedEsModules: true },
    },
${viteTestSection(root, appName)}}));
`,
        'tsconfig.json': json({
            extends: '../../tsconfig.base.json',
            compilerOptions: {
                ...reactCompiler,
                types: ['vite/client', 'vitest'],
            },
            files: [],
            include: [],
            references: [
                { path: './tsconfig.app.json' },
                { path: './tsconfig.spec.json' },
            ],
        }),
        'tsconfig.app.json': json({
            extends: './tsconfig.json',
            compilerOptions: {
                outDir: '../../dist/out-tsc',
                types: [
                    'node',
                    '@nx/react/typings/cssmodule.d.ts',
                    '@nx/react/typings/image.d.ts',
                    'vite/client',
                ],
            },
            exclude: [
                'src/**/*.spec.ts',
                'src/**/*.test.ts',
                'src/**/*.spec.tsx',
                'src/**/*.test.tsx',
                'vite.config.mts',
            ],
            include: ['src/**/*.ts', 'src/**/*.tsx'],
        }),
        'tsconfig.spec.json': json({
            extends: './tsconfig.json',
            compilerOptions: {
                outDir: '../../dist/out-tsc',
                types: [
                    'vitest/globals',
                    'vitest/importMeta',
                    'vite/client',
                    'node',
                    'vitest',
                    '@nx/react/typings/cssmodule.d.ts',
                    '@nx/react/typings/image.d.ts',
                ],
            },
            include: [
                'vite.config.mts',
                'src/**/*.test.ts',
                'src/**/*.spec.ts',
                'src/**/*.test.tsx',
                'src/**/*.spec.tsx',
                'src/**/*.d.ts',
            ],
        }),
        'eslint.config.mjs': `import reactHooks from 'eslint-plugin-react-hooks';
import baseConfig from '../../eslint.config.mjs';

export default [
    ...baseConfig,
    {
        files: ['**/*.ts', '**/*.tsx'],
        plugins: reactHooks.configs.flat.recommended.plugins,
        rules: reactHooks.configs.flat.recommended.rules,
    },
];
`,
        'index.html': `<!doctype html>
<html lang="fr">
    <head>
        <meta charset="utf-8" />
        <title>${escapedTitle}</title>
        <base href="/" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    </head>
    <body>
        <div id="root"></div>
        <noscript>JavaScript est nécessaire pour utiliser cette application.</noscript>
        <script type="module" src="/src/main.tsx"></script>
    </body>
</html>
`,
        'public/icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="${escapedTitle}">
    <rect width="512" height="512" rx="96" fill="#0b5d3b" />
    <path d="M148 270l70 70 150-168" fill="none" stroke="#fff" stroke-width="44" stroke-linecap="round" stroke-linejoin="round" />
</svg>
`,
        'src/main.tsx': `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';

import { App } from './app/app';
import './styles.scss';

const container = document.getElementById('root');
if (!container) throw new Error("L'élément racine #root est absent.");

createRoot(container).render(
    <StrictMode>
        <BrowserRouter>
            <App />
        </BrowserRouter>
    </StrictMode>
);
`,
        'src/app/app.tsx': `import { AppRoutes } from './app.routes';

export function App() {
    return <AppRoutes />;
}
`,
        'src/app/app.routes.tsx': renderRoutes(
            pages,
            entryPage,
            layout,
            Boolean(boundApplicationTexts(design))
        ),
        'src/app/access-policy.tsx': accessPolicy(
            forms,
            layout,
            Boolean(boundApplicationTexts(design))
        ),
        'src/app/access-policy.spec.ts': accessPolicySpec(),
        'src/styles.scss': 'body { margin: 0; }\n',
    };
    if (experience.session) {
        // Session gardée dans l'onglet dès la naissance du socle React
        // (cadrage § 22, V3.7) ; la garde d'accès sans session sort, comme en
        // Angular. P-A4 : routes selon le motif 1.3.0 si une page en porte.
        Object.assign(
            files,
            await renderReactApplicationSession({
                challenge: client?.challenge,
                design,
                experience,
                prefix,
                appName,
                layout,
                routePattern: applicationRoutePattern(
                    pages.some((page) => routeParameters(page.path).length)
                        ? 'page13'
                        : 'page'
                ).source,
            })
        );
        delete files['src/app/access-policy.tsx'];
        delete files['src/app/access-policy.spec.ts'];
        files['src/styles.scss'] +=
            REACT_SESSION_STYLES +
            (client?.challenge ? REACT_SIGN_IN_STYLES : '');
        // Lot 2, étape D, commit 13 (v1 § 12.5) : relais de même origine
        // (topologie A), comme la coque Angular à session ; la session React
        // n'existe qu'en mode extérieur.
        addExternalRelay(files, appName, design, experience, prefix);
    }
    for (const page of pages) {
        files[`src/app/pages/${page.id}/page.tsx`] = placeholderPage(
            page,
            layout,
            Boolean(experience.session),
            Boolean(boundApplicationTexts(design))
        );
        files[`${SIGNATURE_FILES.pages}/${page.id}.json`] = json(
            pageContract(design, experience, page, designPath, designSha256)
        );
    }
    const theme = wireShellTheme(files, {
        profile: 'react-spa',
        appName,
        design,
        externalWorkspace,
        alias: layout?.coque,
    });
    if (externalWorkspace) {
        // V3.4 point 7 : la coque résout les deux alias par l'option native de
        // Vite (le greffon `nxViteTsPaths()` est inerte à la version installée).
        // Lot 2, étape D, commit 13 : AVANT l'adaptation extérieure, qui
        // complète la ligne des greffons (politique de sécurité de contenu).
        if (files['vite.config.mts'].split(VITE_PLUGINS).length !== 2)
            throw new Error(
                'application shell: vite.config is not the shell config'
            );
        files['vite.config.mts'] = files['vite.config.mts'].replace(
            VITE_PLUGINS,
            `${VITE_PLUGINS}\n    resolve: { tsconfigPaths: true },`
        );
        adaptExternalShellFiles(files, {
            profile: 'react-spa',
            appName,
            prefix,
        });
        // L-5 : sans spec dans la coque, pas de section `test`, donc aucune
        // cible `test` inférée pour elle.
        if (!hasSpecs(Object.keys(partitionShellFiles(files).coque))) {
            const section = viteTestSection(root, appName);
            if (files['vite.config.mts'].split(section).length !== 2)
                throw new Error(
                    'application shell: vite.config test section is not unique'
                );
            files['vite.config.mts'] = files['vite.config.mts'].replace(
                section,
                ''
            );
        }
        return externalShellProduct({
            profile: 'react-spa',
            files,
            appName,
            prefix,
            pages,
            experience,
            designPath,
            designSha256,
            sources,
            client: client?.files,
            theme,
            texts: boundApplicationTexts(design),
        });
    }
    if (theme) assertShellThemeColors(files, theme);
    const canonicalFiles = await canonicalizeGeneratedFiles(
        Object.fromEntries(
            Object.entries(files).map(([path, content]) => [
                `${root}/${path}`,
                content,
            ])
        )
    );
    for (const path of Object.keys(files)) {
        files[path] = canonicalFiles[`${root}/${path}`];
    }
    const artifacts = Object.entries(files)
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
        profile: 'react-spa',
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
    const canonicalManifest = await canonicalizeGeneratedFiles({
        [`${root}/${SIGNATURE_FILES.appManifest}`]: json(manifest),
    });
    files[SIGNATURE_FILES.appManifest] =
        canonicalManifest[`${root}/${SIGNATURE_FILES.appManifest}`];
    return { files, manifest, experience, pages };
}
