import { anySignedIn, ownPublicPages } from '../core/page-access.mjs';

// Pages que l'application possède seule (aide, mentions légales, compte) : le
// service n'en envoie pas le chemin. Ces fragments ne sont rendus que pour une
// application qui en déclare, les autres gardent leurs octets.
export function ownPages(config) {
    const visible = ownPublicPages(config).length > 0;
    const signedIn = config.routes.some(anySignedIn);
    return {
        public: visible,
        accessType: signedIn ? '; readonly any_signed_in_user?: true' : '',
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
