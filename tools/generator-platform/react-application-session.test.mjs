// Lot 2, étape D, commit 12 (conception v3 V3.7, v4 V4.7 ; v1 § 4.6) : session
// React du socle, gardée dans l'onglet dès sa naissance. Le magasin et le
// transport React sont SANS framework : leur TypeScript RENDU est transpilé
// puis EXÉCUTÉ sous Node, avec un onglet factice (stockage de session,
// ouvreur, stockage bloqué) et un `fetch` factice. Contrôle de texte des
// fichiers rendus de la coque et du socle (V3.7.10 point 1, V4.7 points 3, 5
// et 9) ; la clé suit le préfixe (S12). Le rendu React DOM (garde, menu,
// hooks) est prouvé par les specs rendues du socle, lancées par la preuve
// native (`react-session-native.test.mjs`).
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';
import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import { sha256, stableStringify } from './core/generation-manifest.mjs';
import { productNameForms } from './core/product-identity.mjs';
import { tabSessionKey } from './renderers/angular-application-session-renderer.mjs';
import { coqueSpecifiers } from './renderers/external-product-layout.mjs';
import { renderReactApplicationSession } from './renderers/react-application-session-renderer.mjs';
import { renderReactSpaShell } from './renderers/react-spa-shell-renderer.mjs';
import { FIXTURE_PREFIX } from './test-support/application-design-fixture.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';

const APP = 'tab-session';
const KEY = tabSessionKey(FIXTURE_PREFIX, APP);
const FIELDS = [
    'acknowledged',
    'app',
    'config',
    'menu',
    'paths',
    'permissions',
    'stages',
    'token',
    'v',
];
const MODULES = ['session.projection', 'session.store', 'session.transport'];
const FAMILY = 'clé de session de l’onglet';

const transpile = (source) =>
    ts.transpileModule(source, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
        },
        reportDiagnostics: false,
    }).outputText;

