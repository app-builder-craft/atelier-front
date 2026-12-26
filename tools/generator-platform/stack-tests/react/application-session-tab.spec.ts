// Lot 2, étape D, commit 12 : session React gardée dans l'onglet (cadrage
// § 22 ; conception v3 V3.7, v4 V4.7), au banc de pile React. Le magasin
// RENDU sous jsdom : vrai stockage de session de l'onglet, ouvreur, stockage
// bloqué ; un document neuf joue le rechargement. La garde de route rendue
// sous le routeur en mémoire de React Router ; le transport du socle avec un
// `fetch` du banc. Les deux domaines, chacun dans le socle de son appli.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    ApplicationSession,
    createSocle,
    SESSION_CONFIGURATION,
    SessionGuard,
    SocleProvider,
    type Socle,
    type SocleFetch,
} from '../session';
import {
    declareOperation,
    type OperationAccess,
} from '../session/operation-access';
import { fixture } from './fixture';

(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Clé de la forme que la coque fournit (`<p>-session-v1:<appli>`).
const KEY = `qz-session-v1:${fixture.app}`;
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
const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';

// Un document de l'onglet : le magasin renaît (rechargement, F5).
const documentSession = (storageKey: string | null = KEY): ApplicationSession =>
    new ApplicationSession({ storageKey, endpoints: [fixture.endpoint] });
const open = (session: ApplicationSession): string =>
    session.establish(
        SESSION_CONFIGURATION.producer,
        fixture.sessionResult,
        session.epoch()
    );

// Valeur posée à un pointeur JSON (objets créés en chemin).
function place(
    target: Record<string, unknown>,
    pointer: string,
    value: unknown
): Record<string, unknown> {
    const keys = pointer
        .slice(1)
        .split('/')
        .map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
    let current = target;
    for (const key of keys.slice(0, -1)) {
        const next = current[key];
        if (!next || typeof next !== 'object') current[key] = {};
        current = current[key] as Record<string, unknown>;
    }
    current[keys[keys.length - 1]] = value;
    return target;
}

// Adresse d'une opération protégée : base du service, gabarit instancié.
function protectedUrl(operation: OperationAccess): string {
    return (
        fixture.endpoint.base_url +
        operation.path.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, UUID)
    );
}

let root: Root | null = null;

// Garde de chaque route déclarée, rendue à l'adresse `start` sous le socle ;
// rend le chemin atteint.
function mount(socle: Socle, start: string) {
    const router = createMemoryRouter(
        [
            ...SESSION_CONFIGURATION.routes.map((route) => ({
                path: route.path,
                element: createElement(SessionGuard, {
                    pageId: route.page_id,
                    children: createElement('p', null, route.page_id),
                }),
            })),
            {
                path: '*',
                element: createElement(SessionGuard, {
                    pageId: 'page-absente',
                    children: null,
                }),
            },
        ],
        { initialEntries: [start] }
    );
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() =>
        root?.render(
            createElement(SocleProvider, {
                socle,
                children: createElement(RouterProvider, { router }),
            })
        )
    );
    return router;
}

function visit(socle: Socle, start: string): string {
    return mount(socle, start).state.location.pathname;
}

