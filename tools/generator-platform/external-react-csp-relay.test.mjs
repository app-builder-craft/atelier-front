// Lot 2, étape D, commit 13 (conception v1 § 12.5 ; index v5 : `form-action
// 'none'` dès la naissance de la politique React) : politique de sécurité de
// contenu PAR PROFIL et relais de même origine du produit React. Oracles
// écrits ici : les deux politiques en clair. Rendus exécutés : l'expression
// du greffon de développement sur `index.html` RENDU, les liaisons du relais
// sous une adresse fictive, le proxy de développement de Vite. La preuve en
// navigateur (build de production servi par le relais) tourne en CI
// (`check:nginx-relay-browser`).
import { SERVICE_WORKER_POLICY } from './core/socle-names.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import ts from 'typescript';

import { nativeRunLabels } from './core/application-native-controls.mjs';
import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { verifyGeneratedTree } from './core/external-application-paths.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { relayFixture } from './check-nginx-relay.mjs';
import { renderAngularPwaShell } from './renderers/angular-pwa-shell-renderer.mjs';
import {
    cspMetaElement,
    EXTERNAL_CSP_HEADER_PATH,
    EXTERNAL_CSP_PROFILES,
    externalCspDirectives,
    externalCspHeader,
    externalCspMeta,
    renderCspHeaderTemplate,
    withCspMeta,
} from './renderers/external-content-security-policy.mjs';
import {
    RELAY_FILES,
    relayEnvshPath,
    relayServiceTable,
    renderExternalRelayFiles,
} from './renderers/external-relay-renderer.mjs';
import { renderReactSpaShell } from './renderers/react-spa-shell-renderer.mjs';
import {
    applicationDesign,
    FIXTURE_PREFIX,
} from './test-support/application-design-fixture.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';
import {
    installMetadataOnly,
    prepareFixture,
} from './test-support/external-application-fixture.mjs';
import {
    SESSION_FIXTURE_DOMAINS,
    sessionShellOptions,
    writeExternalSessionDesign,
} from './test-support/external-session-fixture.mjs';

// Oracles : les deux politiques, en clair, au préfixe des produits fictifs.
const COMMON = [
    "default-src 'self'",
    "script-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'self'",
    "require-trusted-types-for 'script'",
];
const policy = (style, trusted) =>
    [
        ...COMMON.slice(0, 2),
        `style-src ${style}`,
        ...COMMON.slice(2),
        `trusted-types ${trusted}`,
    ].join('; ');
const META = {
    'angular-pwa': policy(
        "'self' 'unsafe-inline'",
        `angular angular#bundler ${SERVICE_WORKER_POLICY}`
    ),
    'react-spa': policy("'self'", "'none'"),
};
const APP = 'app';
const coque = (path) => `apps/${APP}/${path}`;
const socle = (path) => `libs/${APP}-socle/src/${path}`;

