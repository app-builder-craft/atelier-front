// Interface libre (ADR 0118) : le moteur du cadre React, sans aucun dessin de
// l'atelier. Un cadre minimal, écrit ici, lit `useFrame` ; le moteur garde le
// menu, le focus, l'expiration et la déconnexion.
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
    BrowserRouter,
    createMemoryRouter,
    Outlet,
    Route,
    RouterProvider,
    Routes,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FrameProvider, useFrame, type Frame } from '../cadre/frame';
import {
    createSocle,
    SESSION_CONFIGURATION,
    SessionGuard,
    SocleProvider,
    type Socle,
} from '../session';
import { fixture } from './fixture';

(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const HOME = '/dashboard';
const OTHER = '/catalogue';
let frame: Frame;
let root: Root;
let host: HTMLElement;
let socle: Socle;
let router: ReturnType<typeof createMemoryRouter>;

function Probe({ children }: { readonly children: ReactNode }) {
    frame = useFrame();
    return createElement(
        'div',
        null,
        frame.connected &&
            createElement('button', { ...frame.menuButton, id: 'menu' }),
        createElement(
            'nav',
            { id: frame.menuId, hidden: !frame.menuOpen },
            createElement('a', { href: OTHER }, 'Catalogue')
        ),
        createElement('main', frame.content, children)
    );
}
const framed = (page: ReactNode) =>
    createElement(SocleProvider, {
        socle,
        children: createElement(FrameProvider, {
            children: createElement(Probe, { children: page }),
        }),
    });
const Shell = () => framed(createElement(Outlet));

// Session complète : les étapes de la fixture sont passées.
function result(): Record<string, unknown> {
    const value = structuredClone(fixture.sessionResult) as Record<
        string,
        unknown
    >;
    const subject = value[fixture.names.subject] as Record<string, unknown>;
    (subject[fixture.names.privacy] as Record<string, unknown>)[
        fixture.names.accepted
    ] = 'server-date';
    subject[fixture.names.rotate] = false;
    return value;
}
const open = () =>
    act(async () => {
        socle.session.establish(
            SESSION_CONFIGURATION.producer,
            result(),
            socle.session.epoch()
        );
    });
const go = (to: string) => act(() => router.navigate(to));
const click = (id: string) =>
    act(async () => {
        document.getElementById(id)?.click();
    });

beforeEach(async () => {
    socle = createSocle({ storageKey: null, endpoints: [fixture.endpoint] });
    router = createMemoryRouter(
        [
            {
                path: '/',
                Component: Shell,
                children: [{ path: '*', element: createElement('input') }],
            },
        ],
        { initialEntries: [HOME] }
    );
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => {
        root.render(createElement(RouterProvider, { router }));
    });
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

describe('moteur du cadre', () => {
    it('le cadre réagit à l’espacement sans changer les couleurs', async () => {
        const key = 'socle-space-v1';
        const { scheme } = frame;
        expect(frame.spacing).toBe('comfortable');
        try {
            await act(async () => frame.setSpacing('compact'));
            expect(frame.spacing).toBe('compact');
            expect(document.documentElement.dataset['socleSpacing']).toBe(
                'compact'
            );
            expect(localStorage.getItem(key)).toBe('compact');
            expect(frame.scheme).toBe(scheme);
        } finally {
            await act(async () => frame.setSpacing('comfortable'));
            localStorage.removeItem(key);
        }
    });

    it('la cible du contenu prend le focus dès qu’elle existe, puis à chaque autre page', async () => {
        const main = host.querySelector('main');
        expect(document.activeElement).toBe(main);
        host.querySelector('input')?.focus();
        // Un paramètre changé sur place ne vole pas la saisie.
        await go(HOME + '?filtre=a');
        expect(document.activeElement).toBe(host.querySelector('input'));
        await go(OTHER);
        expect(document.activeElement).toBe(main);
    });

    it('menu : fermé par Échap avec le focus rendu, par toute navigation, jamais rouvert seul', async () => {
        await open();
        await go(HOME);
        expect(frame.menuOpen).toBe(false);
        await click('menu');
        expect(frame.menuOpen).toBe(true);
        const toggle = host.querySelector('#menu');
        const link = host.querySelector<HTMLAnchorElement>('nav a');
        if (!toggle || !link) throw new Error('Missing menu controls');
        link.focus();
        expect(document.activeElement).toBe(link);
        await act(async () => {
            link.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            );
        });
        expect(frame.menuOpen).toBe(false);
        expect(document.activeElement).toBe(toggle);
        expect(router.state.location.pathname).toBe(HOME);
        await click('menu');
        await go(OTHER);
        expect(frame.menuOpen).toBe(false);
        await act(() => router.navigate(-1));
        expect(router.state.location.pathname).toBe(HOME);
        expect(frame.menuOpen).toBe(false);
        // Vers la page affichée : refermé, et le contenu prend le focus.
        await click('menu');
        document.getElementById('menu')?.focus();
        await go(HOME);
        expect(frame.menuOpen).toBe(false);
        expect(document.activeElement).toBe(host.querySelector('main'));
    });

    it('groupes : la page courante ouvre le sien, le choix vaut jusqu’à la navigation', async () => {
        await open();
        await go(HOME);
        const group = () => frame.menu.find((item) => item.children.length);
        const id = group()?.id ?? '';
        expect(id).not.toBe('');
        expect(group()?.open).toBe(false);
        await act(async () => {
            frame.toggleGroup(id);
            frame.toggleGroup(id);
        });
        await act(async () => frame.toggleGroup(id));
        const chosen = group()?.open;
        expect(typeof chosen).toBe('boolean');
        const inside = group()?.children.find((item) => item.path)?.path;
        if (!inside) throw new Error('Missing group page');
        await go(inside);
        expect(group()?.open).toBe(true);
        const marks = () =>
            group()?.children.flatMap(({ current }) => current ?? []);
        expect(marks()).toEqual(['page']);
        // Une fiche garde l'entrée de sa liste.
        await go(inside + '/12');
        expect(marks()).toEqual(['true']);
        expect(group()?.open).toBe(true);
        await go(HOME);
        expect(group()?.open).toBe(false);
    });

    it('session fermée : la connexion, l’avis dit une fois, puis oublié', async () => {
        await open();
        await go(OTHER);
        await act(async () => {
            socle.session.clear(socle.session.epoch(), 'expired');
        });
        expect(router.state.location.pathname).toBe(socle.session.nextPath());
        expect(frame.connected).toBe(false);
        expect(frame.notice).not.toBe('');
        expect(frame.languages.length).toBeGreaterThan(0);
        await open();
        expect(frame.notice).toBe('');
        expect(frame.languages).toEqual([]);
        await act(() => frame.signOut());
        expect(socle.session.connected()).toBe(false);
        expect(frame.signingOut).toBe(false);
    });

    it('session fermée sur une page protégée : la garde y mène déjà, une seule navigation', async () => {
        await open();
        await act(async () => root.unmount());
        window.history.replaceState(null, '', HOME);
        const page = createElement(SessionGuard, {
            pageId: SESSION_CONFIGURATION.landing_page_id,
            children: createElement('p'),
        });
        root = createRoot(host);
        await act(async () => {
            root.render(
                createElement(
                    BrowserRouter,
                    null,
                    framed(
                        createElement(
                            Routes,
                            null,
                            createElement(Route, { path: HOME, element: page }),
                            createElement(Route, { path: '*', element: null })
                        )
                    )
                )
            );
        });
        expect(host.querySelector('p')).not.toBeNull();
        const replaced = vi.spyOn(window.history, 'replaceState');
        await act(async () => {
            socle.session.clear(socle.session.epoch(), 'expired');
        });
        expect(window.location.pathname).toBe(socle.session.nextPath());
        expect(replaced).toHaveBeenCalledTimes(1);
        replaced.mockRestore();
    });
});
