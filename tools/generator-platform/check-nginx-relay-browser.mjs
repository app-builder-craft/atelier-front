#!/usr/bin/env node
import { outputLocales } from './proof-support/output-paths.mjs';
import { localizeRelay } from './renderers/angular-external-delivery.mjs';
// X4-config, preuves 8 et 10, et politique `socle-sw` : la coque construite par
// la preuve native, servie par le relais nginx, ouverte par son Chromium.
//   10 : Trusted Types et politique exacte en en-tête, meta présente, aucune
//        violation au chargement ;
//    8 : service worker enregistré et actif (URL et portée), aucune violation ;
//        nouveau document au rechargement ; cache conforme à la variante
//        déclarée par la conception de la coque (table fermée) ; hors ligne,
//        serveur réellement arrêté, document servi par le service worker ;
//   socle-sw : seconde création refusée, nom hors liste refusé ; innerHTML et
//        new Worker par chaîne toujours bloqués.
//   form-action : une soumission native de même origine est bloquée et
//        signalée par chaque politique livrée qui porte `form-action 'none'`,
//        document inchangé ; un formulaire `method="dialog"` reste permis.
// Lot 2, étape D, commit 13 : la coque React à session, construite par la
// preuve native, servie par le relais rendu par sa coque, sous la politique
// React : 10 (en-tête et meta exacts, aucune violation au chargement),
// aucune politique Trusted Types, puits bloqués, relais joint, form-action.
// La liste des vérifications est STATIQUE et PAR PROFIL
// (`relay-browser-profiles.mjs`) : un nom hors liste est refusé et le compte
// attendu en dérive.
// Usage : --browser-proof-root <racine d'une preuve native> [--mutations].
import assert from 'node:assert/strict';
import {
    cp,
    mkdtemp,
    readdir,
    readFile,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    HOST_CONF,
    get,
    relayFixture,
    relayIndexPath,
    stage,
    stopRelay,
    withRelay,
} from './check-nginx-relay.mjs';
import {
    SIGNATURE_FILES,
    signatureGlobal,
    signatureName,
} from './core/atelier-signature.mjs';
import { sealedProductPrefix } from './core/application-workspace-root.mjs';
import { SERVICE_WORKER_POLICY } from './core/socle-names.mjs';
import { productForms } from './core/product-identity.mjs';
import {
    externalCspHeader,
    externalCspMeta,
} from './renderers/external-content-security-policy.mjs';
import {
    POLICY_MUTATIONS,
    READY_TIMEOUT_MS,
    RELAY_BROWSER_CHECKS,
    relayCheckRecorder,
    routedSelector,
    runFormActionChecks,
    runReactRelayCheck,
    runReactTrustedTypesCheck,
    weakenDirective,
} from './relay-browser-profiles.mjs';

// Globale d'instrumentation du harnais et marqueur de redéploiement.
const VIOLATIONS = signatureGlobal('Violations');
const DEPLOY = signatureName('deploy');
export const SW_CACHES_API = `
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET' || !url.pathname.startsWith('/api/')) return;
    event.respondWith(fetch(event.request).then((response) => {
        const copy = response.clone();
        return caches.open(CACHE).then((cache) => cache.put(event.request, copy)).then(() => response);
    }));
});
`;
const SHELL_ENTRIES = [
    '/',
    '/icon.svg',
    '/index.html',
    '/manifest.webmanifest',
];