describe(`session React gardée dans l'onglet (jsdom) : ${fixture.domain}`, () => {
    // Un navigateur rend `window.opener` NUL sans ouvreur ; jsdom ne le
    // définit pas (`undefined`, mesuré), que la garde stricte
    // `opener !== null` traite comme une copie (échec fermé). Le banc pose
    // donc la valeur d'un navigateur, comme le banc Angular.
    beforeEach(() => {
        sessionStorage.clear();
        localStorage.clear();
        Object.defineProperty(window, 'opener', {
            configurable: true,
            writable: true,
            value: null,
        });
    });
    afterEach(() => {
        act(() => root?.unmount());
        root = null;
        document.body.replaceChildren();
        Reflect.deleteProperty(window, 'opener');
        vi.restoreAllMocks();
    });

    it('fiche saisie directement et droits réévalués au rendu', async () => {
        const socle = createSocle({ storageKey: null });
        const { session } = socle;
        const result: Record<string, unknown> = structuredClone(
            fixture.sessionResult
        );
        const n = fixture.names;
        const subject = result[n.subject] as Record<string, unknown>;
        (subject[n.privacy] as Record<string, unknown>)[n.accepted] = 'done';
        subject[n.rotate] = false;
        subject[n.permissions] = ['override', 'fiche.lire'];
        const establish = () =>
            session.establish(
                SESSION_CONFIGURATION.producer,
                result,
                session.epoch()
            );
        const router = mount(socle, '/fiche/42?ignored=1#section');
        expect(router.state.location.pathname).toBe('/enter');
        await act(async () => {
            const target = establish();
            expect(target).toBe('/dashboard');
            await router.navigate(target, { replace: true });
        });
        expect(router.state.location.pathname).toBe('/dashboard');
        await act(async () => {
            await router.navigate('/fiche/42');
        });
        expect(router.state.location.pathname).toBe('/fiche/42');
        subject[n.permissions] = ['override'];
        act(() => {
            establish();
        });
        expect(router.state.location.pathname).toBe('/dashboard');
        await act(async () => {
            await router.navigate('/fiche/43');
        });
        expect(router.state.location.pathname).toBe('/dashboard');
    });

    it('F5 : la projection est reprise avant toute décision de route ; même destination, même menu', () => {
        const first = documentSession();
        expect(first.connected()).toBe(false);
        const destination = open(first);
        const raw = sessionStorage.getItem(KEY);
        expect(raw).not.toBeNull();
        expect(Object.keys(JSON.parse(raw ?? '{}')).sort()).toEqual(FIELDS);
        expect(Object.keys(sessionStorage)).toEqual([KEY]);
        const reloaded = documentSession();
        expect(reloaded.connected()).toBe(true);
        expect(reloaded.nextPath()).toBe(destination);
        expect(reloaded.menu()).toEqual(first.menu());
        // La garde du document neuf ouvre la page imposée, sans détour.
        const socle = createSocle({
            storageKey: KEY,
            endpoints: [fixture.endpoint],
        });
        expect(visit(socle, destination)).toBe(destination);
    });

    it('étape : franchie, elle le reste au F5 ; « clear-and-reconnect » efface la clé', () => {
        const session = documentSession();
        open(session);
        for (
            let step = 0;
            step <= SESSION_CONFIGURATION.stages.length;
            step++
        ) {
            const stage = session.stage();
            if (!stage) break;
            const condition = stage.completion.result_condition;
            const result = condition
                ? place({}, condition.pointer, condition.equals)
                : {};
            session.complete(
                stage.id,
                stage.completion.producer,
                result,
                session.epoch()
            );
            if (stage.completion.effect === 'clear-and-reconnect') {
                expect(sessionStorage.getItem(KEY)).toBeNull();
                expect(documentSession().connected()).toBe(false);
                return;
            }
            const reloaded = documentSession();
            expect(reloaded.connected()).toBe(true);
            expect(reloaded.stage()?.id).not.toBe(stage.id);
        }
        expect(session.stage()).toBeNull();
    });

    it('déconnexion, puis 401 : la clé est effacée, puis l’état ; un 403 garde la session', async () => {
        const responses: number[] = [];
        const fetcher: SocleFetch = (_input, _init) =>
            Promise.resolve(
                new Response('{}', { status: responses.shift() ?? 200 })
            );
        const socle = createSocle({
            storageKey: KEY,
            endpoints: [fixture.endpoint],
            fetch: fetcher,
        });
        open(socle.session);
        socle.session.clear();
        expect(sessionStorage.getItem(KEY)).toBeNull();
        expect(socle.session.connected()).toBe(false);
        open(socle.session);
        const operation = declareOperation(fixture.access);
        responses.push(403);
        expect(
            (
                await socle.transport.request(protectedUrl(operation), {
                    operation,
                    method: operation.method,
                })
            ).status
        ).toBe(403);
        expect(socle.session.connected()).toBe(true);
        expect(sessionStorage.getItem(KEY)).not.toBeNull();
        responses.push(401);
        expect(
            (
                await socle.transport.request(protectedUrl(operation), {
                    operation,
                    method: operation.method,
                })
            ).status
        ).toBe(401);
        expect(socle.session.connected()).toBe(false);
        expect(sessionStorage.getItem(KEY)).toBeNull();
        // L'expiration est dite une fois, puis oubliée à l'ouverture.
        expect(socle.session.getSnapshot().notice).toBe('expired');
        // F5 après l'expiration : toujours non connecté, sans avis gardé.
        expect(documentSession().connected()).toBe(false);
        expect(documentSession().getSnapshot().notice).toBe('');
        open(socle.session);
        expect(socle.session.getSnapshot().notice).toBe('');
    });

    it('copie par un ouvreur : effacée au démarrage, jamais reprise', () => {
        open(documentSession());
        expect(sessionStorage.getItem(KEY)).not.toBeNull();
        const opener = Object.getOwnPropertyDescriptor(window, 'opener');
        Object.defineProperty(window, 'opener', {
            configurable: true,
            get: () => ({ closed: true }),
        });
        try {
            expect(documentSession().connected()).toBe(false);
        } finally {
            if (opener) Object.defineProperty(window, 'opener', opener);
            else Reflect.deleteProperty(window, 'opener');
        }
        expect(sessionStorage.getItem(KEY)).toBeNull();
    });

    it('stockage bloqué : connexion possible, F5 déconnecte, aucune erreur de console', () => {
        const errors = vi.spyOn(console, 'error');
        const warnings = vi.spyOn(console, 'warn');
        vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
            throw new DOMException('Stockage bloqué.', 'SecurityError');
        });
        const session = documentSession();
        expect(() => open(session)).not.toThrow();
        expect(session.connected()).toBe(true);
        expect(documentSession().connected()).toBe(false);
        expect(errors).not.toHaveBeenCalled();
        expect(warnings).not.toHaveBeenCalled();
    });

    it('S12 et S13 : clé de la famille sous un autre préfixe, puis configuration différente, effacées', () => {
        const stale = `qx9y-session-v1:${fixture.app}`;
        sessionStorage.setItem(stale, 'ancien');
        sessionStorage.setItem('qx9y-session-v1:autre-appli', 'autre');
        documentSession();
        expect(sessionStorage.getItem(stale)).toBeNull();
        expect(sessionStorage.getItem('qx9y-session-v1:autre-appli')).toBe(
            'autre'
        );
        open(documentSession());
        const value = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<
            string,
            unknown
        >;
        sessionStorage.setItem(
            KEY,
            JSON.stringify({ ...value, config: '0'.repeat(64) })
        );
        expect(documentSession().connected()).toBe(false);
        expect(sessionStorage.getItem(KEY)).toBeNull();
    });

    it('S10 : aucun autre stockage ; le jeton n’est qu’à la clé de session de l’onglet', () => {
        const session = documentSession();
        open(session);
        const token = JSON.parse(sessionStorage.getItem(KEY) ?? '{}')
            .token as string;
        expect(token.length).toBeGreaterThan(0);
        expect(localStorage.length).toBe(0);
        expect(document.cookie).toBe('');
        for (const key of Object.keys(sessionStorage))
            if (key !== KEY)
                expect(sessionStorage.getItem(key)).not.toContain(token);
        session.clear();
        expect(sessionStorage.length).toBe(0);
    });

    it('frontière du Bearer : opération protégée seulement ; URL relative, autre méthode et segment forgé sans jeton', async () => {
        const calls: { readonly url: string; readonly init: RequestInit }[] =
            [];
        const fetcher: SocleFetch = (url, init) => {
            calls.push({ url, init });
            return Promise.resolve(new Response('{}', { status: 200 }));
        };
        const socle = createSocle({
            storageKey: KEY,
            endpoints: [fixture.endpoint],
            fetch: fetcher,
        });
        open(socle.session);
        const operation = declareOperation(fixture.access);
        const url = protectedUrl(operation);
        const other = operation.method === 'POST' ? 'PUT' : 'POST';
        const cases: readonly (readonly [string, string, boolean])[] = [
            [url, operation.method, true],
            [url.slice(new URL(url).origin.length), operation.method, false],
            [url, other, false],
            // Segment forgé (règle C3) : seulement pour un gabarit à paramètre.
            ...(url.includes(UUID)
                ? [
                      [
                          url.replace(UUID, '..%3B'),
                          operation.method,
                          false,
                      ] as const,
                  ]
                : []),
        ];
        for (const [target, method, bearer] of cases) {
            await socle.transport.request(target, { operation, method });
            const headers = (calls[calls.length - 1].init.headers ??
                {}) as Record<string, string>;
            expect(
                Object.hasOwn(headers, 'Authorization'),
                `${method} ${target}`
            ).toBe(bearer);
        }
    });
});
