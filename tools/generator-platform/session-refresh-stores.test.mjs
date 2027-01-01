import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { canonicalOperationPath } from './core/application-design-session.mjs';
import { compileChallenge } from './core/session-challenge.mjs';
import {
    bindSessionProtocols,
    composedSession,
} from './core/session-protocol.mjs';
import { sessionRefreshConfiguration } from './core/session-refresh.mjs';
import { renderAngularApplicationSession } from './renderers/angular-application-session-renderer.mjs';
import { coqueSpecifiers } from './renderers/external-product-layout.mjs';
import { renderReactApplicationSession } from './renderers/react-application-session-renderer.mjs';
import {
    challengeFixture,
    UNKNOWN,
} from './test-support/session-challenge-fixture.mjs';
import {
    REFRESH_CONTRACTS,
    refreshDesign,
    refreshOpenApi,
} from './test-support/session-refresh-fixture.mjs';

const require = createRequire(import.meta.url);
const tick = () => new Promise((done) => setImmediate(done));

async function generatedStore(
    t,
    stack,
    design,
    refresh,
    challenge,
    currentPage = 'studio'
) {
    const angular = stack === 'angular';
    const render = angular
        ? renderAngularApplicationSession
        : renderReactApplicationSession;
    const files = await render({
        design,
        experience: design.experiences[0],
        challenge,
        refresh,
        prefix: 'app',
        appName: 'tab-session',
        layout: coqueSpecifiers('tab-session'),
        routePattern: '^/$',
    });
    const modules = new Map([['../journal', { warn: () => undefined }]]);
    function load(id) {
        if (modules.has(id)) return modules.get(id);
        if (!id.startsWith('./')) return require(id);
        const source = files['src/app/session/' + id.slice(2) + '.ts'];
        const { outputText } = ts.transpileModule(
            source.replaceAll('import.meta.env.DEV', 'false'),
            {
                compilerOptions: {
                    experimentalDecorators: true,
                    module: ts.ModuleKind.CommonJS,
                    target: ts.ScriptTarget.ES2023,
                },
            }
        );
        const exports = {};
        modules.set(id, exports);
        new Function('exports', 'require', outputText)(exports, load);
        return exports;
    }

    const calls = [];
    const values = new Map();
    const view = Object.assign(new EventTarget(), {
        document: Object.assign(new EventTarget(), {
            visibilityState: 'visible',
            baseURI: 'https://example.test/',
            location: { href: 'https://example.test/' },
            querySelectorAll: () => [],
        }),
        opener: null,
        navigator: { onLine: true },
        sessionStorage: {
            length: 0,
            getItem: (key) => values.get(key) ?? null,
            setItem: (key, value) => values.set(key, value),
            removeItem: (key) => values.delete(key),
        },
        fetch(url, { signal }) {
            return new Promise((resolve, reject) => {
                calls.push({ url, resolve });
                signal.addEventListener('abort', () => reject(signal.reason), {
                    once: true,
                });
            });
        },
    });
    if (angular) require('@angular/compiler');
    const { ApplicationSession, SESSION_CONFIGURATION } =
        load('./session.store');
    const endpoints = [{ ...refresh, base_url: 'https://example.test/api' }];
    const history = [];
    let store;
    if (angular) {
        const {
            Injector,
            LOCALE_ID,
            runInInjectionContext,
        } = require('@angular/core');
        const { DOCUMENT } = require('@angular/common');
        const { Router } = require('@angular/router');
        const { SESSION_STORAGE_KEY, SESSION_ENDPOINTS } =
            load('./session.types');
        const { RESPONSE_LIMIT } = load('./response-limits');
        const router = {
            events: { subscribe: () => ({ unsubscribe: () => undefined }) },
            currentNavigation: () => null,
            routerState: {
                snapshot: {
                    root: { firstChild: { data: { page_id: currentPage } } },
                },
            },
            url: '/' + currentPage,
            navigateByUrl(path) {
                history.push(path);
                this.url = path;
            },
        };
        const injector = Injector.create({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: view } },
                { provide: LOCALE_ID, useValue: 'fr' },
                { provide: Router, useValue: router },
                { provide: SESSION_STORAGE_KEY, useValue: 'tab' },
                { provide: SESSION_ENDPOINTS, useValue: endpoints },
                { provide: RESPONSE_LIMIT, useValue: 1 << 20 },
            ],
        });
        store = runInInjectionContext(injector, () => new ApplicationSession());
        t.after(() => injector.destroy());
    } else {
        store = new ApplicationSession({ view, storageKey: 'tab', endpoints });
    }
    t.after(() => {
        store.clear();
        store.refresh.dispose();
    });
    return {
        store,
        load,
        calls,
        values,
        history,
        producer: SESSION_CONFIGURATION.producer,
    };
}

