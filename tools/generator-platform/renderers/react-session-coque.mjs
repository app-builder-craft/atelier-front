// Lot 2, étape D, commit 12 : fichiers de la COQUE React d'une appli à
// session (routes gardées, point d'entrée qui crée le socle avec la clé de
// l'onglet). La coque porte seule la forme du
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
    .map(
        (route) =>
            `const ${componentName(route.page_id)} = lazy(() =>\n    import('${layout.pages}').then((module) => module.pages.${route.page_id}()).then((Page) => ({ default: Page }))\n);`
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
