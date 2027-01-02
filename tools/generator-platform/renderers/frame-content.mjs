// Interface libre : ce que le moteur, le modèle et la coque ont à savoir d'une
// application pour son cadre et sa page de connexion, dans les deux piles.
// Donnée neutre : aucune des deux piles n'y apparaît.
import { boundApplicationTexts } from '../core/application-texts.mjs';
import { composedSession } from '../core/session-protocol.mjs';
import { signInContent } from '../core/sign-in-content.mjs';
import { sourceText } from './shared.mjs';

// Une étape à la fois, les règles de chaque champ tirées du contrat : la
// validation native du navigateur passe avant celle du contrat.
function signInFields({ challenge, graph, login }) {
    const { length, numeric } = challenge.verification;
    const identity = graph
        .find(({ id }) => id === login.input)
        .fields.find(({ name }) => name === challenge.username_field);
    return {
        username: {
            type: identity.format === 'email' ? 'email' : 'text',
            autocomplete: 'username',
        },
        password: { type: 'password', autocomplete: 'current-password' },
        code: {
            type: 'text',
            autocomplete: 'one-time-code',
            ...(numeric ? { inputmode: 'numeric' } : {}),
            // Un code collé peut porter des espaces : `maxlength` le couperait.
            pattern: `\\s*(?:${numeric ? '[0-9]' : '\\S'}\\s*){${length}}`,
        },
    };
}

export function frameContent({ design, experience, challenge, refresh }) {
    const catalog = boundApplicationTexts(design)?.catalog;
    const session = composedSession(experience.session);
    const signIn = challenge && signInContent(design, experience.session);
    return {
        title: design.design.title,
        languages: catalog
            ? [catalog.source_locale, ...catalog.target_locales]
            : ['fr'],
        session: Boolean(session),
        refresh: Boolean(refresh),
        logout: session?.logout_label,
        revoke: Boolean(session?.logout_operation_ref),
        // Page de connexion par code : la seule que le moteur conduit.
        signIn: signIn && {
            pageId: session.reconnect_page_id,
            fields: signInFields(challenge),
            resend: Boolean(challenge.challenge.resend),
            lifetime: Boolean(challenge.challenge.lifetime_seconds_pointer),
            links: signIn.links,
            messages: signIn.messages,
        },
    };
}

// Lien vers un élément de la page affichée, écrit dans les deux moteurs. Le
// document porte `<base>` : un fragment seul désigne l'accueil et recharge
// l'application. L'adresse complète, elle, reste un déplacement natif : ni
// rechargement, ni routeur, et le navigateur donne le focus à sa cible.
export const ANCHOR = `// Adresse d'un élément de la page affichée. Un fragment seul partirait de
    // \`<base>\`, donc de l'accueil, et rechargerait l'application.`;
export const anchorOf = (address) => `new URL('#' + id, ${address}).href`;

// Entrée du menu à marquer, commune aux deux moteurs : la page affichée ou, à
// défaut, la page qui la contient (une fiche sous sa liste). La plus précise
// l'emporte.
export const CURRENT_TYPE = `// \`page\` : page affichée ; \`true\` : page qui la contient. À poser tel quel
    // dans \`aria-current\`.
    readonly current: 'page' | 'true' | undefined;`;
export const CURRENT_ENTRY = `function currentPath(items: readonly SessionMenuItem[], page: string): string | null {
    const paths = items.flatMap((item) => [item.path, currentPath(item.children, page)]);
    return paths.reduce<string | null>(
        (best, path) =>
            path !== null && (page === path || page.startsWith(path + '/')) && path.length > (best ?? '').length
                ? path
                : best,
        null
    );
}`;

// Nom de chaque langue, écrit dans cette langue.
export const frameLanguagesSource = ({ languages }) =>
    `${sourceText(languages)}.map((code) => {
    const label = new Intl.DisplayNames(code, { type: 'language' }).of(code) ?? code;
    return { code, label: label.charAt(0).toLocaleUpperCase(code) + label.slice(1) };
})`;

export const draftWarning = `// Le cadre observe la saisie. Seul un départ par un lien de langue demande confirmation.
function warnOnLanguageChange(view: Window, locale: string): () => void {
    let changingLanguage = false;
    const warn = (event: BeforeUnloadEvent): void => {
        if (!changingLanguage) return;
        changingLanguage = false;
        event.preventDefault();
        event.returnValue = true;
    };
    const follow = (event: MouseEvent): void => {
        if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const link = event.target instanceof Element ? event.target.closest('a[hreflang][href]') : null;
        if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download')) return;
        const language = LANGUAGES.find(({ code }) => code.toLowerCase() === link.hreflang.toLowerCase())?.code;
        const target = link.target || view.document.querySelector('base')?.target;
        if (!language || language.toLowerCase() === locale.toLowerCase() || (target && target !== '_self')) return;
        const url = new URL(link.href);
        if (url.origin !== view.location.origin || !url.pathname.startsWith('/' + language + '/')) return;
        changingLanguage = true;
    };
    const edited = (): void => {
        // Chromium doit connaître l'écouteur avant la navigation. Il reste muet hors bascule.
        view.addEventListener('beforeunload', warn);
        view.addEventListener('click', follow);
    };
    view.addEventListener('input', edited, { capture: true, once: true });
    view.addEventListener('change', edited, { capture: true, once: true });
    return () => {
        view.removeEventListener('input', edited, true);
        view.removeEventListener('change', edited, true);
        view.removeEventListener('click', follow);
        view.removeEventListener('beforeunload', warn);
    };
}
`;
