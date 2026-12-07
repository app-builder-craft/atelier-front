// Lot 2, étape D, commit 14 (v3 V3.7.7, V3.7.10 ; v4 V4.7) : cas S1 à S13 de
// la session gardée dans l'onglet, dans un NAVIGATEUR RÉEL, sur un produit
// construit, servi par son relais nginx (en-têtes et politique réels), contre
// le faux serveur du banc. Chaque cas rend `PASS`, `FAIL <cause>`, ou, pour
// les mesures (S5-b, S5 bis : limites L3 de V4.7), `MESURE <état>`.
// Les noms des cas sont STATIQUES (`SESSION_BROWSER_CASES`) ; S11 (langue)
// est au lot 4, S12 (renommage) est unitaire (`application-session-tab.
// test.mjs`), tous deux nommés ici sans être joués.
import assert from 'node:assert/strict';

import { PAGE_TITLES } from './session-browser-pages.mjs';

const READY_MS = 15_000;

// Cas joués dans chaque moteur, et cas joués dans Chromium seulement.
export const ALL_ENGINE_CASES = Object.freeze(['S5', 'S5-b', 'S5 bis']);
export const CHROMIUM_CASES = Object.freeze([
    'S1',
    'S2',
    'S3',
    'S4',
    'S6',
    'S7',
    'S8',
    'S8-403',
    'S9',
    'S10',
    'S13',
]);
export const MEASURES = Object.freeze(['S5-b', 'S5 bis']);
export const NOT_PLAYED = Object.freeze({
    S11: 'au lot 4 (langue)',
    S12: 'unitaire : application-session-tab.test.mjs',
});

const heading = (page) => page.locator('section h1').first();

// Attend la page dont le titre est donné (route posée et page rendue).
async function expectPage(page, role) {
    await heading(page).waitFor({ timeout: READY_MS });
    await page.waitForFunction(
        (title) =>
            document.querySelector('section h1')?.textContent?.trim() === title,
        PAGE_TITLES[role],
        { timeout: READY_MS }
    );
}

// Même attente ; à défaut, la cause NOMMÉE et la page affichée (critère de
// mort des contre-épreuves).
async function expectPageOr(page, role, cause) {
    try {
        await expectPage(page, role);
    } catch {
        const title = (
            await heading(page)
                .textContent({ timeout: 1_000 })
                .catch(() => '')
        )?.trim();
        throw new Error(`${cause} (page « ${title} »)`);
    }
}

const storage = (page, key) =>
    page.evaluate((name) => {
        try {
            return sessionStorage.getItem(name);
        } catch {
            return 'INACCESSIBLE';
        }
    }, key);

async function login(page, origin, user) {
    await page.goto(`${origin}/`);
    await expectPage(page, 'enter');
    await page
        .getByRole('button', {
            name: `Utilisateur ${user === 'etape' ? 'étape' : user}`,
        })
        .click();
}

