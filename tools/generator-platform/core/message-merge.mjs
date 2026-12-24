import { externalFailure } from './external-application-paths.mjs';
import { DOCUMENT_TITLE_ID } from './socle-names.mjs';
import { parseIcuMessage } from './icu-message.mjs';
import { messageCatalogErrors } from './message-catalog.mjs';
import { sessionMessages, SOCLE_MESSAGES } from './socle-messages.mjs';
import { signInContent } from './sign-in-content.mjs';

const definition = (description, source) => ({
    description,
    source,
    origin: 'conception',
});

export function designMessages(design, experience) {
    const messages = {
        ...SOCLE_MESSAGES,
        ...(experience.session ? sessionMessages : {}),
        ...(experience.session?.challenge
            ? signInContent(design, experience.session).messages
            : {}),
        [DOCUMENT_TITLE_ID]: definition(
            'Titre du document',
            design.design.title
        ),
        'app.title': definition('Nom visible du produit', design.design.title),
    };
    if (experience.session)
        messages['app.logout'] = definition(
            'Bouton de déconnexion',
            experience.session.logout_label
        );
    for (const page of design.pages) {
        if (!experience.page_ids.includes(page.id)) continue;
        messages[page.id + '.title'] = definition('Titre de page', page.title);
        messages[page.id + '.route-title'] = definition(
            'Titre de la route',
            page.title
        );
        for (const binding of page.data_bindings ?? [])
            if (binding.absent_text !== undefined)
                messages[page.id + '.absent.' + binding.id] = definition(
                    'Texte sans données',
                    binding.absent_text
                );
    }
    return messages;
}

// Une conception qui change (un défi ajouté, une page) demande des textes que le
// catalogue de l'appli n'a pas encore : la commande à lancer d'abord est dite.
export function assertDeclaredMessages(design, experienceId, catalog, app) {
    const experience = design.experiences.find(({ id }) => id === experienceId);
    if (!experience) return;
    const missing = Object.keys(designMessages(design, experience))
        .filter((id) => !Object.hasOwn(catalog.messages, id))
        .sort();
    if (missing.length)
        externalFailure(
            `TEXTS_MESSAGES_MISSING ${design.texts.catalog_uri} (${missing.length}) ${missing.join(', ')} ; lancer d'abord extract:messages --app ${app}`
        );
}

// Ce que l'extraction d'Angular ne sait pas rendre au catalogue, et quoi
// écrire à la place (F14, F15).
const EXTRACTION_REFUSALS = [
    [
        /\{\$INTERPOLATION(?:_\d+)?\}/,
        'MESSAGE_PLACEHOLDER_UNNAMED',
        'nommer chaque interpolation, {{ total // i18n(ph="total") }}',
    ],
    [
        /\{\$(?:(?:START|CLOSE)_|TAG_)/,
        'MESSAGE_MARKUP',
        'marquer chaque élément à part, sans balise dans un message',
    ],
    [
        /\{\$ICU(?:_\d+)?\}/,
        'MESSAGE_ICU_EMBEDDED',
        'laisser le pluriel ou le choix seul dans son élément, sans texte, blanc ni retour à la ligne autour ; <!-- prettier-ignore --> devant l’élément garde cette écriture',
    ],
];

// Tous les refus d'un passage sont rendus ensemble, un par ligne.
export function messagesFromArb(arb) {
    const result = {};
    const refusals = [];
    for (const [id, raw] of Object.entries(arb)) {
        if (id.startsWith('@')) continue;
        if (typeof raw !== 'string') throw new Error('MESSAGE_ARB ' + id);
        const refused = EXTRACTION_REFUSALS.find(([form]) => form.test(raw));
        if (refused) {
            refusals.push(`${refused[1]} ${id} : ${refused[2]}`);
            continue;
        }
        const source = raw.trim().replace(/\{\$([A-Z0-9_]+)\}/g, '{$1}');
        parseIcuMessage(source);
        result[id] = {
            description: arb['@' + id]?.description,
            source,
            origin: 'code',
        };
    }
    if (refusals.length) throw new Error(refusals.join('\n'));
    return result;
}

export function mergeMessages(catalog, messageSets) {
    const merged = new Map();
    for (const set of messageSets)
        for (const [id, message] of Object.entries(set)) {
            const known = merged.get(id);
            if (known && known.source !== message.source)
                throw new Error(
                    `MESSAGE_CONFLICT ${id} : « ${known.source} » et « ${message.source} » ; écrire le même texte dans la page et dans la conception, ou prendre un autre identifiant`
                );
            if (
                !known ||
                (known.origin === 'code' && message.origin !== 'code')
            )
                merged.set(id, message);
        }
    for (const [id, message] of Object.entries(catalog.messages))
        if (message.origin === 'catalogue' && !merged.has(id))
            merged.set(id, message);
    const messages = Object.fromEntries(
        [...merged.keys()].sort().map((id) => [
            id,
            {
                ...merged.get(id),
                translations: catalog.messages[id]?.translations ?? {},
            },
        ])
    );
    const next = { ...catalog, messages };
    const errors = messageCatalogErrors(next);
    if (errors.length) throw new Error(errors.join('\n'));
    return next;
}

export function assertPlainDocumentTitle(catalog) {
    const title = catalog.messages[DOCUMENT_TITLE_ID];
    if (!title) return;
    for (const [locale, text] of [
        [catalog.source_locale, title.source],
        ...Object.entries(title.translations).map(([lang, entry]) => [
            lang,
            entry.message,
        ]),
    ]) {
        if (!text.trim())
            throw new Error('TEXTS_DOCUMENT_TITLE_BLANK ' + locale);
        if (parseIcuMessage(text).some(({ type }) => type !== 'text'))
            throw new Error('TEXTS_DOCUMENT_TITLE_NOT_PLAIN ' + locale);
    }
}
