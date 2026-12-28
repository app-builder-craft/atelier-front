// Lot 2, étape D, commit 12 : specs RENDUES du socle React à session, lancées
// par sa cible `test` (Vitest sous jsdom, inférée par `@nx/vitest`). Une appli
// à session a ainsi au moins une spec au socle (règle L-5) : la garde sans
// session (React DOM et routeur en mémoire de React Router, sans
// bibliothèque de test), la navigation bornée aux routes déclarées (P-A4,
// DÉRIVÉE de la spec Angular) et la connectivité du document (G1).
import { renderExternalSessionNavigationSpec } from './angular-external-shell-renderer.mjs';

export function renderReactSessionGuardSpec() {
    return `import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { createSocle, SocleProvider } from './session.context';
import { SessionGuard } from './session.guard';
import { SESSION_CONFIGURATION } from './session.store';

// Environnement de test de React (\`act\`), sans déclaration globale.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.replaceChildren();
});

// Adresse d'une route : chaque paramètre reçoit une valeur fixe.
const address = (path: string): string => path.replace(/:[A-Za-z0-9_]+/g, '1');

// Rend l'adresse \`start\` sous la garde de chaque route déclarée, sans
// session ; rend le chemin atteint.
function visit(start: string): string {
    const socle = createSocle({ storageKey: null });
    const missingPage = 'page-absente';
    const router = createMemoryRouter(
        [
            ...SESSION_CONFIGURATION.routes.map((route) => ({ path: route.path, element: <SessionGuard pageId={route.page_id}><p>{route.page_id}</p></SessionGuard> })),
            { path: '*', element: <SessionGuard pageId={missingPage}><p /></SessionGuard> },
        ],
        { initialEntries: [start] }
    );
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root?.render(<SocleProvider socle={socle}><RouterProvider router={router} /></SocleProvider>));
    return router.state.location.pathname;
}

describe('SessionGuard sans session', () => {
    it('laisse ouvertes les pages publiques déclarées', () => {
        for (const route of SESSION_CONFIGURATION.routes.filter((entry) => entry.access.mode === 'public')) {
            expect(visit(address(route.path))).toBe(address(route.path));
        }
    });

    it('redirige chaque page non publique et toute adresse inconnue vers la reconnexion', () => {
        const reconnect = SESSION_CONFIGURATION.routes.find((entry) => entry.page_id === SESSION_CONFIGURATION.reconnect_page_id);
        const guarded = SESSION_CONFIGURATION.routes.filter((entry) => entry.access.mode !== 'public');
        expect(guarded.length).toBeGreaterThan(0);
        for (const start of [...guarded.map((entry) => address(entry.path)), '/page-absente']) {
            expect(visit(start)).toBe(reconnect?.path);
        }
    });
});
`;
}

// Remplacements EXACTS d'un texte rendu : chaque motif au nombre attendu,
// sinon refus (la spec sœur ne dérive pas en silence).
function replaceExactly(text, replacements) {
    let result = text;
    for (const [from, to, count = 1] of replacements) {
        if (result.split(from).length - 1 !== count)
            throw new Error('react session spec: unexpected source shape');
        result = result.split(from).join(to);
    }
    return result;
}

// P-A4 : la MÊME spec que la coque Angular, le magasin React construit sans
// injecteur ni stockage.
export function renderReactSessionNavigationSpec(
    routePattern,
    challengeApp,
    design,
    experience
) {
    return replaceExactly(
        renderExternalSessionNavigationSpec(
            routePattern,
            challengeApp,
            false,
            design,
            experience
        ),
        [
            [
                "import { TestBed } from '@angular/core/testing';\nimport { afterEach, describe, expect, it } from 'vitest';",
                "import { describe, expect, it } from 'vitest';",
            ],
            ['    afterEach(() => TestBed.resetTestingModule());\n\n', ''],
            [
                'TestBed.inject(ApplicationSession)',
                'new ApplicationSession({ storageKey: null })',
                challengeApp ? 1 : 2,
            ],
        ]
    );
}

// G1 : connectivité du document, valeur initiale et événements de la fenêtre.
export function renderReactConnectivitySpec() {
    return `import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApplicationConnectivity } from './connectivity';

describe('ApplicationConnectivity', () => {
    afterEach(() => vi.restoreAllMocks());

    it('part de navigator.onLine', () => {
        Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
        try {
            const connectivity = new ApplicationConnectivity(window);
            expect(connectivity.online()).toBe(false);
            connectivity.dispose();
        } finally {
            Reflect.deleteProperty(window.navigator, 'onLine');
        }
    });

    it('suit les événements offline puis online de la fenêtre et avertit ses abonnés', () => {
        const connectivity = new ApplicationConnectivity(window);
        const seen: boolean[] = [];
        const stop = connectivity.subscribe(() => seen.push(connectivity.online()));
        window.dispatchEvent(new Event('offline'));
        expect(connectivity.online()).toBe(false);
        window.dispatchEvent(new Event('online'));
        expect(connectivity.online()).toBe(true);
        expect(seen).toEqual([false, true]);
        stop();
        connectivity.dispose();
    });

    it('retire ses écouteurs à la fin du document', () => {
        const removed = vi.spyOn(window, 'removeEventListener');
        new ApplicationConnectivity(window).dispose();
        expect(removed.mock.calls.map(([name]) => name).sort()).toEqual(['offline', 'online']);
    });

    it('hors navigateur, la valeur reste vraie', () => {
        expect(new ApplicationConnectivity(null).online()).toBe(true);
    });
});
`;
}