const page = (id, titre = id) => ({ titre, chemin: '/' + id });
const projection = (ids, menu = ids.map((id) => page(id))) => ({
    personne: {},
    chemins: ids.map((id) => '/' + id),
    menu,
});

async function stageFixture(t, stack, effect) {
    const design = refreshDesign();
    const { session, page_ids } = design.experiences[0];
    design.pages.push({
        id: 'etape',
        path: '/etape',
        access: { mode: 'authenticated', permissions: [] },
    });
    page_ids.push('etape');
    session.stages = [
        {
            id: 'mot-de-passe',
            page_id: 'etape',
            predicate: { pointer: '/personne/revoir', operator: 'is-true' },
            completion: { effect, producer: session.producer },
        },
    ];
    const openApi = refreshOpenApi();
    openApi.paths['/sessions'].get.responses[200].content[
        'application/json'
    ].schema.properties.personne = {
        type: 'object',
        required: ['revoir'],
        properties: { revoir: { type: 'boolean' } },
    };
    const refresh = await sessionRefreshConfiguration(
        design,
        design.experiences[0],
        REFRESH_CONTRACTS,
        () => JSON.stringify(openApi)
    );
    return generatedStore(t, stack, design, refresh, undefined, 'etape');
}

async function homeFixture(t, stack, { openHome = false } = {}) {
    const design = refreshDesign();
    const experience = design.experiences[0];
    if (openHome) design.pages[1].access.any_signed_in_user = true;
    design.pages.push({
        id: 'agenda',
        path: '/agenda',
        access: { mode: 'authenticated', permissions: [] },
    });
    design.pages.push(
        {
            id: 'dossier',
            path: '/dossier',
            access: { mode: 'authenticated', permissions: [] },
        },
        {
            id: 'fiche',
            path: '/fiche',
            access: {
                mode: 'authenticated',
                permissions: [],
                path_from_page_id: 'dossier',
            },
        }
    );
    experience.page_ids.push('agenda', 'dossier', 'fiche');
    const refresh = await sessionRefreshConfiguration(
        design,
        experience,
        REFRESH_CONTRACTS,
        () => JSON.stringify(refreshOpenApi())
    );
    return generatedStore(t, stack, design, refresh);
}

