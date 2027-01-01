// Moteur du cadre et de la connexion, pile React (interface libre) : tout ce
// qui se passe autour des pages, sans aucun rendu. Le dessin appartient à
// l'application (`frame-model-react.mjs` n'en pose que le premier). Chaque
// élément à désigner (contenu, bouton du menu, formulaire, champ) est rendu en
// attributs à étaler, la forme native de React.
import { FRAME_CONTENT_ID } from '../core/socle-names.mjs';
import {
    ANCHOR,
    anchorOf,
    CURRENT_ENTRY,
    CURRENT_TYPE,
    draftWarning,
    frameLanguagesSource,
} from './frame-content.mjs';
import { sourceText } from './shared.mjs';

const LANGUAGE_TYPE = `export interface FrameLanguage {
    readonly code: string;
    readonly label: string;
    readonly href: string;
    readonly current: boolean;
}
`;
const languages = (
    content
) => `const LANGUAGES = ${frameLanguagesSource(content)};
`;

// Sans session : le titre, l'apparence et les langues. Les pages portent leur
// propre contenu principal.
function plainFrame(content) {
    return `import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { LOCALE, m } from '../i18n/messages';
import { getSpacing, setSpacing, type Spacing, getPreference, setPreference, subscribePreference, type Preference } from '../theme/color-scheme';

// Moteur du cadre : ce qui se passe autour des pages, sans rien dessiner.
${LANGUAGE_TYPE}export interface Frame {
    readonly title: string;
    ${ANCHOR}
    readonly anchor: (id: string) => string;
    readonly scheme: Preference;
    readonly setScheme: (value: Preference) => void;
    readonly spacing: Spacing;
    readonly setSpacing: (value: Spacing) => void;
    readonly languages: readonly FrameLanguage[];
}

${languages(content)}const FrameContext = createContext<Frame | null>(null);

export function FrameProvider({ children }: { readonly children: ReactNode }) {
    const { pathname, search, hash } = useLocation();
    const spacing = useSyncExternalStore(subscribePreference, getSpacing, getSpacing);
    const scheme = useSyncExternalStore(subscribePreference, getPreference, getPreference);
    const frame: Frame = {
        title: m['app.title'](),
        anchor: (id) => ${anchorOf('document.location.href')},
        scheme,
        setScheme: setPreference,
        spacing,
        setSpacing,
        languages: LANGUAGES.map(({ code, label }) => ({ code, label, href: '/' + code + pathname + search + hash, current: code === LOCALE })),
    };
    return <FrameContext value={frame}>{children}</FrameContext>;
}

export function useFrame(): Frame {
    const frame = useContext(FrameContext);
    if (!frame) throw new Error('FRAME_REQUIRED');
    return frame;
}
`;
}

const REVOKED_SIGN_OUT = `    const [signingOut, setSigningOut] = useState(false);
    const leaving = useRef(false);
    const signOut = async (): Promise<void> => {
        const identity = session.identity();
        // Une seule demande au service, quel que soit le nombre de clics.
        if (identity === null || leaving.current) return;
        leaving.current = true;
        setSigningOut(true);
        // La session se ferme ici dans tous les cas ; la page suivante dit si le
        // service ne l'a pas confirmé.
        let confirmed = false;
        try {
            confirmed = await revoke(socle, () => session.identity() === identity);
        } finally {
            leaving.current = false;
            setSigningOut(false);
            if (session.identity() === identity) session.clear(session.epoch(), confirmed ? '' : 'unconfirmed');
        }
    };`;
const LOCAL_SIGN_OUT = `    // Le protocole ne déclare aucune déconnexion au service.
    const signOut = (): Promise<void> => {
        session.clear();
        return Promise.resolve();
    };`;

