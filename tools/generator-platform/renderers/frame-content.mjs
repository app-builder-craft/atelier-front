// Interface libre : ce que le moteur, le modèle et la coque ont à savoir d'une
// application pour son cadre et sa page de connexion, dans les deux piles.
// Donnée neutre : aucune des deux piles n'y apparaît.
import { boundApplicationTexts } from '../core/application-texts.mjs';
import { composedSession } from '../core/session-protocol.mjs';
import { signInContent, SIGN_IN_TEXTS } from '../core/sign-in-content.mjs';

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

export function frameContent({ design, experience, challenge }) {
    const catalog = boundApplicationTexts(design)?.catalog;
    const session = composedSession(experience.session);
    const signIn = challenge && signInContent(design, experience.session);
    return {
        title: design.design.title,
        languages: catalog
            ? [catalog.source_locale, ...catalog.target_locales]
            : ['fr'],
        session: Boolean(session),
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

// Nom de chaque langue, écrit dans cette langue.
export const frameLanguagesSource = ({ languages }) =>
    `${JSON.stringify(languages)}.map((code) => {
    const label = new Intl.DisplayNames(code, { type: 'language' }).of(code) ?? code;
    return { code, label: label.charAt(0).toLocaleUpperCase(code) + label.slice(1) };
})`;

// Nom court d'un texte de la connexion : \`app.signin.link.aide\` → \`linkAide\`.
export const signInTextName = (id) =>
    id
        .slice(SIGN_IN_TEXTS.length)
        .replace(/[.-]+(.)/g, (_, next) => next.toUpperCase());
