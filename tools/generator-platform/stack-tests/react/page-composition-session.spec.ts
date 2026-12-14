// Lot 2, étape D, commit 12 : compositions React PUBLIÉES par l'atelier
// (pages de connexion, d'étapes et catalogue), au banc de pile React, sous le
// vrai socle (magasin de session, transport, connectivité), le routeur en
// mémoire de React Router et un `fetch` du banc. Mêmes cas que le banc
// Angular : connexion établie après décodage puis navigation vers la seule
// destination de la session ; étapes ordonnées, acquittées, puis
// reconnexion ; réponse de challenge ou enveloppe malformée jamais une
// session ; 400 et 422 ; déconnexion pendant la requête ; lecture du
// catalogue au montage, avec le Bearer, annulée au démontage.
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
    createSocle,
    SESSION_CONFIGURATION,
    SocleProvider,
    type Socle,
    type SocleFetch,
} from '../session';
import {
    fixture,
    useAgreeComposition,
    useCatalogueComposition,
    useEnterComposition,
    useRotateComposition,
} from './fixture';

(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = `qz-session-v1:${fixture.app}`;
// Le domaine dont la réponse de connexion est une enveloppe (`payload`).
const ENVELOPED = (fixture.domain as string) === 'observatory';

interface Call {
    readonly url: string;
    readonly init: RequestInit;
    cancelled: boolean;
    reply(status: number, body: unknown): void;
}

// Serveur du banc : chaque requête attend sa réponse ; son annulation
// (`AbortSignal`) est notée.
class Backend {
    readonly calls: Call[] = [];
    readonly fetch: SocleFetch = (url, init) =>
        new Promise<Response>((resolve, reject) => {
            const call: Call = {
                url,
                init,
                cancelled: false,
                reply: (status, body) =>
                    resolve(
                        new Response(JSON.stringify(body), {
                            status,
                            headers: { 'Content-Type': 'application/json' },
                        })
                    ),
            };
            init.signal?.addEventListener('abort', () => {
                call.cancelled = true;
                reject(new DOMException('Requête annulée.', 'AbortError'));
            });
            this.calls.push(call);
        });
    last(): Call {
        const call = this.calls[this.calls.length - 1];
        if (!call) throw new Error('aucune requête');
        return call;
    }
}

const header = (call: Call, name: string): string | undefined =>
    (call.init.headers as Record<string, string> | undefined)?.[name];
const pathOf = (role: keyof typeof fixture.pages): string => {
    const route = SESSION_CONFIGURATION.routes.find(
        (entry) => entry.page_id === fixture.pages[role]
    );
    if (!route) throw new Error(`route absente : ${role}`);
    return route.path;
};

// Laisse passer les promesses et les rendus en attente.
async function settle(): Promise<void> {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

let root: Root | null = null;

interface Mounted {
    readonly socle: Socle;
    readonly backend: Backend;
    readonly router: ReturnType<typeof createMemoryRouter>;
    readonly pages: {
        enter?: ReturnType<typeof useEnterComposition>;
        agree?: ReturnType<typeof useAgreeComposition>;
        rotate?: ReturnType<typeof useRotateComposition>;
    };
}

// Les compositions des pages de connexion et d'étapes, lues par un composant
// sous le socle et le routeur ; toute adresse rend le même composant.
function mount(start = pathOf('enter')): Mounted {
    const backend = new Backend();
    const socle = createSocle({
        storageKey: KEY,
        endpoints: [fixture.endpoint],
        fetch: backend.fetch,
    });
    const pages: Mounted['pages'] = {};
    function Probe() {
        const enter = useEnterComposition();
        const agree = useAgreeComposition();
        const rotate = useRotateComposition();
        useEffect(() => {
            pages.enter = enter;
            pages.agree = agree;
            pages.rotate = rotate;
        });
        return null;
    }
    const router = createMemoryRouter(
        [{ path: '*', element: createElement(Probe) }],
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
    return { socle, backend, router, pages };
}

function page<T>(value: T | undefined): T {
    if (value === undefined) throw new Error('composition absente');
    return value;
}

// Envoi d'une commande ; l'issue est relevée sans levée synchrone.
function submit(call: () => Promise<unknown>): {
    settled: boolean;
    failure?: unknown;
} {
    const outcome: { settled: boolean; failure?: unknown } = { settled: false };
    act(() => {
        void call().then(
            () => {
                outcome.settled = true;
            },
            (failure: unknown) => {
                outcome.failure = failure;
                outcome.settled = true;
            }
        );
    });
    return outcome;
}

const ROTATE_INPUT = {
    current_secret: 'old',
    next_secret: 'new',
    confirmation: 'new',
};

describe(`compositions React publiées et session : ${fixture.domain}`, () => {
    beforeEach(() => sessionStorage.clear());
    afterEach(() => {
        act(() => root?.unmount());
        root = null;
        document.body.replaceChildren();
    });

    it('établit après décodage, navigue vers la destination, ordonne les étapes puis reconnecte', async () => {
        const { socle, backend, router, pages } = mount();
        const login = submit(() =>
            page(pages.enter).enter.submit(fixture.enterInput)
        );
        await settle();
        expect(backend.calls.length).toBe(1);
        expect(backend.last().url).toBe(
            fixture.endpoint.base_url + fixture.operations.enter
        );
        expect(header(backend.last(), 'Authorization')).toBeUndefined();
        expect(socle.session.connected()).toBe(false);
        backend.last().reply(200, fixture.wireResponse);
        await settle();
        expect(login.settled && login.failure === undefined).toBe(true);
        expect(socle.session.connected()).toBe(true);
        expect(page(pages.enter).enter.result).toBeUndefined();
        expect(socle.session.stage()?.id).toBe(
            SESSION_CONFIGURATION.stages[0].id
        );
        expect(router.state.location.pathname).toBe(socle.session.nextPath());
        expect(router.state.historyAction).toBe('REPLACE');
        const before = JSON.stringify(fixture.sessionResult);
        for (const stage of SESSION_CONFIGURATION.stages) {
            if (!socle.session.connected()) {
                const result = structuredClone(
                    fixture.sessionResult
                ) as unknown as Record<string, Record<string, unknown>>;
                result[fixture.names.subject][fixture.names.rotate] = false;
                const reconnect = submit(() =>
                    page(pages.enter).enter.submit(fixture.enterInput)
                );
                await settle();
                backend.last().reply(
                    200,
                    ENVELOPED
                        ? {
                              ...(fixture.wireResponse as object),
                              payload: result,
                          }
                        : result
                );
                await settle();
                expect(reconnect.failure).toBeUndefined();
            }
            expect(socle.session.stage()?.id).toBe(stage.id);
            const pending =
                stage.id === 'review'
                    ? submit(() => page(pages.agree).agree.submit({}))
                    : submit(() =>
                          page(pages.rotate).rotate.submit(ROTATE_INPUT)
                      );
            await settle();
            expect(backend.last().url).toBe(
                fixture.endpoint.base_url +
                    (stage.id === 'review'
                        ? fixture.operations.agree
                        : fixture.operations.rotate)
            );
            expect(header(backend.last(), 'Authorization')).toMatch(
                /^Bearer \S+$/
            );
            backend.last().reply(200, fixture.commandResult);
            await settle();
            expect(pending.failure).toBeUndefined();
            expect(router.state.location.pathname).toBe(
                socle.session.nextPath()
            );
            if (stage.completion.effect === 'clear-and-reconnect') {
                expect(socle.session.connected()).toBe(false);
                expect(socle.session.menu()).toEqual([]);
                expect(sessionStorage.getItem(KEY)).toBeNull();
                expect(router.state.location.pathname).toBe(pathOf('enter'));
            }
        }
        expect(JSON.stringify(fixture.sessionResult)).toBe(before);
    });

    it('200 de challenge ou enveloppe malformée ne devient jamais une session', async () => {
        const { socle, backend, router, pages } = mount();
        for (const payload of [
            { challenge: true },
            { SENTINEL_PRIVATE_RESPONSE: true },
        ]) {
            const outcome = submit(() =>
                page(pages.enter).enter.submit(fixture.enterInput)
            );
            await settle();
            backend
                .last()
                .reply(
                    200,
                    ENVELOPED
                        ? { error: false, message: 'OK', payload }
                        : payload
                );
            await settle();
            expect(outcome.failure).toBeInstanceOf(Error);
            expect(socle.session.connected()).toBe(false);
            expect(page(pages.enter).enter.state).toBe('error');
            expect(JSON.stringify(page(pages.enter).enter.error)).not.toContain(
                'SENTINEL_PRIVATE_RESPONSE'
            );
            expect(router.state.location.pathname).toBe(pathOf('enter'));
        }
    });

    it('400 ne termine pas l’étape et 422 reste lié au formulaire', async () => {
        const { socle, backend, pages } = mount();
        submit(() => page(pages.enter).enter.submit(fixture.enterInput));
        await settle();
        backend.last().reply(200, fixture.wireResponse);
        await settle();
        const review = SESSION_CONFIGURATION.stages.find(
            (stage) => stage.id === 'review'
        );
        if (!review) throw new Error('étape review absente');
        if (socle.session.stage()?.id === 'review')
            socle.session.complete(
                review.id,
                review.completion.producer,
                fixture.commandResult,
                socle.session.epoch()
            );
        for (const status of [400, 422]) {
            const outcome = submit(() =>
                page(pages.rotate).rotate.submit(ROTATE_INPUT)
            );
            await settle();
            backend.last().reply(
                status,
                status === 400
                    ? {
                          [fixture.names.message]: 'Wrong old credential',
                          [fixture.names.error]: true,
                          statusCode: 400,
                      }
                    : {
                          [fixture.names.message]: 'Invalid',
                          errors: { next_secret: ['Too weak'] },
                      }
            );
            await settle();
            expect(outcome.failure).toBeInstanceOf(Error);
            expect(socle.session.connected()).toBe(true);
            expect(socle.session.stage()?.id).toBe('renew');
            if (status === 422)
                expect(page(pages.rotate).rotate.fieldErrors).toEqual({
                    next_secret: ['Too weak'],
                });
        }
    });

    it('la déconnexion pendant la requête empêche la connexion tardive', async () => {
        const { socle, backend, pages } = mount();
        const outcome = submit(() =>
            page(pages.enter).enter.submit(fixture.enterInput)
        );
        await settle();
        act(() => {
            socle.session.clear();
        });
        backend.last().reply(200, fixture.wireResponse);
        await settle();
        expect(outcome.failure).toBeInstanceOf(Error);
        expect(socle.session.connected()).toBe(false);
        expect(sessionStorage.getItem(KEY)).toBeNull();
    });

    it('catalogue : lu au montage avec le Bearer, Données gelées ; démontage, requête annulée', async () => {
        const backend = new Backend();
        const socle = createSocle({
            storageKey: KEY,
            endpoints: [fixture.endpoint],
            fetch: backend.fetch,
        });
        socle.session.establish(
            SESSION_CONFIGURATION.producer,
            fixture.sessionResult,
            socle.session.epoch()
        );
        let catalogue: ReturnType<typeof useCatalogueComposition> | undefined;
        function Probe() {
            const value = useCatalogueComposition();
            useEffect(() => {
                catalogue = value;
            });
            return null;
        }
        const router = createMemoryRouter(
            [{ path: '*', element: createElement(Probe) }],
            { initialEntries: [pathOf('catalogue')] }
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
        await settle();
        expect(backend.calls.length).toBe(1);
        expect(
            backend
                .last()
                .url.startsWith(
                    fixture.endpoint.base_url + fixture.operations.catalogue
                )
        ).toBe(true);
        expect(header(backend.last(), 'Authorization')).toMatch(/^Bearer \S+$/);
        expect(backend.last().init.cache).toBe('no-store');
        backend.last().reply(200, fixture.catalogueSample);
        await settle();
        expect(page(catalogue).catalogue.state).toBe('success');
        expect(Object.isFrozen(page(catalogue).catalogue.items)).toBe(true);
        await act(async () => {
            await page(catalogue).catalogue.reload({});
        });
        await settle();
        const inFlight = backend.last();
        act(() => root?.unmount());
        root = null;
        expect(inFlight.cancelled).toBe(true);
    });
});