function sessionFrame(content) {
    const warn = content.languages.length > 1;
    return `import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefCallback } from 'react';
import { useHref, useLocation, useNavigate } from 'react-router';
import { LOCALE, m } from '../i18n/messages';
import { useSessionSnapshot, useSocle } from '../session/session.context';
import { holdsPage, SessionFailure } from '../session/session.projection';
import type { SessionMenuItem } from '../session/session.types';
${content.revoke ? "import { revoke } from '../session/revocation';\n" : ''}import { getSpacing, setSpacing, type Spacing, getPreference, setPreference, subscribePreference, type Preference } from '../theme/color-scheme';

// Moteur du cadre : ce qui se passe autour des pages, sans rien dessiner. La
// coque le monte AU-DESSUS du cadre : l'expiration, la déconnexion et le focus
// marchent encore si le cadre ne se charge pas.
export interface FrameMenuItem {
    readonly id: string;
    readonly label: string;
    readonly path: string | null;
    ${CURRENT_TYPE}
    // Groupe ouvert : à dire par \`aria-expanded\`. Au départ, celui de la page.
    readonly open: boolean;
    readonly children: readonly FrameMenuItem[];
}
${LANGUAGE_TYPE}export interface Frame {
    readonly title: string;
    ${ANCHOR}
    readonly anchor: (id: string) => string;
    readonly connected: boolean;
    // Session expirée, déconnexion non confirmée : à dire, une fois.
    readonly notice: string;
    // À étaler sur \`<main>\` : cible du lien d'évitement et du focus.
    readonly content: { readonly id: string; readonly tabIndex: -1; readonly ref: RefCallback<HTMLElement> };
    // Menu du service, déjà filtré : aucune entrée ne s'y ajoute.
    readonly menu: readonly FrameMenuItem[];
    readonly menuId: string;
    readonly menuOpen: boolean;
    // À étaler sur le bouton du menu : il reprend le focus quand Échap ferme.
    readonly menuButton: {
        readonly type: 'button';
        readonly ref: RefCallback<HTMLButtonElement>;
        readonly onClick: () => void;
        readonly 'aria-expanded': boolean;
        readonly 'aria-controls': string;
    };
    readonly toggleGroup: (id: string) => void;
    readonly scheme: Preference;
    readonly setScheme: (value: Preference) => void;
    readonly spacing: Spacing;
    readonly setSpacing: (value: Spacing) => void;
    readonly languages: readonly FrameLanguage[];
    // Déconnexion demandée au service, sans réponse encore : à montrer.
    readonly signingOut: boolean;
    readonly signOut: () => Promise<void>;
}

const CONTENT_ID = '${FRAME_CONTENT_ID}';
const MENU_ID = 'application-navigation';
${languages(content)}${warn ? draftWarning : ''}const FrameContext = createContext<Frame | null>(null);

${CURRENT_ENTRY}
function menuItems(
    items: readonly SessionMenuItem[],
    page: string,
    chosen: Readonly<Record<string, boolean>>,
    held = currentPath(items, page)
): readonly FrameMenuItem[] {
    return items.map((item) => ({
        id: item.id,
        label: item.label,
        path: item.path,
        current: item.path === null || item.path !== held ? undefined : held === page ? 'page' : 'true',
        open: chosen[item.id] ?? holdsPage(item, page),
        children: menuItems(item.children, page, chosen, held),
    }));
}
function findItem(items: readonly FrameMenuItem[], id: string): FrameMenuItem | undefined {
    for (const item of items) {
        const found = item.id === id ? item : findItem(item.children, id);
        if (found) return found;
    }
    return undefined;
}

export function FrameProvider({ children }: { readonly children: ReactNode }) {
    ${content.revoke ? 'const socle = useSocle();\n    const { session } = socle;' : 'const { session } = useSocle();'}
    const snapshot = useSessionSnapshot();
    const connected = snapshot.session !== null;
${
    warn
        ? `    useEffect(() => connected ? warnOnLanguageChange(window, LOCALE) : undefined, [connected]);
`
        : ''
}
    const { pathname, search, hash, key } = useLocation();
    const navigate = useNavigate();
    const spacing = useSyncExternalStore(subscribePreference, getSpacing, getSpacing);
    const scheme = useSyncExternalStore(subscribePreference, getPreference, getPreference);
    const contentElement = useRef<HTMLElement | null>(null);
    const buttonElement = useRef<HTMLButtonElement | null>(null);
    // Menu ouvert et groupes choisis : toute navigation les rend, même vers une
    // adresse déjà vue.
    const [opened, setOpened] = useState(false);
    const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
    const [shown, setShown] = useState(key);
    if (shown !== key) {
        setShown(key);
        setOpened(false);
        setChosen({});
    }
    const menuOpen = connected && opened;

    // Une autre page, ou une entrée du menu : le contenu prend le focus. Un
    // paramètre ou un fragment changé sur place ne le prend jamais.
    const shownPath = useRef<string | null>(null);
    const menuWasOpen = useRef(false);
    useEffect(() => {
        if (shownPath.current !== pathname || menuWasOpen.current) contentElement.current?.focus();
        shownPath.current = pathname;
    }, [key, pathname]);
    useEffect(() => {
        menuWasOpen.current = menuOpen;
    }, [menuOpen]);
    // Une page publique reste permise sans session : la fermeture mène quand
    // même à la connexion, qui dit pourquoi. La garde d'une page protégée vient
    // d'y mener, dans le même rendu : une seule navigation.
    const next = useHref(session.nextPath());
    const wasConnected = useRef(connected);
    useEffect(() => {
        const closed = wasConnected.current && !connected;
        wasConnected.current = connected;
        if (closed && document.location.pathname !== next) void navigate(session.nextPath(), { replace: true });
    }, [connected, navigate, next, session]);
    useEffect(() => {
        if (!menuOpen) return;
        const close = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setOpened(false);
            buttonElement.current?.focus();
        };
        document.addEventListener('keydown', close);
        return () => document.removeEventListener('keydown', close);
    }, [menuOpen]);

    // Le cadre arrive après la première navigation : la cible prend le focus dès
    // qu'elle existe.
    const [contentRef] = useState<RefCallback<HTMLElement>>(() => (node: HTMLElement | null) => {
        contentElement.current = node;
        node?.focus();
    });
    const [buttonRef] = useState<RefCallback<HTMLButtonElement>>(() => (node: HTMLButtonElement | null) => {
        buttonElement.current = node;
    });
    const menu = menuItems(session.menu(), pathname, chosen);
${content.revoke ? REVOKED_SIGN_OUT : LOCAL_SIGN_OUT}
    const frame: Frame = {
        title: m['app.title'](),
        anchor: (id) => ${anchorOf('document.location.href')},
        connected,
        notice: snapshot.notice === '' ? '' : snapshot.notice === 'expired' ? m['socle.session.expired']() : m['socle.session.unconfirmed'](),
        content: { id: CONTENT_ID, tabIndex: -1, ref: contentRef },
        menu,
        menuId: MENU_ID,
        menuOpen,
        menuButton: { type: 'button', ref: buttonRef, onClick: () => setOpened(!menuOpen), 'aria-expanded': menuOpen, 'aria-controls': MENU_ID },
        toggleGroup: (id) => {
            const group = findItem(menu, id);
            if (group) setChosen((before) => ({ ...before, [id]: !group.open }));
        },
        scheme,
        setScheme: setPreference,
        spacing,
        setSpacing,
        languages:
            !connected || ${content.refresh ? 'session.canReload()' : 'session.stage() !== null'}
                ? LANGUAGES.map(({ code, label }) => ({ code, label, href: '/' + code + pathname + search + hash, current: code === LOCALE }))
                : [],
        signingOut${content.revoke ? '' : ': false'},
        signOut,
    };
    return <FrameContext value={frame}>{children}</FrameContext>;
}

export function useFrame(): Frame {
    const frame = useContext(FrameContext);
    if (!frame) throw new SessionFailure('SESSION_REQUIRED');
    return frame;
}
`;
}