test('politique par profil : oracles en clair, en-tête = meta + frame-ancestors, profil obligatoire', () => {
    assert.deepEqual(EXTERNAL_CSP_PROFILES, ['angular-pwa', 'react-spa']);
    for (const profile of EXTERNAL_CSP_PROFILES) {
        assert.equal(
            externalCspMeta(FIXTURE_PREFIX, profile),
            META[profile],
            `politique ${profile}`
        );
        assert.equal(
            externalCspHeader(FIXTURE_PREFIX, profile),
            `${META[profile]}; frame-ancestors 'none'`,
            `en-tête ${profile}`
        );
        assert.ok(
            Object.isFrozen(externalCspDirectives(FIXTURE_PREFIX, profile))
        );
    }
    // React : aucun mot-clé `unsafe-*`, aucun joker, aucune origine nommée.
    assert.doesNotMatch(META['react-spa'], /unsafe-|\*|https?:|\/\//);
    assert.match(
        renderCspHeaderTemplate(FIXTURE_PREFIX, 'react-spa'),
        /balise meta de index\.html,/
    );
    assert.match(
        renderCspHeaderTemplate(FIXTURE_PREFIX, 'angular-pwa'),
        /balise meta de src\/index\.html,/
    );
    const html = '<head>\n    <meta charset="utf-8" />\n</head>';
    for (const profile of [undefined, 'internal', 'angular'])
        for (const call of [
            () => externalCspDirectives(FIXTURE_PREFIX, profile),
            () => externalCspMeta(FIXTURE_PREFIX, profile),
            () => externalCspHeader(FIXTURE_PREFIX, profile),
            () => cspMetaElement(FIXTURE_PREFIX, profile),
            () => withCspMeta(html, FIXTURE_PREFIX, profile),
            () => renderCspHeaderTemplate(FIXTURE_PREFIX, profile),
        ])
            assert.throws(
                call,
                /no content security policy for profile/,
                `profil ${profile} admis`
            );
});

// Conception sans session, au canal web sans hors-ligne (coque React).
const plainDesign = () => {
    const design = applicationDesign('a'.repeat(64), 'b'.repeat(64));
    for (const experience of design.experiences)
        experience.offline_policy = 'none';
    return design;
};

async function renderReact(design, externalWorkspace = true) {
    return (
        await renderReactSpaShell({
            design,
            experienceId: design.experiences[0].id,
            appName: APP,
            designPath: 'descriptions/app.json',
            designSha256: 'c'.repeat(64),
            externalWorkspace,
            prefix: FIXTURE_PREFIX,
        })
    ).files;
}

// L'expression du greffon de développement, lue dans la configuration Vite
// RENDUE, puis exécutée sur l'`index.html` rendu (mis en forme par Prettier).
function developmentMeta(viteConfig) {
    const source = /const CSP_META =\s*(\/.+\/);\n/.exec(viteConfig)?.[1];
    assert.ok(source, 'expression du greffon absente');
    return new Function(`return ${source};`)();
}

test('coque React extérieure, avec et sans session : meta, gabarit d’en-tête et Vite ; mode atelier inchangé', async (t) => {
    const data = await createApplicationSessionFixture({
        domain: SESSION_FIXTURE_DOMAINS[0],
    });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    for (const design of [data.design, plainDesign()]) {
        const files = await renderReact(design);
        const index = files[coque('index.html')];
        const metas = [
            ...index.matchAll(
                /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/g
            ),
        ];
        assert.equal(metas.length, 1, 'meta React absente ou répétée');
        assert.equal(metas[0][1], META['react-spa'], 'meta React fausse');
        for (const later of [
            '<title>',
            '<base href',
            '<link rel="icon"',
            '<script',
        ])
            assert.ok(index.indexOf(metas[0][0]) < index.indexOf(later), later);
        assert.ok(
            files[coque(EXTERNAL_CSP_HEADER_PATH)]?.includes(
                `add_header Content-Security-Policy "${META['react-spa']}; frame-ancestors 'none'" always;`
            ),
            'en-tête React absent'
        );
        const manifest = JSON.parse(files[coque(SIGNATURE_FILES.appManifest)]);
        for (const path of ['index.html', EXTERNAL_CSP_HEADER_PATH])
            assert.ok(
                manifest.generated_files.some(
                    (entry) => entry.path === coque(path)
                ),
                path
            );
        const vite = files[coque('vite.config.mts')];
        // Garde de texte : l'effet de `apply: 'serve'` est celui de Vite
        // (sonde du commit 13) ; la construction qui GARDE la balise est
        // prouvée par la preuve native (`react-session-native`).
        assert.match(
            vite,
            /plugins: \[react\(\), nxReadySignal\(\), developmentWithoutCspMeta\]/,
            'greffon de développement absent des greffons'
        );
        assert.match(vite, /apply: 'serve' as const,/, 'greffon hors service');
        assert.equal(
            vite.split('assetsInlineLimit: 0,').length,
            2,
            'assetsInlineLimit absent ou répété'
        );
        // Le serveur de développement ôte EXACTEMENT la balise ; rien d'autre.
        const expression = developmentMeta(vite);
        assert.equal(
            index.split(expression).length,
            2,
            'meta ôtée en développement : expression sans prise'
        );
        const served = index.replace(expression, '');
        assert.doesNotMatch(served, /Content-Security-Policy/);
        assert.equal(
            served.replace(/\s+/g, ''),
            index
                .replace(metas[0][0], '')
                .replace(/\s+/g, '')
                .replace('/>', ''),
            'meta ôtée en développement : autre chose a changé'
        );
    }
    // Mode atelier (sans session : le seul que React y admet) : inchangé.
    const atelier = await renderReact(plainDesign(), false);
    assert.doesNotMatch(atelier['index.html'], /Content-Security-Policy/);
    assert.equal(atelier[EXTERNAL_CSP_HEADER_PATH], undefined);
    assert.doesNotMatch(
        atelier['vite.config.mts'],
        /developmentWithoutCspMeta|assetsInlineLimit/
    );
});

test('relais React : fichiers de la coque, liaisons neutres au socle, entrée de la coque câblée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const data = await createApplicationSessionFixture({ domain });
        t.after(() => rm(data.root, { recursive: true, force: true }));
        const react = await renderReact(data.design);
        const angular = (
            await renderAngularPwaShell({
                design: data.design,
                experienceId: data.design.experiences[0].id,
                appName: APP,
                designPath: 'descriptions/app.json',
                designSha256: 'c'.repeat(64),
                externalWorkspace: true,
                prefix: FIXTURE_PREFIX,
            })
        ).files;
        const table = relayServiceTable(
            sessionRenderConfiguration(data.design, data.design.experiences[0]),
            FIXTURE_PREFIX
        );
        // Mêmes fichiers d'exploitation, à l'octet, que la coque Angular.
        for (const path of [
            RELAY_FILES.template,
            RELAY_FILES.headers,
            relayEnvshPath(FIXTURE_PREFIX),
            RELAY_FILES.devExample,
        ])
            assert.equal(
                react[coque(path)],
                angular[coque(path)],
                `fichier du relais ${path}`
            );
        // README : la sortie de Vite, pas celle d'Angular.
        assert.equal(
            react[coque(RELAY_FILES.readme)],
            angular[coque(RELAY_FILES.readme)].replace(
                `dist/apps/${APP}/browser:`,
                `dist/apps/${APP}:`
            ),
            'README : sortie de Vite attendue'
        );
        assert.doesNotMatch(react[coque(RELAY_FILES.readme)], /\/browser:/);
        // Liaisons : module TypeScript neutre, rangé au socle.
        const endpoints = react[socle('session/relay-endpoints.ts')];
        assert.ok(endpoints, domain);
        assert.equal(react[coque(RELAY_FILES.endpoints)], undefined);
        assert.doesNotMatch(
            endpoints,
            /@angular|Provider|SESSION_ENDPOINTS/,
            'liaisons Angular dans le socle React'
        );
        const module = await import(
            'data:text/javascript,' +
                encodeURIComponent(
                    ts.transpileModule(endpoints, {
                        compilerOptions: {
                            module: ts.ModuleKind.ESNext,
                            target: ts.ScriptTarget.ES2022,
                        },
                    }).outputText
                )
        );
        assert.deepEqual(module.relayEndpoints(), []);
        globalThis.location = new URL('https://exemple.test/page?x=1');
        try {
            const bound = module.relayEndpoints();
            assert.ok(Object.isFrozen(bound));
            assert.deepEqual(
                bound,
                table.map(({ contract_id, service_id, path }) => ({
                    contract_id,
                    service_id,
                    base_url: `https://exemple.test${path}`,
                })),
                'liaisons du relais'
            );
        } finally {
            delete globalThis.location;
        }
        // Entrée de la coque du socle, puis point d'entrée de la coque.
        assert.match(
            react[socle('coque.ts')],
            /^export \{ relayEndpoints \} from '\.\/session\/relay-endpoints';$/m,
            'coque.ts sans relayEndpoints'
        );
        const main = react[coque('src/main.tsx')];
        assert.match(
            main,
            /import \{ createSocle, relayEndpoints, SocleProvider \} from '@socle-coque\/app';/,
            'main.tsx : import des liaisons absent'
        );
        assert.match(
            main,
            /\n {4}endpoints: relayEndpoints\(\),\n\}\);/,
            'main.tsx : liaisons non passées au socle'
        );
        // Proxy de développement de Vite, au service seulement.
        const vite = react[coque('vite.config.mts')];
        assert.match(
            vite,
            /defineConfig\(async \(\{ command, isPreview \}\) => \(\{/
        );
        assert.match(
            vite,
            /command === 'serve' && !isPreview\s*\? \(await import\('\.\/proxy\.conf\.mjs'\)\)\.default\s*: undefined,/
        );
    }
});