// Attendus par variante déclarée (profil, session, offline_policy). Une
// variante absente de la table arrête la preuve ; chacune doit avoir au moins
// une coque construite.
export const EXPECTATIONS = {
    // Avec session : offline_policy none (X0) ; document, manifeste et icône
    // seulement, version installée ; aucun démarrage hors ligne revendiqué.
    'session:none': {
        profile: 'angular-pwa',
        cache: (cached, files, forms) =>
            assert.deepEqual(cached, [
                [`${forms.kebab}session-static-v1`, SHELL_ENTRIES],
            ]),
        offlineDeploy: 0,
        bootsOffline: false,
    },
    // Sans session : service worker de la coque, réseau d'abord ; le cache
    // garde la coque et ses ressources de même origine, jamais /api/.
    'shell:none': {
        profile: 'angular-pwa',
        cache: (cached, files, forms) => {
            assert.equal(cached.length, 1);
            assert.equal(cached[0][0], `${forms.kebab}shell-v1`);
            const entries = cached[0][1];
            for (const entry of SHELL_ENTRIES)
                assert.ok(entries.includes(entry), entry);
            for (const entry of entries.filter(
                (path) => !SHELL_ENTRIES.includes(path)
            ))
                assert.ok(
                    /^\/[A-Za-z0-9_-]+(?:-[A-Za-z0-9_]+)?\.(?:js|css)$/.test(
                        entry
                    ) && files.includes(entry.slice(1)),
                    entry
                );
            for (const prefix of ['main-', 'polyfills-', 'styles-'])
                assert.ok(
                    entries.some((entry) => entry.startsWith('/' + prefix)),
                    prefix
                );
        },
        offlineDeploy: 1,
        bootsOffline: true,
    },
    // Lot 2, étape D, commit 13 : coque React à session (X0), sans service
    // worker, servie par le relais que rend sa coque.
    'react-spa:session': { profile: 'react-spa' },
};

// Sortie de la construction et fichier qui la signe, par profil.
const BUILDS = Object.freeze({
    'angular-pwa': Object.freeze({ under: ['browser'], marker: 'sw.js' }),
    'react-spa': Object.freeze({ under: [], marker: 'index.html' }),
});