function signInEngine({ signIn }) {
    const { fields } = signIn;
    const field = (name) =>
        `field('${name}', ${name === 'code' && signIn.lifetime ? "LIFETIME_ID + ' ' + NOTICE_ID" : 'NOTICE_ID'}, { ${[
            `type: '${fields[name].type}'`,
            `autoComplete: '${fields[name].autocomplete}'`,
            ...(fields[name].inputmode
                ? [`inputMode: '${fields[name].inputmode}'`]
                : []),
            ...(fields[name].pattern
                ? [`pattern: ${sourceText(fields[name].pattern)}`]
                : []),
        ].join(', ')} })`;
    return `import { useEffect, useRef, useState, useSyncExternalStore, type RefCallback, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { m } from '../i18n/messages';
import { useSocle } from '../session/session.context';

// Moteur de la connexion : état, actions et règles de chaque champ, tirées du
// contrat. La page ne garde rien et ne lit aucune saisie.
export interface SignInField {
    readonly id: string;
    readonly name: string;
    readonly type: 'text' | 'email' | 'password';
    readonly required: true;
    readonly autoComplete: string;
    readonly inputMode?: 'numeric';
    readonly pattern?: string;
    readonly disabled: boolean;
    readonly 'aria-describedby': string;
    readonly 'aria-invalid': true | undefined;
}
export interface SignIn {
    readonly step: 'credentials' | 'code';
    readonly busy: boolean;
    // Refus, panne, limite, renvoi, délai : à dire, relié aux champs par \`noticeId\`.
    readonly notice: string;
    readonly noticeId: string;
    // Durée de validité du code ; vide quand le service n'en donne pas.
    readonly lifetime: string;
    readonly lifetimeId: string;
    // À étaler sur le titre : il prend le focus au changement d'étape.
    readonly title: { readonly tabIndex: -1; readonly ref: RefCallback<HTMLElement> };
    readonly form: {
        readonly method: 'post';
        readonly ref: RefCallback<HTMLFormElement>;
        readonly onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
    };
    readonly fields: { readonly username: SignInField; readonly password: SignInField; readonly code: SignInField };
    // Toujours faux quand le service ne sait pas renvoyer un code.
    readonly canResend: boolean;
    readonly resend: () => void;
    readonly canCancel: boolean;
    readonly cancel: () => void;
}

const NOTICE_ID = 'sign-in-notice';
const LIFETIME_ID = 'sign-in-lifetime';

export function useSignIn(): SignIn {
    const { session } = useSocle();
    const [flow] = useState(() => session.signIn());
    const view = useSyncExternalStore(flow.subscribe, flow.snapshot);
    useEffect(() => () => flow.cancel(), [flow]);
    const navigate = useNavigate();
    const title = useRef<HTMLElement | null>(null);
    const form = useRef<HTMLFormElement | null>(null);
    const [titleRef] = useState<RefCallback<HTMLElement>>(() => (node: HTMLElement | null) => {
        title.current = node;
    });
    const [formRef] = useState<RefCallback<HTMLFormElement>>(() => (node: HTMLFormElement | null) => {
        form.current = node;
    });
    const input = (name: string): HTMLInputElement | null => {
        const field = form.current?.elements.namedItem(name);
        return field instanceof HTMLInputElement ? field : null;
    };
    const shown = useRef(view);
    useEffect(() => {
        const before = shown.current;
        shown.current = view;
        if (before.challenge !== view.challenge) {
            // Un champ réutilisé d'une étape à l'autre garderait sa saisie.
            form.current?.reset();
            title.current?.focus();
        } else if (before.busy && !view.busy) input(view.challenge ? 'code' : 'username')?.focus();
    }, [view]);
    async function submit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const typed = (name: string) => input(name)?.value ?? '';
        const result = view.challenge ? flow.verify(typed('code')) : flow.login(typed('username'), typed('password'));
        const secret = input(view.challenge ? 'code' : 'password');
        if (secret) secret.value = '';
        const path = await result;
        if (path) await navigate(path, { replace: true });
    }
    const text = { ${['refused', 'unavailable', 'expired', 'limited', 'wait', 'sent'].map((name) => `${name}: m['app.signin.${name}']()`).join(', ')} };
    const field = (name: string, described: string, rules: Pick<SignInField, 'type' | 'autoComplete' | 'inputMode' | 'pattern'>): SignInField => ({
        id: 'sign-in-' + name,
        name,
        required: true,
        ...rules,
        disabled: view.busy,
        'aria-describedby': described,
        'aria-invalid': view.notice === 'refused' || undefined,
    });
    return {
        step: view.challenge ? 'code' : 'credentials',
        busy: view.busy,
        notice: [view.notice && text[view.notice], view.delay === undefined ? '' : m['app.signin.delay']() + ' ' + view.delay].filter(Boolean).join(' '),
        noticeId: NOTICE_ID,
        lifetime: view.lifetime === undefined ? '' : m['app.signin.lifetime']() + ' ' + view.lifetime,
        lifetimeId: LIFETIME_ID,
        title: { tabIndex: -1, ref: titleRef },
        form: { method: 'post', ref: formRef, onSubmit: (event) => void submit(event) },
        fields: { username: ${field('username')}, password: ${field('password')}, code: ${field('code')} },
        canResend: ${signIn.resend ? 'view.challenge && !view.busy && !view.waiting' : 'false'},
        resend: () => void flow.resend(),
        canCancel: view.challenge || view.busy,
        cancel: flow.cancel,
    };
}
`;
}

export const reactFrameEngine = (content) => ({
    'frame.tsx': content.session ? sessionFrame(content) : plainFrame(content),
    ...(content.signIn ? { 'sign-in.ts': signInEngine(content) } : {}),
});