test('relais React : proxy de développement de Vite (rewrite), cibles hors du produit', async (t) => {
    const data = await createApplicationSessionFixture({
        domain: SESSION_FIXTURE_DOMAINS[0],
    });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const react = await renderReact(data.design);
    const parent = await realpath(await mkdtemp(join(tmpdir(), 'vite-proxy-')));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const product = join(parent, 'product');
    await mkdir(join(product, 'apps', APP), { recursive: true });
    const proxy = join(product, 'apps', APP, 'proxy.conf.mjs');
    await writeFile(proxy, react[coque(RELAY_FILES.devProxy)]);
    const { devProxyConfig } = await import(pathToFileURL(proxy).href);
    const [service] = Object.keys(
        JSON.parse(react[coque(RELAY_FILES.devExample)])
    );
    const path = `/api/${service}/`;
    const outside = join(parent, 'targets.json');
    await writeFile(
        outside,
        JSON.stringify({ [service]: 'http://localhost:8001/base/' })
    );
    const config = devProxyConfig(outside, product);
    assert.deepEqual(Object.keys(config), [path]);
    const entry = config[path];
    assert.deepEqual(
        { ...entry, rewrite: typeof entry.rewrite },
        {
            target: 'http://localhost:8001',
            changeOrigin: true,
            ws: false,
            rewrite: 'function',
        },
        'proxy Vite : entrée rewrite attendue'
    );
    assert.equal(
        entry.rewrite(`${path}a/b?c=1`),
        '/base/a/b?c=1',
        'proxy Vite : chemin réécrit'
    );
    assert.equal(entry.rewrite(path), '/base/');
    const inside = join(product, 'targets.json');
    await writeFile(inside, '{}');
    assert.throws(
        () => devProxyConfig(inside, product),
        /DEV_PROXY FILE_INSIDE_PRODUCT/
    );
});

