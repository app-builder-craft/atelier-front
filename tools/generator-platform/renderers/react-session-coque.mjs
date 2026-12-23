import { boundApplicationTexts } from '../core/application-texts.mjs';
import { sessionMessages } from '../core/socle-messages.mjs';
import { MENU_GROUP_STYLES } from './session-menu-renderer.mjs';
// Lot 2, étape D, commit 12 : fichiers de la COQUE React d'une appli à
// session (routes gardées, en-tête et navigation, point d'entrée qui crée le
// socle avec la clé de l'onglet, styles). La coque porte seule la forme du
// préfixe (clé de session) ; elle n'importe le socle que par ses deux
// entrées, l'API publique et l'entrée réservée à la coque.
import {
    canonicalPagePath,
    compareRoutes,
} from '../core/application-page-routes.mjs';

// Routes de la coque React à session : chaque page sous la garde de la
// session, classées par rang (littéral avant paramètre), pages paresseuses de
// l'interface ; toute autre adresse : la reconnexion.
const componentName = (pageId) => `Page${pageId.replace(/[^a-zA-Z0-9]/g, '')}`;
export function sessionRoutes(config, layout, localized) {
    const routes = [...config.routes].sort((left, right) =>
        compareRoutes(left.path, right.path)
    );
    const pageIds = localized
        ? routes
              .map(
                  (route) =>
                      `const ID_${componentName(route.page_id)} = ${JSON.stringify(route.page_id)};`
              )
              .join('\n')
        : '';
    const reconnect = config.routes.find(
        (route) => route.page_id === config.reconnect_page_id
    ).path;
    return `import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { SessionGuard } from '${layout.coque}';
${localized ? `import { m } from '${layout.coque}';\nimport { RouteTitle } from './route-title';\n` : ''}
${pageIds}
${routes
    .map((route) =>
        config.challenge && route.page_id === config.reconnect_page_id
            ? `const ${componentName(route.page_id)} = lazy(() => import('./sign-in-${route.page_id}'));`
            : `const ${componentName(route.page_id)} = lazy(() =>\n    import('${layout.pages}').then((module) => module.pages.${route.page_id}()).then((Page) => ({ default: Page }))\n);`
    )
    .join('\n')}

export function AppRoutes() {
    return (
        <Routes>
${routes
    .map(
        (route) =>
            `            <Route path=${JSON.stringify(canonicalPagePath(route.path))} element={<SessionGuard pageId=${localized ? '{ID_' + componentName(route.page_id) + '}' : JSON.stringify(route.page_id)}><Suspense fallback={null}>${localized ? `<RouteTitle value={m[${JSON.stringify(route.page_id + '.route-title')}]()} />` : ''}<${componentName(route.page_id)} /></Suspense></SessionGuard>} />`
    )
    .join('\n')}
            <Route path="*" element={<Navigate replace to=${JSON.stringify(reconnect)} />} />
        </Routes>
    );
}
`;
}

// En-tête, navigation, déconnexion et contenu de la coque à session : même
// structure et mêmes libellés que la coque Angular. Toute navigation referme
// le menu et donne le focus au contenu ; Échap referme le menu et rend le
// focus à son bouton.
const sessionText = (id, localized) =>
    localized ? `m['${id}']()` : JSON.stringify(sessionMessages[id].source);