// Assertions communes, quel que soit le serveur. `server.update(index)` remplace
// index.html servi ; `server.stop()` arrête réellement le serveur.
export async function runShellBrowserChecks(
    launched,
    origin,
    server,
    { expectation, files, api, prefix, profile, locale }
) {
    // Noms au préfixe du produit servi : caches, politique, CSP.
    const forms = productForms(prefix);
    const { results, check } = relayCheckRecorder(prefix, profile);
    // Lot 2, étape D, commit 13 : vérifications du profil de la coque.
    const routed = routedSelector(profile);
    const angular = profile === 'angular-pwa';
    const localePath = locale ? '/' + locale : '';
    const entry = origin + localePath + '/';
    const context = await launched.newContext();
    await context.addInitScript((name) => {
        const violations = [];
        Object.defineProperty(globalThis, name, {
            value: violations,
        });
        document.addEventListener('securitypolicyviolation', (event) =>
            violations.push(`${event.effectiveDirective} ${event.sample}`)
        );
    }, VIOLATIONS);
    const page = await context.newPage();
    const violations = () =>
        page.evaluate((name) => globalThis[name], VIOLATIONS);
    // Politique servie en en-tête, lue AVANT toute assertion (les sondes
    // `form-action` en dérivent leur compte, même si la vérification 10 échoue).
    let servedHeader;
    try {
        await check('10-trusted-types-on-nginx', async () => {
            if (locale) {
                const bare = await context.request.get(
                    origin + localePath + '?from=probe&n=1',
                    {
                        maxRedirects: 0,
                        headers: {
                            'Accept-Language': locale === 'fr' ? 'en' : 'fr',
                        },
                    }
                );
                assert.equal(bare.status(), 302);
                const redirect = new URL(bare.headers().location, origin);
                assert.equal(
                    redirect.pathname + redirect.search,
                    localePath + '/?from=probe&n=1'
                );
            }
            const response = await page.goto(entry);
            servedHeader = response.headers()['content-security-policy'];
            assert.equal(response.status(), 200);
            assert.equal(servedHeader, externalCspHeader(prefix, profile));
            // En-tête ET balise meta égaux, chacun, au texte rendu par l'atelier.
            const meta = page.locator(
                'meta[http-equiv="Content-Security-Policy"]'
            );
            assert.equal(await meta.count(), 1);
            assert.equal(
                await meta.getAttribute('content'),
                externalCspMeta(prefix, profile)
            );
            await page
                .locator(routed)
                .first()
                .waitFor({ timeout: READY_TIMEOUT_MS });
            assert.deepEqual(await violations(), []);
        });
        if (angular) {
            await check('8-service-worker-registered', async () => {
                const registration = await page.evaluate(
                    (timeout) =>
                        Promise.race([
                            navigator.serviceWorker.ready.then((ready) => ({
                                scope: ready.scope,
                                script: ready.active?.scriptURL,
                            })),
                            new Promise((done) =>
                                setTimeout(() => done('timeout'), timeout)
                            ),
                        ]),
                    READY_TIMEOUT_MS
                );
                assert.deepEqual(registration, {
                    scope: entry,
                    script: entry + 'sw.js',
                });
                assert.deepEqual(await violations(), []);
            });
            await check('8-reload-new-document', async () => {
                await server.update((index) =>
                    index.replace(
                        '</head>',
                        `<meta name="${DEPLOY}" content="2"></head>`
                    )
                );
                await page.reload();
                await page
                    .locator(routed)
                    .first()
                    .waitFor({ timeout: READY_TIMEOUT_MS });
                assert.equal(
                    await page.locator(`meta[name="${DEPLOY}"]`).count(),
                    1
                );
                assert.equal(
                    await page.evaluate(() =>
                        Boolean(navigator.serviceWorker.controller)
                    ),
                    true
                );
                assert.deepEqual(await violations(), []);
            });
            await check(`${SERVICE_WORKER_POLICY}-policy-closed`, async () => {
                const outcome = await page.evaluate(
                    (names) => {
                        const attempt = (name) => {
                            try {
                                globalThis.trustedTypes.createPolicy(name, {});
                                return 'created';
                            } catch (error) {
                                return error.name;
                            }
                        };
                        return {
                            duplicate: attempt(names.duplicate),
                            unlisted: attempt(names.unlisted),
                        };
                    },
                    {
                        duplicate: `${SERVICE_WORKER_POLICY}`,
                        unlisted: `${forms.kebab}other`,
                    }
                );
                assert.deepEqual(outcome, {
                    duplicate: 'TypeError',
                    unlisted: 'TypeError',
                });
            });
        } else await runReactTrustedTypesCheck(page, check, prefix);
        await check('sinks-still-blocked', async () => {
            const outcome = await page.evaluate(() => {
                const blocked = (run) => {
                    try {
                        run();
                        return 'allowed';
                    } catch (error) {
                        return error.name;
                    }
                };
                return {
                    innerHTML: blocked(() => {
                        document.createElement('div').innerHTML = '<b>x</b>';
                    }),
                    worker: blocked(() => new Worker('/sw.js')),
                };
            });
            assert.deepEqual(outcome, {
                innerHTML: 'TypeError',
                worker: 'TypeError',
            });
        });
        // Garde de sécurité des deux variantes Angular : la page appelle
        // réellement le relais (fetch GET, fetch POST, image GET) ; le cache ne
        // contient jamais /api/, jamais une requête autre que GET, jamais une
        // autre origine. React : le relais joint, sans violation.
        if (angular) {
            await check('cache-security', async () => {
                const statuses = await page.evaluate(async (base) => {
                    const image = await new Promise((done) => {
                        const element = new Image();
                        element.onload = element.onerror = () => done('image');
                        element.src = base + 'ok?image';
                    });
                    return [
                        (await fetch(base + 'ok')).status,
                        (
                            await fetch(base + 'echo', {
                                method: 'POST',
                                body: 'x',
                            })
                        ).status,
                        image,
                    ];
                }, api);
                assert.deepEqual(statuses, [200, 200, 'image']);
                const requests = await page.evaluate(async () =>
                    (
                        await Promise.all(
                            (await caches.keys()).map(async (name) =>
                                (await (await caches.open(name)).keys()).map(
                                    (entry) => [entry.method, entry.url]
                                )
                            )
                        )
                    ).flat()
                );
                assert.ok(requests.length > 0, 'cache vide');
                for (const [method, url] of requests) {
                    assert.equal(method, 'GET', url);
                    assert.equal(new URL(url).origin, origin, url);
                    assert.ok(!new URL(url).pathname.startsWith('/api'), url);
                }
            });
        } else await runReactRelayCheck(page, check, { violations, api });
        // Après la vérification 10 (qui exige un tableau VIDE) et après les
        // vérifications 8 qui l'exigent aussi dans le même document ; avant
        // l'arrêt du serveur.
        await runFormActionChecks(page, check, {
            violations,
            violationsName: VIOLATIONS,
            servedHeader,
            routed,
        });
        if (angular) {
            await check('8-offline-document', async () => {
                const cached = await page.evaluate(async () =>
                    Promise.all(
                        (await caches.keys()).map(async (name) => [
                            name,
                            (await (await caches.open(name)).keys())
                                .map((entry) => new URL(entry.url).pathname)
                                .sort(),
                        ])
                    )
                );
                const normalized = locale
                    ? cached.map(([name, paths]) => [
                          name.endsWith(entry)
                              ? name.slice(0, -entry.length)
                              : name,
                          paths.map((path) =>
                              path.startsWith(localePath + '/')
                                  ? path.slice(localePath.length)
                                  : path
                          ),
                      ])
                    : cached;
                expectation.cache(normalized, files, forms);
                await server.stop();
                const response = await page.goto(entry);
                assert.equal(response?.status(), 200);
                assert.equal(
                    response?.fromServiceWorker(),
                    true,
                    'servi par le service worker'
                );
                assert.equal(
                    await page.locator(`meta[name="${DEPLOY}"]`).count(),
                    expectation.offlineDeploy
                );
                if (expectation.bootsOffline)
                    await page
                        .locator(routed)
                        .first()
                        .waitFor({ timeout: READY_TIMEOUT_MS });
                assert.equal(
                    await page
                        .locator('meta[http-equiv="Content-Security-Policy"]')
                        .count(),
                    1
                );
            });
        }
    } finally {
        await context.close();
    }
    return results;
}