// Le contexte d'un scénario : `run(name, fn)` journalise une issue par cas.
export function sessionCases({
    origin,
    key,
    backend,
    logoutLabel,
    other,
    menu,
    // Borne de l'enregistrement de l'onglet (décision T-B1 de l'étape B),
    // lue dans le socle RENDU du produit.
    maxChars,
}) {
    const protectedCalls = (since = 0) =>
        backend.requests
            .slice(since)
            .filter((entry) => entry.role && entry.role !== 'enter');
    const enterCalls = () =>
        backend.requests.filter((entry) => entry.role === 'enter').length;
    return {
        async S1(browser) {
            const context = await browser.newContext();
            try {
                const page = await context.newPage();
                await login(page, origin, 'un');
                await expectPage(page, 'dashboard');
                await page.goto(`${origin}/catalogue?q=1`);
                await expectPage(page, 'catalogue');
                const before = enterCalls();
                const mark = backend.requests.length;
                await page.reload();
                await expectPage(page, 'catalogue');
                assert.equal(
                    new URL(page.url()).pathname + new URL(page.url()).search,
                    '/catalogue?q=1',
                    'adresse changée au F5'
                );
                assert.ok(
                    (await page.locator('nav a').count()) > 0,
                    'menu absent après le F5'
                );
                assert.equal(enterCalls(), before, 'producteur rappelé au F5');
                await page
                    .locator('[data-etat]')
                    .first()
                    .waitFor({ timeout: READY_MS });
                const after = protectedCalls(mark);
                assert.ok(
                    after.length > 0,
                    'aucune requête protégée après le F5'
                );
                assert.equal(
                    after[0].authorization,
                    'Bearer jeton-un',
                    'Bearer absent après le F5'
                );
            } finally {
                await context.close();
            }
        },
        async S2(browser) {
            const context = await browser.newContext();
            try {
                const page = await context.newPage();
                await login(page, origin, 'etape');
                await expectPage(page, 'agree');
                await page.reload();
                await expectPage(page, 'agree');
                await page
                    .getByRole('button', { name: 'Valider l’étape' })
                    .click();
                await expectPage(page, 'dashboard');
                await page.reload();
                await expectPage(page, 'dashboard');
            } finally {
                await context.close();
            }
        },
        async S3(browser) {
            const context = await browser.newContext();
            try {
                const first = await context.newPage();
                await login(first, origin, 'un');
                await expectPage(first, 'dashboard');
                await first.close();
                const second = await context.newPage();
                await second.goto(`${origin}/dashboard`);
                await expectPage(second, 'enter');
                assert.equal(
                    await storage(second, key),
                    null,
                    'session reprise dans un onglet neuf'
                );
            } finally {
                await context.close();
            }
        },
        async S4(browser) {
            const context = await browser.newContext();
            try {
                const a = await context.newPage();
                await login(a, origin, 'un');
                await expectPage(a, 'dashboard');
                const b = await context.newPage();
                await b.goto(`${origin}/dashboard`);
                await expectPage(b, 'enter');
                await b
                    .getByRole('button', { name: 'Utilisateur deux' })
                    .click();
                await expectPage(b, 'dashboard');
                for (const [page, token] of [
                    [a, 'Bearer jeton-un'],
                    [b, 'Bearer jeton-deux'],
                ]) {
                    const mark = backend.requests.length;
                    await page.goto(`${origin}/catalogue`);
                    await expectPage(page, 'catalogue');
                    await page
                        .locator('[data-etat]')
                        .first()
                        .waitFor({ timeout: READY_MS });
                    assert.equal(
                        protectedCalls(mark)[0]?.authorization,
                        token,
                        `jeton partagé (${token})`
                    );
                }
            } finally {
                await context.close();
            }
        },
        // Copie par ouvreur (même origine) : la copie EXISTE au démarrage du
        // document ouvert (norme HTML), puis elle est EFFACÉE. Revue A de
        // l'étape D (A-9) : la copie est lue AVANT tout script de l'appli ;
        // sans elle, le cas ne prouverait rien de la garde. Lecture SANS
        // script d'initialisation du contexte : sous Firefox (Playwright),
        // `addInitScript` supprime à lui seul la copie dans la fenêtre
        // ouverte (mesuré le 2026-12-07). Les scripts du document ouvert sont
        // RETENUS par `context.route` (aucun script en ligne : la CSP les
        // refuse) ; la copie est lue quand l'analyse du document est finie,
        // puis ils sont relâchés. Service worker bloqué dans ce contexte : il
        // servirait ces scripts hors de `context.route` ; il ne touche pas au
        // stockage de l'onglet.
        async S5(browser) {
            const context = await browser.newContext({
                serviceWorkers: 'block',
            });
            let release;
            try {
                const a = await context.newPage();
                await login(a, origin, 'un');
                await expectPage(a, 'dashboard');
                const held = new Promise((done) => (release = done));
                let onHeld;
                const firstHeld = new Promise((done) => (onHeld = done));
                await context.route(
                    (url) => url.pathname.endsWith('.js'),
                    async (route) => {
                        let page = null;
                        try {
                            page = route.request().frame().page();
                        } catch {
                            // Requête sans document : retenue elle aussi.
                        }
                        if (page !== a) {
                            onHeld();
                            await held;
                        }
                        try {
                            await route.continue();
                        } catch {
                            // Contexte déjà fermé (fin du cas) : rien à relâcher.
                        }
                    }
                );
                const [opened] = await Promise.all([
                    context.waitForEvent('page'),
                    a.evaluate(() => {
                        window.open(location.href);
                    }),
                ]);
                await opened.waitForURL(a.url(), { waitUntil: 'commit' });
                await opened.waitForFunction(
                    () => document.readyState !== 'loading',
                    undefined,
                    { timeout: READY_MS }
                );
                let timer;
                await Promise.race([
                    firstHeld,
                    new Promise((_, reject) => {
                        timer = setTimeout(
                            () =>
                                reject(
                                    new Error(
                                        'scripts du document ouvert non retenus'
                                    )
                                ),
                            READY_MS
                        );
                    }),
                ]).finally(() => clearTimeout(timer));
                const record = await storage(a, key);
                assert.notEqual(record, null, 'session de l’ouvreur absente');
                assert.equal(
                    await storage(opened, key),
                    record,
                    'copie de l’ouvreur absente au démarrage'
                );
                release();
                await expectPageOr(
                    opened,
                    'enter',
                    'copie de l’ouvreur reprise'
                );
                assert.equal(
                    await storage(opened, key),
                    null,
                    'copie de l’ouvreur gardée'
                );
                assert.notEqual(
                    await storage(a, key),
                    null,
                    'session de l’ouvreur effacée'
                );
            } finally {
                release?.();
                await context.close();
            }
        },
        // Ouvreur fermé aussitôt (S5-b) : MESURE.
        async 'S5-b'(browser) {
            const context = await browser.newContext();
            try {
                const a = await context.newPage();
                await login(a, origin, 'un');
                await expectPage(a, 'dashboard');
                const [opened] = await Promise.all([
                    context.waitForEvent('page'),
                    a.evaluate(() => {
                        window.open(location.href);
                    }),
                ]);
                await a.close();
                await opened.waitForLoadState();
                await heading(opened).waitFor({ timeout: READY_MS });
                const title = (await heading(opened).textContent())?.trim();
                return `MESURE ${title === PAGE_TITLES.enter ? 'non connecté (copie effacée)' : `connecté (${title})`}`;
            } finally {
                await context.close();
            }
        },
        // Ouvreur d'une AUTRE origine (S5 bis, L3) : MESURE.
        async 'S5 bis'(browser) {
            const context = await browser.newContext();
            try {
                const a = await context.newPage();
                await login(a, origin, 'un');
                await expectPage(a, 'dashboard');
                await a.goto(`${other}/y`);
                const [opened] = await Promise.all([
                    context.waitForEvent('page'),
                    a.evaluate((url) => {
                        window.open(url);
                    }, `${origin}/dashboard`),
                ]);
                await opened.waitForLoadState();
                await heading(opened).waitFor({ timeout: READY_MS });
                const title = (await heading(opened).textContent())?.trim();
                return `MESURE ${title === PAGE_TITLES.enter ? 'non connecté' : `connecté (${title})`}`;
            } finally {
                await context.close();
            }
        },
        async S6(browser) {
            const context = await browser.newContext();
            try {
                const page = await context.newPage();
                await login(page, origin, 'un');
                await expectPage(page, 'dashboard');
                // Une entrée d'historique protégée avant la déconnexion.
                await page.goto(`${origin}/catalogue`);
                await expectPage(page, 'catalogue');
                await page.getByRole('button', { name: logoutLabel }).click();
                await expectPage(page, 'enter');
                assert.equal(
                    await page.evaluate(() => sessionStorage.length),
                    0,
                    'stockage non vidé'
                );
                await page.goBack();
                try {
                    await expectPage(page, 'enter');
                } catch {
                    const title = (
                        await heading(page)
                            .textContent()
                            .catch(() => '')
                    )?.trim();
                    throw new Error(
                        `retour arrière : page « ${title} » à ${new URL(page.url()).pathname}`
                    );
                }
            } finally {
                await context.close();
            }
        },
        async S7(browser) {
            const context = await browser.newContext();
            try {
                const page = await context.newPage();
                await login(page, origin, 'un');
                await expectPage(page, 'dashboard');
                backend.setMode('expire');
                await page.reload();
                await expectPage(page, 'dashboard');
                await page.goto(`${origin}/catalogue`);
                await expectPageOr(
                    page,
                    'enter',
                    '401 sans retour à la connexion'
                );
                assert.equal(
                    await storage(page, key),
                    null,
                    'clé gardée après un 401'
                );
                await page.reload();
                await expectPage(page, 'enter');
            } finally {
                backend.setMode('normal');
                await context.close();
            }
        },
        // Enregistrements falsifiés, un par règle de V3.7.3 point 4 : clé
        // EFFACÉE, non connecté. Le chemin non admis du menu suit la décision
        // T-B3 de l'étape B (règle de l'ouverture, `sessionMenu`) : session
        // ADMISE, chemin FILTRÉ, jamais affiché. L'injection est vérifiée par
        // un marqueur (une valeur que le stockage refuserait ne prouverait
        // rien).
        async S8(browser, { record }) {
            const valid = JSON.parse(record);
            const outside = {
                [menu.label_pointer.slice(1)]: 'Hors route',
                [menu.path_pointer.slice(1)]: '/non-admis',
            };
            const forged = {
                'JSON invalide': '{',
                'clé en trop': JSON.stringify({ ...valid, intrus: 1 }),
                'autre appli': JSON.stringify({ ...valid, app: 'autre-appli' }),
                'v faux': JSON.stringify({ ...valid, v: Number(valid.v) + 1 }),
                'jeton avec espace': JSON.stringify({
                    ...valid,
                    token: 'jeton un',
                }),
                'étape inconnue': JSON.stringify({
                    ...valid,
                    acknowledged: [...valid.acknowledged, 'inconnue'],
                }),
                // Revue A de l'étape D (A-3) : l'enregistrement VALIDE
                // complété d'espaces, du JSON valide qu'aucune autre règle
                // ne refuse ; à la borne exacte, il est repris (plus bas).
                'taille au-dessus de la borne':
                    record + ' '.repeat(maxChars + 1 - record.length),
            };
            const inject = async (context, value) =>
                context.addInitScript(
                    ([name, content, at]) => {
                        if (
                            location.origin !== at ||
                            sessionStorage.getItem('__banc')
                        )
                            return;
                        sessionStorage.setItem('__banc', '1');
                        try {
                            sessionStorage.setItem(name, content);
                            sessionStorage.setItem('__banc_ecrit', '1');
                        } catch {
                            sessionStorage.setItem('__banc_ecrit', '0');
                        }
                    },
                    [key, value, origin]
                );
            for (const [rule, value] of Object.entries(forged)) {
                const context = await browser.newContext();
                try {
                    await inject(context, value);
                    const page = await context.newPage();
                    await page.goto(`${origin}/dashboard`);
                    assert.equal(
                        await storage(page, '__banc_ecrit'),
                        '1',
                        `${rule} : valeur non injectée`
                    );
                    try {
                        await expectPage(page, 'enter');
                    } catch {
                        const title = (
                            await heading(page).textContent()
                        )?.trim();
                        throw new Error(
                            `${rule} : enregistrement repris (page « ${title} »)`
                        );
                    }
                    assert.equal(
                        await storage(page, key),
                        null,
                        `${rule} : clé gardée`
                    );
                } finally {
                    await context.close();
                }
            }
            const context = await browser.newContext();
            try {
                await inject(
                    context,
                    JSON.stringify({
                        ...valid,
                        menu: [
                            ...(Array.isArray(valid.menu) ? valid.menu : []),
                            outside,
                        ],
                    })
                );
                const page = await context.newPage();
                await page.goto(`${origin}/dashboard`);
                assert.equal(
                    await storage(page, '__banc_ecrit'),
                    '1',
                    'menu : valeur non injectée'
                );
                await expectPage(page, 'dashboard');
                assert.ok(
                    (await page.locator('nav a').count()) > 0,
                    'menu absent'
                );
                assert.equal(
                    await page.locator('a[href="/non-admis"]').count(),
                    0,
                    'chemin non admis affiché dans le menu'
                );
            } finally {
                await context.close();
            }
            // Le même enregistrement complété JUSQU'À la borne exacte est
            // repris : le refus du cas « au-dessus » vient de la borne seule.
            const bound = await browser.newContext();
            try {
                await inject(
                    bound,
                    record + ' '.repeat(maxChars - record.length)
                );
                const page = await bound.newPage();
                await page.goto(`${origin}/dashboard`);
                assert.equal(
                    await storage(page, '__banc_ecrit'),
                    '1',
                    'borne exacte : valeur non injectée'
                );
                await expectPageOr(
                    page,
                    'dashboard',
                    'borne exacte : enregistrement refusé'
                );
            } finally {
                await bound.close();
            }
        },
        // Étapes falsifiées mais bien formées : ADMISES (garde d'affichage) ;
        // le faux serveur refuse la première opération protégée (403).
        async 'S8-403'(browser, { stageRecord, stageId }) {
            const valid = JSON.parse(stageRecord);
            const forged = JSON.stringify({
                ...valid,
                acknowledged: [
                    ...new Set([...(valid.acknowledged ?? []), stageId]),
                ],
            });
            const context = await browser.newContext();
            try {
                await context.addInitScript(
                    ([name, content, at]) => {
                        if (
                            location.origin === at &&
                            !sessionStorage.getItem('__banc')
                        ) {
                            sessionStorage.setItem('__banc', '1');
                            sessionStorage.setItem(name, content);
                        }
                    },
                    [key, forged, origin]
                );
                const page = await context.newPage();
                await page.goto(`${origin}/dashboard`);
                await expectPage(page, 'dashboard');
                backend.setMode('refuse-une');
                const mark = backend.requests.length;
                await page.goto(`${origin}/catalogue`);
                await expectPage(page, 'catalogue');
                await page.waitForFunction(
                    () =>
                        document
                            .querySelector('[data-etat]')
                            ?.getAttribute('data-etat') === 'error',
                    null,
                    { timeout: READY_MS }
                );
                assert.ok(
                    protectedCalls(mark).length > 0,
                    'aucune opération protégée'
                );
            } finally {
                backend.setMode('normal');
                await context.close();
            }
        },
        async S9(browser) {
            const context = await browser.newContext();
            const errors = [];
            try {
                await context.addInitScript(() => {
                    Object.defineProperty(window, 'sessionStorage', {
                        get() {
                            throw new DOMException(
                                'Stockage bloqué.',
                                'SecurityError'
                            );
                        },
                    });
                });
                const page = await context.newPage();
                page.on('pageerror', (error) =>
                    errors.push(String(error.message))
                );
                page.on('console', (message) => {
                    if (message.type() === 'error') errors.push(message.text());
                });
                await login(page, origin, 'un');
                await expectPage(page, 'dashboard');
                await page.reload();
                await expectPage(page, 'enter');
                assert.deepEqual(errors, [], 'erreurs de console');
            } finally {
                await context.close();
            }
        },
        // Aucun autre stockage (V3.7.10 point 2, V4.7 point 9).
        async S10(browser) {
            const context = await browser.newContext();
            try {
                const page = await context.newPage();
                const inspect = async (when) => {
                    const seen = await page.evaluate(async () => ({
                        local: Object.entries(localStorage),
                        cookie: document.cookie,
                        databases: (await indexedDB.databases()).map(
                            (entry) => entry.name
                        ),
                        caches: await caches.keys(),
                        session: Object.keys(sessionStorage),
                    }));
                    const all = JSON.stringify([
                        seen.local,
                        seen.cookie,
                        seen.caches,
                    ]);
                    assert.ok(
                        !all.includes('jeton-un'),
                        `${when} : jeton hors du stockage de session`
                    );
                    assert.deepEqual(seen.local, [], `${when} : localStorage`);
                    assert.equal(seen.cookie, '', `${when} : cookie`);
                    assert.deepEqual(seen.databases, [], `${when} : IndexedDB`);
                    assert.ok(
                        seen.session.every((name) => name === key),
                        `${when} : autre clé de session`
                    );
                    return seen;
                };
                await login(page, origin, 'un');
                await expectPage(page, 'dashboard');
                await inspect('après la connexion');
                await page.reload();
                await expectPage(page, 'dashboard');
                await inspect('après le F5');
                await page.getByRole('button', { name: logoutLabel }).click();
                await expectPage(page, 'enter');
                const after = await inspect('après la déconnexion');
                assert.deepEqual(
                    after.session,
                    [],
                    'clé gardée après la déconnexion'
                );
            } finally {
                await context.close();
            }
        },
        // Configuration régénérée : empreinte différente → effacée.
        async S13(browser, { record }) {
            const valid = JSON.parse(record);
            const forged = JSON.stringify({ ...valid, config: 'f'.repeat(64) });
            const context = await browser.newContext();
            try {
                await context.addInitScript(
                    ([name, content, at]) => {
                        if (
                            location.origin === at &&
                            !sessionStorage.getItem('__banc')
                        ) {
                            sessionStorage.setItem('__banc', '1');
                            sessionStorage.setItem(name, content);
                        }
                    },
                    [key, forged, origin]
                );
                const page = await context.newPage();
                await page.goto(`${origin}/dashboard`);
                await expectPage(page, 'enter');
                assert.equal(
                    await storage(page, key),
                    null,
                    'configuration différente reprise'
                );
            } finally {
                await context.close();
            }
        },
    };
}

// Un enregistrement valide de l'onglet, lu après une vraie connexion.
export async function capturedRecord(browser, { origin, key }, user) {
    const context = await browser.newContext();
    try {
        const page = await context.newPage();
        await login(page, origin, user);
        await expectPage(page, user === 'etape' ? 'agree' : 'dashboard');
        const record = await storage(page, key);
        assert.ok(
            record && record !== 'INACCESSIBLE',
            'aucun enregistrement après la connexion'
        );
        return record;
    } finally {
        await context.close();
    }
}