for (const stack of ['angular', 'react']) {
    test(
        stack + ' remplace la préférence uniquement sur les adresses déclarées',
        async (t) => {
            const { store, load } = await homeFixture(t, stack);
            const targets = [
                'https://example.test/api/items',
                'https://example.test/api-other/items',
                'https://other.example/api/items',
            ];
            const received = [];
            if (stack === 'angular') {
                const {
                    Injector,
                    runInInjectionContext,
                } = require('@angular/core');
                const {
                    HttpContext,
                    HttpRequest,
                } = require('@angular/common/http');
                const { of } = require('rxjs');
                const { SESSION_ENDPOINTS } = load('./session.types');
                const { ApplicationSession } = load('./session.store');
                const { RESPONSE_LIMIT } = load('./response-limits');
                const { SKIP_AUTH } = load('./auth-context.token');
                const { applicationSessionInterceptor } = load(
                    './session.interceptor'
                );
                const injector = Injector.create({
                    providers: [
                        { provide: ApplicationSession, useValue: store },
                        {
                            provide: SESSION_ENDPOINTS,
                            useValue: [
                                { base_url: 'https://example.test/api' },
                            ],
                        },
                        { provide: RESPONSE_LIMIT, useValue: 1 << 20 },
                    ],
                });
                t.after(() => injector.destroy());
                for (const url of targets) {
                    const request = new HttpRequest('GET', url, {
                        context: new HttpContext().set(SKIP_AUTH, true),
                    });
                    runInInjectionContext(injector, () =>
                        applicationSessionInterceptor(request, (sent) => {
                            received.push(
                                sent.headers.getAll('Accept-Language') ?? []
                            );
                            return of();
                        }).subscribe()
                    );
                }
            } else {
                const { SessionTransport } = load('./session.transport');
                const transport = new SessionTransport(
                    store,
                    async (_url, { headers }) => {
                        received.push(
                            Object.entries(headers)
                                .filter(
                                    ([name]) =>
                                        name.toLowerCase() === 'accept-language'
                                )
                                .map(([, value]) => value)
                        );
                        return new Response(null, { status: 204 });
                    }
                );
                for (const [index, url] of targets.entries())
                    await transport.request(url, {
                        skipAuth: true,
                        headers:
                            index === 0
                                ? {
                                      'accept-language': 'en',
                                      'Accept-Language': 'de',
                                  }
                                : {},
                    });
            }
            assert.deepEqual(received, [['fr'], [], []]);
        }
    );

    test(stack + ' efface la session gardée au 401 du signal', async (t) => {
        const { store, calls, values, history, producer } = await homeFixture(
            t,
            stack
        );
        store.establish(
            producer,
            { jeton: 'jeton', ...projection(['studio']) },
            store.epoch()
        );
        calls[0].resolve(new Response(null, { status: 503 }));
        calls[1].resolve(new Response(null, { status: 401 }));
        await tick();
        assert.equal(store.connected(), false);
        assert.equal(values.size, 0);
        assert.equal(store.destination('studio'), '/connexion');
        if (stack === 'angular') assert.deepEqual(history, ['/connexion']);
    });

    test(
        stack +
            ' choisit la première page du menu à la connexion et après retrait de l’accueil',
        async (t) => {
            const { store, calls, history, producer } = await homeFixture(
                t,
                stack
            );
            const remainder = projection(
                ['planning', 'agenda', 'fiche'],
                [
                    page('studio'),
                    page('fiche'),
                    page('agenda'),
                    page('planning'),
                ]
            );
            assert.equal(
                store.establish(
                    producer,
                    { jeton: 'premier', ...remainder },
                    store.epoch()
                ),
                '/agenda'
            );
            store.clear();
            await tick();
            assert.equal(
                store.establish(
                    producer,
                    {
                        jeton: 'second',
                        ...projection(['studio', 'agenda', 'planning']),
                    },
                    store.epoch()
                ),
                '/studio'
            );
            const changes = [];
            store.beforeSessionChange((change) =>
                changes.push({
                    change,
                    destination: store.destination('studio'),
                })
            );
            calls
                .filter(({ url }) => url.endsWith('/sessions'))
                .at(-1)
                .resolve(Response.json(remainder));
            await tick();
            assert.deepEqual(changes[0].change.removedPageIds, ['studio']);
            assert.equal(changes[0].destination, null);
            assert.equal(store.destination('studio'), '/agenda');
            if (stack === 'angular') assert.deepEqual(history, ['/agenda']);
            else assert.equal(store.getSnapshot().change, changes[0].change);
        }
    );

    test(
        stack +
            ' annonce l’accueil retiré sans reboucler et accepte un titre vide',
        async (t) => {
            const { store, calls, history, producer } = await homeFixture(
                t,
                stack
            );
            store.establish(
                producer,
                { jeton: 'jeton', ...projection(['studio', 'planning']) },
                store.epoch()
            );
            const removed = [];
            store.beforeSessionChange(({ removedPageIds }) =>
                removed.push(...removedPageIds)
            );
            calls[0].resolve(
                Response.json(projection([], [page('planning', '')]))
            );
            await tick();
            assert.deepEqual(removed, ['studio', 'planning']);
            assert.equal(store.destination('studio'), null);
            assert.equal(store.nextPath(), '/studio');
            assert.deepEqual(history, []);
        }
    );

    for (const effect of ['clear-and-reconnect', 'acknowledge'])
        test(`${stack} applique « ${effect} » même si une relecture a déjà levé l’étape`, async (t) => {
            const { store, calls, values, producer } = await stageFixture(
                t,
                stack,
                effect
            );
            const answer = (revoir) => ({
                ...projection(['studio', 'planning']),
                personne: { revoir },
            });
            store.establish(
                producer,
                { jeton: 'jeton', ...answer(true) },
                store.epoch()
            );
            assert.equal(store.stage()?.id, 'mot-de-passe');
            const epoch = store.epoch();
            calls[0].resolve(Response.json(answer(false)));
            await tick();
            assert.equal(store.stage(), null);
            const next = store.complete('mot-de-passe', producer, {}, epoch);
            const cleared = effect === 'clear-and-reconnect';
            assert.equal(next, cleared ? '/connexion' : '/studio');
            assert.equal(store.connected(), !cleared);
            if (cleared) return assert.equal(values.size, 0);
            store.refreshAccess();
            calls
                .filter(({ url }) => url.endsWith('/sessions'))
                .at(-1)
                .resolve(Response.json(answer(true)));
            await tick();
            assert.equal(
                store.stage()?.id,
                'mot-de-passe',
                'une étape redemandée plus tard redevient obligatoire'
            );
        });

    test(
        stack + ' rejoint une page permise que le menu ne cite pas',
        async (t) => {
            const { store, calls, producer } = await homeFixture(t, stack);
            const withoutMenu = projection(['agenda', 'planning'], []);
            assert.equal(
                store.establish(
                    producer,
                    { jeton: 'premier', ...withoutMenu },
                    store.epoch()
                ),
                '/agenda',
                'l’ordre est celui des chemins du service'
            );
            store.clear();
            await tick();
            store.establish(
                producer,
                { jeton: 'second', ...projection(['studio']) },
                store.epoch()
            );
            calls
                .filter(({ url }) => url.endsWith('/sessions'))
                .at(-1)
                .resolve(Response.json(withoutMenu));
            await tick();
            assert.equal(store.destination('studio'), '/agenda');
            assert.equal(store.destination('agenda'), null);
        }
    );

    test(
        stack + ' prévient avant de quitter l’accueil gardé en dernier écran',
        async (t) => {
            const { store, calls, history, producer } = await homeFixture(
                t,
                stack
            );
            assert.equal(
                store.establish(
                    producer,
                    { jeton: 'jeton', ...projection([]) },
                    store.epoch()
                ),
                '/studio'
            );
            const removed = [];
            store.beforeSessionChange(({ removedPageIds }) =>
                removed.push({
                    pages: [...removedPageIds],
                    destination: store.destination('studio'),
                })
            );
            calls[0].resolve(Response.json(projection(['planning'])));
            await tick();
            assert.deepEqual(removed, [
                { pages: ['studio'], destination: null },
            ]);
            assert.equal(store.destination('studio'), '/planning');
            if (stack === 'angular') assert.deepEqual(history, ['/planning']);
        }
    );

    test(
        stack +
            ' conserve l’accueil déclaré accessible à toute personne connectée',
        async (t) => {
            const { store, calls, history, producer } = await homeFixture(
                t,
                stack,
                { openHome: true }
            );
            assert.equal(
                store.establish(
                    producer,
                    { jeton: 'jeton', ...projection(['planning']) },
                    store.epoch()
                ),
                '/studio'
            );
            const removed = [];
            store.beforeSessionChange(({ removedPageIds }) =>
                removed.push(...removedPageIds)
            );
            calls[0].resolve(Response.json(projection([])));
            await tick();
            assert.deepEqual(removed, ['planning']);
            assert.equal(store.destination('studio'), null);
            assert.deepEqual(history, []);
        }
    );

    test(
        stack +
            ' applique le filtrage du menu de la connexion par code à la relecture',
        async (t) => {
            const fixture = challengeFixture({
                shape: 'account',
                mode: 'members',
            });
            const { design, protocol, contract, accepted } = fixture;
            await bindSessionProtocols(design, async () =>
                Buffer.from(JSON.stringify(protocol))
            );
            const challenge = compileChallenge(
                composedSession(design.experiences[0].session),
                design,
                new Map([
                    [
                        contract.contract.id,
                        { ...design.backend_contracts[0], contract },
                    ],
                ]),
                canonicalOperationPath
            );
            // La liaison est validée séparément. Ici on exécute le magasin livré
            // quand le protocole de connexion par code et la relecture sont activés.
            const refresh = {
                contract_id: challenge.contract_id,
                service_id: challenge.service_id,
                path: '/sessions',
                pollSeconds: 5,
            };
            const { store, calls, values } = await generatedStore(
                t,
                stack,
                design,
                refresh,
                challenge,
                'dashboard'
            );
            t.mock.method(globalThis, 'fetch', async () =>
                Response.json(accepted)
            );
            const login = store.signIn();
            t.after(() => login.cancel());
            assert.equal(
                await login.login(fixture.account('visitor'), 'fixture'),
                '/dashboard'
            );
            assert.ok(!values.get('tab').includes(UNKNOWN));

            const result = structuredClone(accepted);
            delete result.contenu.entree.badge;
            const [item] = result.contenu.entree.membre.navigation;
            item.links.push({
                title: 'Libellé relu',
                url: '/dashboard',
                inconnu: UNKNOWN,
            });
            calls[0].resolve(Response.json(result));
            await tick();
            const persisted = values.get('tab');
            assert.ok(persisted.includes('Libellé relu'));
            assert.ok(!persisted.includes(UNKNOWN));
        }
    );
}