// Variante déclarée d'une coque : profil, session et offline_policy, lus dans
// son manifeste et dans la conception qu'il référence. Une coque React sans
// session n'a pas de relais : aucune variante (`null`).
export async function shellVariant(product, app) {
    const manifest = JSON.parse(
        await readFile(
            join(product, 'apps', app, SIGNATURE_FILES.appManifest),
            'utf8'
        )
    );
    if (!Object.hasOwn(BUILDS, manifest.profile)) return null;
    const design = JSON.parse(
        await readFile(join(product, manifest.design_ref.path), 'utf8')
    );
    const experience = design.experiences.find(
        (entry) => entry.id === manifest.experience_id
    );
    assert.ok(experience, `${app} : expérience introuvable`);
    if (manifest.profile === 'react-spa' && !experience.session) return null;
    const key =
        manifest.profile === 'react-spa'
            ? 'react-spa:session'
            : `${experience.session ? 'session' : 'shell'}:${experience.offline_policy}`;
    assert.ok(EXPECTATIONS[key], `${app} : variante non qualifiée ${key}`);
    assert.equal(EXPECTATIONS[key].profile, manifest.profile);
    return key;
}

// Coques construites d'une racine de preuve native (Angular avec service
// worker ; React à session, lot 2, étape D, commit 13), et son Chromium.
export async function fromProofRoot(root) {
    const shells = [];
    for (const product of (await readdir(root))
        .filter((name) => name.startsWith('product-'))
        .sort()) {
        const dist = join(root, product, 'dist', 'apps');
        for (const app of (await readdir(dist).catch(() => [])).sort()) {
            const variant = await shellVariant(join(root, product), app);
            if (!variant) continue;
            const { profile } = EXPECTATIONS[variant];
            const build = join(dist, app, ...BUILDS[profile].under);
            const marker = BUILDS[profile].marker;
            const topLevel = await readdir(build).catch(() => []);
            const locales = topLevel.includes(marker)
                ? [undefined]
                : await outputLocales(build).catch(() => []);
            const prefix = await sealedProductPrefix(join(root, product));
            for (const locale of locales) {
                const files = await readdir(join(build, locale ?? '')).catch(
                    () => []
                );
                if (!files.includes(BUILDS[profile].marker)) continue;
                shells.push({
                    app: `${product}/${app}${locale ? '/' + locale : ''}`,
                    build,
                    variant,
                    profile,
                    prefix,
                    ...(locale ? { locale, locales } : {}),
                });
            }
        }
    }
    const browsers = (await readdir(join(root, 'browser'), { recursive: true }))
        .filter((path) => /(?:^|\/)chrome-headless-shell$/.test(path))
        .map((path) => join(root, 'browser', path));
    for (const variant of Object.keys(EXPECTATIONS))
        assert.ok(
            shells.some((shell) => shell.variant === variant),
            `aucune coque construite pour ${variant}`
        );
    assert.equal(browsers.length, 1, 'Chromium de la preuve introuvable');
    return { shells, browser: browsers[0] };
}

