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

// Une page publique reste ouverte quand la session se ferme : la garde ne la
// quitte pas. La fermeture mène à la connexion, qui dit pourquoi.
export function wireReactClosure(text, visible) {
    if (!visible) return text;
    const before = '    // Menu ouvert pour UNE adresse';
    if (text.split(before).length !== 2)
        throw new Error('APP_SESSION_REACT_CLOSURE');
    return text
        .replace(
            "import { useLocation } from 'react-router';",
            "import { useLocation, useNavigate } from 'react-router';"
        )
        .replace(
            before,
            `    // Une page publique reste permise sans session : la fermeture mène quand
    // même à la connexion, qui dit pourquoi.
    const navigate = useNavigate();
    const opened = useRef(connected);
    useEffect(() => {
        if (opened.current && !connected) void navigate(session.nextPath(), { replace: true });
        opened.current = connected;
    }, [connected, navigate, session]);
${before}`
        );
}