test('relais : profil obligatoire pour ses fichiers', async (t) => {
    const data = await createApplicationSessionFixture({
        domain: SESSION_FIXTURE_DOMAINS[0],
    });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const config = sessionRenderConfiguration(
        data.design,
        data.design.experiences[0]
    );
    for (const profile of [undefined, 'internal'])
        assert.throws(
            () =>
                renderExternalRelayFiles({
                    appName: APP,
                    config,
                    prefix: FIXTURE_PREFIX,
                    profile,
                }),
            /no relay for profile/
        );
});

// Preuve native X0 (commit 13) : la coque React à session naît dans le MÊME
// produit que la coque Angular, sous son propre nom, replanifiée après elle,
// avec la liste unique des contrôles natifs (construction comprise). Le
// lanceur injecté ne compile rien : la construction réelle et la preuve
// derrière le relais tournent en CI.
test('X0 : coque React à session créée à côté de la coque Angular, sous un plan replanifié', async (t) => {
    const fixture = await prepareFixture(t);
    const input = await writeExternalSessionDesign(fixture.root, 'observatory');
    await installMetadataOnly(fixture.plan);
    const angular = sessionShellOptions(input);
    const react = {
        ...sessionShellOptions(input, 'react-spa'),
        appName: `${angular.appName}-react`,
    };
    const early = await planExternalApplicationShell(react);
    const angularPlan = await planExternalApplicationShell(angular);
    const run = () => undefined;
    await publishExternalApplicationShell(
        { ...angular, expectedPlanId: angularPlan.plan_id },
        { run }
    );
    const reactPlan = await planExternalApplicationShell(react);
    const labels = [];
    const result = await publishExternalApplicationShell(
        { ...react, expectedPlanId: reactPlan.plan_id },
        {
            run: (command, args) =>
                labels.push(
                    args[0].endsWith('check-workspace.mjs')
                        ? 'workspace-contract'
                        : args[1] === 'run'
                          ? args[2]
                          : 'native-compiler'
                ),
        }
    );
    assert.equal(result.recovered, false);
    assert.deepEqual(labels, nativeRunLabels(reactPlan));
    assert.ok(labels.includes(`${react.appName}:build:production`));
    for (const plan of [angularPlan, reactPlan])
        for (const { root, files } of plan.roots)
            await verifyGeneratedTree(join(plan.root, root), files);
    const app = react.appName;
    for (const path of [
        `apps/${app}/index.html`,
        `apps/${app}/${EXTERNAL_CSP_HEADER_PATH}`,
        `apps/${app}/${RELAY_FILES.template}`,
        `libs/${app}-socle/src/session/relay-endpoints.ts`,
    ])
        assert.ok(reactPlan.files[path], path);
    // Le plan d'avant la coque Angular n'est plus celui du produit.
    assert.notEqual(early.plan_id, reactPlan.plan_id);
});

// Harnais du relais (preuve en navigateur) : au profil React, il sert le
// gabarit, les en-têtes, le script d'entrée ET la politique de la coque React
// rendue ; au profil Angular, ceux de la coque Angular.
test('harnais du relais : fichiers servis lus dans la coque rendue du profil', async () => {
    const angular = await relayFixture({ prefix: FIXTURE_PREFIX });
    const react = await relayFixture({
        prefix: FIXTURE_PREFIX,
        profile: 'react-spa',
    });
    assert.equal(
        react.files.csp,
        renderCspHeaderTemplate(FIXTURE_PREFIX, 'react-spa'),
        'politique servie par le relais React'
    );
    assert.equal(
        angular.files.csp,
        renderCspHeaderTemplate(FIXTURE_PREFIX, 'angular-pwa'),
        'politique servie par le relais Angular'
    );
    for (const name of ['template', 'headers', 'envsh'])
        assert.equal(react.files[name], angular.files[name], name);
    assert.deepEqual(react.table, angular.table);
    await assert.rejects(
        () => relayFixture({ prefix: FIXTURE_PREFIX, profile: 'internal' }),
        /profil internal/
    );
});