// Le relais sert-il le nouveau document ? Le partage de fichiers de Docker
// Desktop (macOS) propage une écriture avec un court délai ; sous Linux, la
// première lecture suffit. Borné : au-delà, la preuve échoue.
async function waitServed(port, expected, path = '/index.html') {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if ((await get(port, path)).body === expected) return;
        await new Promise((done) => setTimeout(done, 200));
    }
    throw new Error('nouveau document non servi par le relais');
}

export async function runRelayBrowserChecks({
    build,
    browser,
    variant,
    profile,
    prefix,
    locale,
    locales,
    mutateServiceWorker = false,
    weaken,
}) {
    // Le relais est rendu au préfixe et au profil du produit servi : sa CSP,
    // son dossier nginx et son filtre doivent être ceux du build.
    assert.equal(EXPECTATIONS[variant]?.profile, profile);
    const { files, table } = await relayFixture({ prefix, profile });
    if (locale) {
        const source = locales.includes('fr') ? 'fr' : locales[0];
        const templates = { 'default.conf.template': files.template };
        localizeRelay(
            templates,
            {
                source_locale: source,
                target_locales: locales.filter((name) => name !== source),
            },
            prefix
        );
        files.template = templates['default.conf.template'];
    }
    const root = await mkdtemp(join(tmpdir(), signatureName('nginx-browser-')));
    try {
        await stage(root, files, { prefix });
        await rm(join(root, 'html'), { recursive: true, force: true });
        await cp(build, join(root, 'html'), { recursive: true });
        const directory = join(root, 'html', locale ?? '');
        const index = join(directory, 'index.html');
        const builtFiles = await readdir(directory);
        // Contre-mutation : un service worker qui met /api/ en cache.
        if (mutateServiceWorker)
            await writeFile(
                join(directory, 'sw.js'),
                (await readFile(join(directory, 'sw.js'), 'utf8')) +
                    SW_CACHES_API
            );
        // Contre-mutations d'une directive des politiques livrées : la copie
        // de l'en-tête, la balise meta de la copie du build, ou les deux.
        const policyFiles = {
            header: join(root, HOST_CONF, 'content-security-policy.conf'),
            meta: index,
        };
        for (const source of weaken?.sources ?? [])
            await weakenDirective(policyFiles[source], weaken);
        return await withRelay(
            root,
            table[0].variable,
            'http://svc:8000/',
            async (port, _network, relay) => {
                const { chromium } = await import('@playwright/test');
                const launched = await chromium.launch({
                    executablePath: browser,
                    headless: true,
                });
                try {
                    return await runShellBrowserChecks(
                        launched,
                        `http://127.0.0.1:${port}`,
                        {
                            update: async (change) => {
                                const next = change(
                                    await readFile(index, 'utf8')
                                );
                                await writeFile(index, next);
                                await waitServed(
                                    port,
                                    next,
                                    relayIndexPath(locale)
                                );
                            },
                            stop: async () => stopRelay(relay),
                        },
                        {
                            expectation: EXPECTATIONS[variant],
                            files: builtFiles,
                            api: table[0].path,
                            prefix,
                            profile,
                            locale,
                        }
                    );
                } finally {
                    await launched.close();
                }
            },
            { prefix, locale }
        );
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}

// Comptes attendus, DÉRIVÉS des coques à prouver et de leurs profils (lot 2,
// étape D, commit 13) : les vérifications (liste statique de chaque profil),
// les contre-mutations des politiques livrées (par profil) et celle du
// service worker (une par variante qui en a un). Jamais déduits des résultats.
export function relayBrowserTotals(shells, mutations) {
    const sum = (count) =>
        shells.reduce((total, shell) => total + count(shell), 0);
    return {
        checks: sum((shell) => RELAY_BROWSER_CHECKS[shell.profile].length),
        policy: mutations
            ? sum((shell) => POLICY_MUTATIONS[shell.profile].length)
            : 0,
        serviceWorker: mutations
            ? new Set(
                  shells
                      .filter((shell) => EXPECTATIONS[shell.variant].cache)
                      .map((shell) => shell.variant)
              ).size
            : 0,
    };
}

// La preuve sur des coques données (racine de preuve en CI, ou coques
// construites ailleurs) : vérifications, puis contre-mutations ; une ligne
// par résultat ; rc 1 au moindre écart ou si un compte diffère du compte
// dérivé.
export async function runRelayBrowserProof({ shells, browser, mutations }) {
    const totals = relayBrowserTotals(shells, mutations);
    const results = {};
    for (const shell of shells)
        for (const [name, outcome] of Object.entries(
            await runRelayBrowserChecks({ ...shell, browser })
        ))
            results[`${shell.app} ${shell.variant} ${name}`] = outcome;
    let failed = 0;
    // Contre-mutation par variante à service worker : la garde de cache
    // devient rouge.
    let killed = 0;
    if (mutations)
        for (const variant of new Set(
            shells
                .filter((shell) => EXPECTATIONS[shell.variant].cache)
                .map((shell) => shell.variant)
        )) {
            const shell = shells.find((entry) => entry.variant === variant);
            const mutated = await runRelayBrowserChecks({
                ...shell,
                browser,
                mutateServiceWorker: true,
            });
            const red = mutated['cache-security'] !== 'PASS';
            console.log(
                `${red ? 'PASS' : 'FAIL'} nginx-relay-browser/mutation sw-caches-api ${shell.app} -> cache-security ${red ? 'red' : 'still green'}`
            );
            if (red) killed += 1;
            else failed += 1;
        }
    // Contre-mutations des politiques livrées, par coque et selon son profil
    // (`form-action` ; React : `trusted-types`) : une ligne par mutant et par
    // coque ; mort SPÉCIFIQUE (la vérification nommée rougit) ; sous une seule
    // source affaiblie, la sonde comportementale reste verte (l'autre source
    // bloque encore : intersection des deux politiques).
    let policyKilled = 0;
    if (mutations)
        for (const shell of shells)
            for (const mutation of POLICY_MUTATIONS[shell.profile]) {
                const mutated = await runRelayBrowserChecks({
                    ...shell,
                    browser,
                    weaken: mutation,
                });
                const red = mutated[mutation.killedBy] !== 'PASS';
                const green =
                    !mutation.stillGreen ||
                    mutated[mutation.stillGreen] === 'PASS';
                console.log(
                    `${red && green ? 'PASS' : 'FAIL'} nginx-relay-browser/mutation ${mutation.id} ${shell.app} -> ${mutation.killedBy} ${red ? 'red' : 'still green'}${mutation.stillGreen ? `, ${mutation.stillGreen} ${mutated[mutation.stillGreen]}` : ''}`
                );
                if (red && green) policyKilled += 1;
                else failed += 1;
            }
    for (const [name, outcome] of Object.entries(results)) {
        console.log(
            `${outcome === 'PASS' ? 'PASS' : 'FAIL'} nginx-relay-browser/${name}${outcome === 'PASS' ? '' : ' ' + outcome.slice(5)}`
        );
        if (outcome !== 'PASS') failed += 1;
    }
    const checks = Object.keys(results).length;
    console.log(
        `nginx-relay-browser checks=${checks}/${totals.checks} failed=${failed}`
    );
    if (killed) console.log(`nginx-relay-browser mutations killed=${killed}`);
    if (totals.policy)
        console.log(
            `nginx-relay-browser policy mutations killed=${policyKilled}/${totals.policy}`
        );
    const rc =
        failed ||
        checks !== totals.checks ||
        killed !== totals.serviceWorker ||
        policyKilled !== totals.policy
            ? 1
            : 0;
    return { rc, checks, failed, killed, policyKilled, totals };
}

async function main() {
    const index = process.argv.indexOf('--browser-proof-root');
    assert.ok(
        index > 0 && process.argv[index + 1],
        'usage : --browser-proof-root <racine>'
    );
    const { shells, browser } = await fromProofRoot(process.argv[index + 1]);
    const { rc } = await runRelayBrowserProof({
        shells,
        browser,
        mutations: process.argv.includes('--mutations'),
    });
    process.exitCode = rc;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