// Fixture de session d'un domaine, rendue en React (mode extérieur), puis le
// magasin, la projection et le transport RENDUS, chargés depuis un dossier
// temporaire (imports relatifs liés aux modules transpilés).
async function renderedSession(t, domain) {
    const fixture = await createApplicationSessionFixture({ domain });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const experience = fixture.design.experiences[0];
    const files = await renderReactApplicationSession({
        design: fixture.design,
        experience,
        prefix: FIXTURE_PREFIX,
        appName: APP,
        layout: coqueSpecifiers(APP),
        routePattern: '^/$',
    });
    const root = await mkdtemp(join(tmpdir(), 'react-session-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const name of MODULES) {
        const text = transpile(files[`src/app/session/${name}.ts`]).replace(
            /from '\.\/(session\.[a-z]+)'/g,
            "from './$1.mjs'"
        );
        await writeFile(join(root, `${name}.mjs`), text);
    }
    const load = (name) =>
        import(pathToFileURL(join(root, `${name}.mjs`)).href);
    const [projection, store, transport] = await Promise.all(MODULES.map(load));
    const config = sessionRenderConfiguration(fixture.design, experience);
    // Point d'accès du service des opérations protégées (forme du banc).
    const [operation] = config.protected_operations;
    const endpoint = {
        contract_id: operation.contract_id,
        service_id: operation.service_id,
        base_url: `https://${domain}.example/api`,
    };
    return {
        fixture,
        endpoint,
        files,
        config,
        digest: sha256(stableStringify(config)),
        projection,
        store,
        transport,
    };
}

// Stockage de session factice, au comportement de `Storage`.
class TabStorage {
    entries = new Map();
    get length() {
        return this.entries.size;
    }
    key(index) {
        return [...this.entries.keys()][index] ?? null;
    }
    getItem(key) {
        return this.entries.has(key) ? this.entries.get(key) : null;
    }
    setItem(key, value) {
        this.entries.set(key, String(value));
    }
    removeItem(key) {
        this.entries.delete(key);
    }
}

// Onglet factice : son stockage de session, son ouvreur ; `localStorage`
// LÈVE à toute lecture (la session n'y touche jamais, S10) ; `blocked` :
// l'accès au stockage de session lève (S9).
function tab({
    storage = new TabStorage(),
    opener = null,
    blocked = false,
} = {}) {
    const view = { opener };
    Object.defineProperty(view, 'sessionStorage', {
        get() {
            if (blocked) throw new Error('SecurityError');
            return storage;
        },
    });
    Object.defineProperty(view, 'localStorage', {
        get() {
            throw new Error('localStorage lu par la session');
        },
    });
    return { view, storage };
}

// Valeur posée à un pointeur JSON (objets créés en chemin).
function place(target, path, value) {
    const keys = path
        .slice(1)
        .split('/')
        .map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
    let current = target;
    for (const key of keys.slice(0, -1)) {
        if (!current[key] || typeof current[key] !== 'object')
            current[key] = {};
        current = current[key];
    }
    current[keys.at(-1)] = value;
    return target;
}

const open = (session, context) =>
    session.establish(
        context.config.producer,
        context.fixture.sessionResult,
        session.epoch()
    );
// Un document neuf de l'onglet : le magasin renaît (rechargement, F5).
const documentOf = (context, onglet) =>
    new context.store.ApplicationSession({
        storageKey: KEY,
        view: onglet.view,
        endpoints: [context.endpoint],
    });

for (const domain of SESSION_FIXTURE_DOMAINS) {
    test(`S1, S2 : la projection est gardée dans l'onglet et reprise au document suivant : ${domain}`, async (t) => {
        const context = await renderedSession(t, domain);
        const onglet = tab();
        const first = documentOf(context, onglet);
        assert.equal(first.connected(), false);
        const next = open(first, context);
        assert.equal(first.connected(), true);
        const raw = onglet.storage.getItem(KEY);
        assert.ok(raw, 'S1 : projection écrite à l’ouverture');
        const value = JSON.parse(raw);
        assert.deepEqual(Object.keys(value).sort(), FIELDS);
        assert.equal(value.app, APP);
        assert.equal(value.config, context.digest);
        assert.deepEqual([...onglet.storage.entries.keys()], [KEY]);
        // Rechargement : un document neuf, la même session, la même étape.
        const reloaded = documentOf(context, onglet);
        assert.equal(reloaded.connected(), true, 'S1 : reprise au F5');
        assert.equal(reloaded.nextPath(), next, 'S1 : même destination');
        assert.deepEqual(reloaded.menu(), first.menu(), 'S1 : même menu');
        const stage = reloaded.stage();
        assert.ok(stage, 'S2 : la fixture ouvre sur une étape');
        const condition = stage.completion.result_condition;
        const result = condition
            ? place({}, condition.pointer, condition.equals)
            : {};
        reloaded.complete(
            stage.id,
            stage.completion.producer,
            result,
            reloaded.epoch()
        );
        if (stage.completion.effect === 'acknowledge') {
            const after = documentOf(context, onglet);
            assert.equal(after.connected(), true);
            assert.notEqual(
                after.stage()?.id,
                stage.id,
                'S2 : une étape franchie ne revient pas'
            );
        } else
            assert.equal(
                onglet.storage.getItem(KEY),
                null,
                'S2 : clear-and-reconnect efface l’onglet'
            );
    });

    test(`S5, S6 : copie par un ouvreur effacée ; déconnexion qui efface l'onglet : ${domain}`, async (t) => {
        const context = await renderedSession(t, domain);
        const onglet = tab();
        open(documentOf(context, onglet), context);
        // Contexte auxiliaire : la plate-forme a copié le stockage (norme
        // HTML) ; l'ouvreur est un objet, même fermé (V4.7 point 3).
        const copy = tab({ storage: onglet.storage, opener: { closed: true } });
        const opened = documentOf(context, copy);
        assert.equal(
            opened.connected(),
            false,
            'S5 : copie d’un ouvreur reprise'
        );
        assert.equal(
            onglet.storage.getItem(KEY),
            null,
            'S5 : copie non effacée'
        );
        const again = tab();
        const session = documentOf(context, again);
        open(session, context);
        assert.equal(session.clear(), true);
        assert.equal(session.connected(), false);
        assert.equal(
            again.storage.length,
            0,
            'S6 : stockage non vidé à la déconnexion'
        );
        assert.equal(documentOf(context, again).connected(), false);
    });

    test(`S8, S13 : un enregistrement falsifié est effacé, jamais repris : ${domain}`, async (t) => {
        const context = await renderedSession(t, domain);
        const onglet = tab();
        open(documentOf(context, onglet), context);
        const valid = JSON.parse(onglet.storage.getItem(KEY));
        const forged = {
            'JSON invalide': '{',
            'clé en trop': JSON.stringify({ ...valid, extra: 1 }),
            'autre appli': JSON.stringify({ ...valid, app: 'autre' }),
            'version fausse': JSON.stringify({ ...valid, v: 2 }),
            'jeton avec espace': JSON.stringify({ ...valid, token: 'a b' }),
            'étape inconnue': JSON.stringify({
                ...valid,
                stages: { ...valid.stages, inconnue: true },
            }),
            'S13 configuration changée': JSON.stringify({
                ...valid,
                config: 'f'.repeat(64),
            }),
            'taille au-dessus de la borne': 'x'.repeat(
                context.projection.TAB_SESSION_MAX_CHARS + 1
            ),
        };
        for (const [label, raw] of Object.entries(forged)) {
            const storage = new TabStorage();
            storage.setItem(KEY, raw);
            const session = documentOf(context, tab({ storage }));
            assert.equal(session.connected(), false, `S8 ${label} : repris`);
            assert.equal(
                storage.getItem(KEY),
                null,
                `S8 ${label} : non effacé`
            );
        }
        // L'enregistrement valide, lui, est repris.
        const storage = new TabStorage();
        storage.setItem(KEY, JSON.stringify(valid));
        assert.equal(documentOf(context, tab({ storage })).connected(), true);
    });

    test(`S9, S12 : stockage bloqué, la session vit en mémoire ; clés d'un autre préfixe effacées : ${domain}`, async (t) => {
        const context = await renderedSession(t, domain);
        const blocked = tab({ blocked: true });
        const session = documentOf(context, blocked);
        assert.doesNotThrow(
            () => open(session, context),
            'S9 : stockage bloqué'
        );
        assert.equal(session.connected(), true, 'S9 : session en mémoire');
        assert.equal(
            documentOf(context, blocked).connected(),
            false,
            'S9 : F5 déconnecte'
        );
        const storage = new TabStorage();
        const stale = `qz9y-session-v1:${APP}`;
        assert.notEqual(stale, KEY);
        storage.setItem(stale, 'ancien');
        storage.setItem('qz9y-session-v1:autre-appli', 'autre');
        documentOf(context, tab({ storage }));
        assert.equal(
            storage.getItem(stale),
            null,
            'S12 : clé d’un ancien préfixe gardée'
        );
        assert.equal(storage.getItem('qz9y-session-v1:autre-appli'), 'autre');
    });

    test(`frontière du Bearer et transport : jeton des seules opérations protégées, 401 qui efface, époque : ${domain}`, async (t) => {
        const context = await renderedSession(t, domain);
        const onglet = tab();
        const session = documentOf(context, onglet);
        const calls = [];
        let reply = () => new Response('{}', { status: 200 });
        const transport = new context.transport.SessionTransport(
            session,
            async (url, init) => {
                calls.push({ url, init });
                return reply();
            }
        );
        const [operation] = context.config.protected_operations;
        const base = context.endpoint.base_url;
        const protectedUrl =
            base +
            operation.path.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, 'valeur');
        await assert.rejects(
            transport.request(protectedUrl, { method: operation.method }),
            (error) => error?.code === 'SESSION_REQUIRED',
            'opération protégée sans session'
        );
        assert.equal(calls.length, 0, 'aucune requête sans session');
        open(session, context);
        await transport.request(protectedUrl, { method: operation.method });
        assert.equal(
            calls[0].init.headers.Authorization,
            `Bearer ${JSON.parse(onglet.storage.getItem(KEY)).token}`,
            'Bearer d’une opération protégée'
        );
        assert.equal(calls[0].init.redirect, 'error');
        assert.equal(calls[0].init.credentials, 'omit');
        assert.equal(calls[0].init.cache, 'no-store');
        await transport.request(protectedUrl, {
            method: operation.method,
            skipAuth: true,
        });
        assert.equal(
            calls[1].init.headers.Authorization,
            undefined,
            'skipAuth : jeton envoyé'
        );
        assert.equal(calls[1].init.redirect, 'error');
        assert.equal(calls[1].init.credentials, 'omit');
        assert.equal(calls[1].init.cache, 'no-store');
        await transport.request(`${base}/autre/chemin`, { method: 'GET' });
        assert.equal(
            calls[2].init.headers.Authorization,
            undefined,
            'hors contrat : jeton envoyé'
        );
        // Une URL relative ne porte jamais le jeton (b′, ADR 0108).
        await transport.request(
            protectedUrl.slice(new URL(protectedUrl).origin.length),
            { method: operation.method }
        );
        assert.equal(
            calls[3].init.headers.Authorization,
            undefined,
            'URL relative : jeton envoyé'
        );
        // Changement de session pendant l'appel : la réponse est refusée.
        reply = () => {
            session.clear();
            open(session, context);
            return new Response('{}', { status: 200 });
        };
        await assert.rejects(
            transport.request(protectedUrl, { method: operation.method }),
            (error) => error?.code === 'SESSION_CHANGED',
            'réponse d’une autre époque acceptée'
        );
        // Expiration constatée par le serveur (S7) : le 401 efface la session
        // et la clé de l'onglet.
        reply = () => new Response('', { status: 401 });
        const response = await transport.request(protectedUrl, {
            method: operation.method,
        });
        assert.equal(response.status, 401);
        assert.equal(session.connected(), false, 'S7 : 401 sans effacement');
        assert.equal(
            onglet.storage.getItem(KEY),
            null,
            'S7 : clé gardée après 401'
        );
    });

    // V3.7.10 point 1, V4.7 points 3, 5 et 9 : sur TOUS les fichiers rendus
    // de la coque et du socle React, `sessionStorage` n'apparaît que dans le
    // magasin, à travers la clé fournie par la coque ; aucun autre stockage,
    // aucune ouverture de fenêtre, aucun `rel` d'ouvreur, aucune cible de base,
    // aucune affectation de l'ouvreur ; sa seule lecture est dans le magasin.
    test(`V3.7.10 : stockages et ouvreur, contrôle de texte des fichiers React rendus : ${domain}`, async (t) => {
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        const external = await renderReactSpaShell({
            design: fixture.design,
            experienceId: fixture.design.experiences[0].id,
            appName: APP,
            designPath: 'descriptions/design.json',
            designSha256: 'c'.repeat(64),
            externalWorkspace: true,
            prefix: FIXTURE_PREFIX,
        });
        const all = { ...external.files, ...external.seeds };
        const store = `libs/${APP}-socle/src/session/session.store.ts`;
        const entries = Object.entries(all);
        const matching = (pattern) =>
            entries
                .filter(([, content]) => pattern.test(content))
                .map(([path]) => path);
        assert.deepEqual(matching(/\bsessionStorage\b/), [store]);
        assert.match(all[store], /view\?\.sessionStorage/);
        for (const pattern of [
            /\blocalStorage\b/,
            /\bindexedDB\b/,
            /\bdocument\s*\.\s*cookie\b/,
            /\bcookieStore\b/,
            /\b(?:window|globalThis|self|top|parent)\s*\.\s*open\s*\(/,
            /\brel\s*=\s*\{?\s*["'][^"']*\bopener\b/i,
            /<base\b[^>]*\btarget\s*=/i,
            /\bopener\s*(?:\.\s*location\s*)?=(?!=)/,
        ])
            assert.deepEqual(matching(pattern), [], String(pattern));
        assert.deepEqual(matching(/\bopener\b/), [store]);
        // La clé vient de la coque seule (forme du préfixe, famille MARQUE).
        const main = all[`apps/${APP}/src/main.tsx`];
        assert.ok(
            main.includes(`'${KEY}'`),
            'clé de l’onglet absente de la coque'
        );
        assert.deepEqual(
            [...(productNameForms(main).get(FAMILY) ?? [])],
            [FIXTURE_PREFIX],
            'S12 : la clé n’est pas une forme du préfixe de la famille de l’onglet'
        );
        for (const [path, content] of entries)
            if (path.startsWith('libs/')) {
                assert.equal(
                    content.includes(KEY),
                    false,
                    `${path} : clé dans le socle`
                );
                assert.deepEqual(
                    [...productNameForms(content)],
                    [],
                    `${path} : forme du préfixe hors de la coque`
                );
            }
    });
}
