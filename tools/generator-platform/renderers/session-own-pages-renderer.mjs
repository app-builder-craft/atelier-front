import { anySignedIn, ownPublicPages } from '../core/page-access.mjs';

// Pages que l'application possède seule (aide, mentions légales, compte) : le
// service n'en envoie pas le chemin. Ces fragments ne sont rendus que pour une
// application qui en déclare, les autres gardent leurs octets.
export function ownPages(config) {
    const visible = ownPublicPages(config).length > 0;
    const signedIn = config.routes.some(anySignedIn);
    const children = config.routes.some(
        ({ access }) => access.path_from_page_id !== undefined
    );
    return {
        check: children ? childCheck : '',
        public: visible,
        accessType:
            (signedIn ? '; readonly any_signed_in_user?: true' : '') +
            (children ? '; readonly path_from_page_id?: string' : ''),
        // Seule la connexion renvoie une personne déjà connectée.
        signInOnly: visible
            ? ' && pageId === SESSION_CONFIGURATION.reconnect_page_id'
            : '',
        // Après la connexion et les étapes, comme la page d'accueil.
        opened: signedIn ? ' || route.access.any_signed_in_user' : '',
    };
}

// Le menu ne montre jamais la connexion. Il montre une page publique si le
// service l'envoie, comme toute autre page.
export const menuRoute = (visible) =>
    visible
        ? 'route.page_id !== config.reconnect_page_id'
        : "route.access.mode !== 'public'";

// Le chemin de la fiche ne vaut jamais autorisation. La source n'emprunte
// aucun raccourci de la garde (même l'accueil doit fournir son chemin).
const childCheck = `const sourceId = route.access.path_from_page_id;
        if (sourceId !== undefined) {
            const source = SESSION_CONFIGURATION.routes.find((entry) => entry.page_id === sourceId);
            return state && source && state.paths.includes(source.path) &&
                routePermitted(source, state.permissions) && routePermitted(route, state.permissions) ? null : this.nextPath();
        }
        `;