export function sessionApp(design, layout) {
    const localized = Boolean(boundApplicationTexts(design));
    return `import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { SessionMenu, useApplicationSession, useSessionSnapshot${localized ? ', m' : ''} } from '${layout.coque}';
${localized ? '' : `import { SESSION_CONFIGURATION } from '${layout.coque}';\n`}import { AppRoutes } from './app.routes';

const TITLE = ${localized ? "m['app.title']()" : JSON.stringify(design.design.title)};
const NOTICES = { '': '', expired: ${sessionText('socle.session.expired', localized)}, unconfirmed: ${sessionText('socle.session.unconfirmed', localized)} };

export function App() {
    const session = useApplicationSession();
    const snapshot = useSessionSnapshot();
    const connected = snapshot.session !== null;
    const location = useLocation();
    // Menu ouvert pour UNE adresse : toute navigation le referme.
    const [openAt, setOpenAt] = useState<string | null>(null);
    const menuOpen = connected && openAt === location.pathname;
    const toggle = useRef<HTMLButtonElement>(null);
    const main = useRef<HTMLElement>(null);
    useEffect(() => {
        main.current?.focus();
    }, [location.pathname]);
    useEffect(() => {
        if (!menuOpen) return;
        const close = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setOpenAt(null);
            toggle.current?.focus();
        };
        document.addEventListener('keydown', close);
        return () => document.removeEventListener('keydown', close);
    }, [menuOpen]);
    return (
        <>
            <a className="skip" href="#app-main">${localized ? "{m['socle.navigation.skip']()}" : 'Aller au contenu'}</a>
            <header>
                <span>{TITLE}</span>
                {connected ? (
                    <>
                        <button ref={toggle} id="navigation-toggle" type="button" aria-controls="application-navigation" aria-expanded={menuOpen} onClick={() => setOpenAt(menuOpen ? null : location.pathname)}>${localized ? "{m['socle.navigation.open']()}" : 'Navigation'}</button>
                        <button type="button" onClick={() => session.clear()}>{${localized ? "m['app.logout']()" : 'SESSION_CONFIGURATION.logout_label'}}</button>
                    </>
                ) : null}
            </header>
            <div className={connected ? 'layout authenticated' : 'layout'}>
                {connected ? (
                    <nav id="application-navigation" tabIndex={-1} aria-label=${localized ? "{m['socle.navigation.label']()}" : '"Navigation principale"'} className={menuOpen ? 'is-open' : undefined}>
                        <SessionMenu items={session.menu()} />
                    </nav>
                ) : null}
                <main id="app-main" ref={main} tabIndex={-1}>
                    <p className="session-notice" role="status">{NOTICES[snapshot.notice]}</p>
                    <AppRoutes />
                </main>
            </div>
        </>
    );
}
`;
}

export function sessionMain(key, layout) {
    return `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { createSocle, SocleProvider } from '${layout.coque}';

import { App } from './app/app';
import './styles.scss';

// Session gardée dans l'onglet (cadrage § 22) : la clé, forme du préfixe du
// produit, est rendue par la COQUE seule ; le socle naît ici, au module,
// avant le premier rendu du routeur, et reprend la session de l'onglet.
const socle = createSocle({ storageKey: ${key} });

const container = document.getElementById('root');
if (!container) throw new Error("L'élément racine #root est absent.");

createRoot(container).render(
    <StrictMode>
        <BrowserRouter>
            <SocleProvider socle={socle}>
                <App />
            </SocleProvider>
        </BrowserRouter>
    </StrictMode>
);
`;
}

// Styles de la coque à session (même mise en page que la coque Angular),
// ajoutés à sa feuille globale.
export const REACT_SESSION_STYLES = `
.skip {
    position: absolute;
    inset-inline-start: 0.5rem;
    inset-block-start: -5rem;
    z-index: 2;
    background: var(--socle-color-surface);
    padding: 0.75rem;
}

.skip:focus {
    inset-block-start: 0.5rem;
}

header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.75rem;
    padding: 1rem;
    border-block-end: 1px solid var(--socle-color-outline-variant);
}

header span {
    flex: 1;
    overflow-wrap: anywhere;
}

header button {
    min-block-size: 44px;
    padding: 0.5rem 0.75rem;
}

.layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
}

nav {
    display: none;
    padding: 0.5rem;
    border-block-end: 1px solid var(--socle-color-outline-variant);
    overflow-wrap: anywhere;
}

nav.is-open {
    display: block;
}

.session-menu {
    list-style: none;
    padding-inline-start: 0.75rem;
    margin: 0;
}

.session-menu a,
.session-menu button {
    display: block;
    padding: 0.75rem;
    overflow-wrap: anywhere;
}

${MENU_GROUP_STYLES('.session-menu button')}

.session-menu a[aria-current='page'] {
    font-weight: var(--socle-font-weight-bold);
}

main {
    min-inline-size: 0;
    padding: clamp(0.75rem, 2vw, 2rem);
}

.session-notice {
    margin: 0;
}

.session-notice:not(:empty) {
    margin-block-end: 1rem;
}

@media (min-width: 48rem) {
    .layout.authenticated {
        grid-template-columns: minmax(12rem, 18rem) minmax(0, 1fr);
    }

    nav {
        display: block;
        border-inline-end: 1px solid var(--socle-color-outline-variant);
        border-block-end: 0;
    }

    #navigation-toggle {
        display: none;
    }
}
`;
