import { absentTextError } from './absent-text.mjs';
import { icuArguments, parseIcuMessage } from './icu-message.mjs';
import { messageCatalogErrors } from './message-catalog.mjs';

const spaceBeforeFrenchPunctuation = /(?<![\u00a0\u202f])[;:!?»]/u;
const spaceAfterFrenchQuote = /«(?![\u00a0\u202f])/u;
const sameSet = (a, b) =>
    a.size === b.size && [...a].every((item) => b.has(item));

function choices(tree, callback) {
    const types = new Set();
    for (const node of tree) {
        if (!node.cases) continue;
        types.add(node.type + ':' + node.name);
        callback(node);
        for (const { body } of node.cases)
            for (const type of choices(body, callback)) types.add(type);
    }
    return types;
}

function typography(tree, locale) {
    for (const node of tree) {
        if (node.cases?.some(({ body }) => typography(body, locale)))
            return true;
        if (node.type !== 'text') continue;
        const text = node.value;
        if (
            locale === 'fr' &&
            (spaceBeforeFrenchPunctuation.test(text) ||
                spaceAfterFrenchQuote.test(text) ||
                /[A-Za-zÀ-ÿ]'[A-Za-zÀ-ÿ]|\.\.\./.test(text))
        )
            return true;
        if (locale.split('-')[0] === 'en' && /\s[;:!?]/u.test(text))
            return true;
    }
    return false;
}

export function checkMessages(
    catalog,
    { glossary = { state: 'absent' }, previous = {} } = {}
) {
    const errors = messageCatalogErrors(catalog);
    const warnings = [];
    if (errors.length) return { errors, warnings };
    if (glossary.state !== 'approved')
        warnings.push('TEXTS_GLOSSARY_' + glossary.state.toUpperCase());
    const categories = new Map();
    const plural =
        (id, locale) =>
        ({ name, type, cases }) => {
            if (type !== 'plural') return;
            if (!categories.has(locale))
                categories.set(
                    locale,
                    new Intl.PluralRules(locale).resolvedOptions()
                        .pluralCategories
                );
            const available = new Set(cases.map(({ selector }) => selector));
            for (const category of categories.get(locale))
                if (!available.has(category))
                    errors.push(
                        `K6 ${id} ${locale} ${name} ${category} : ajouter la branche ${category} {…}, exigée par la langue ; son texte peut répéter celui de other`
                    );
        };
    for (const [id, message] of Object.entries(catalog.messages)) {
        const { source, origin, translations } = message;
        const absent =
            origin === 'conception' && /^page_[a-f0-9]{16}\.absent\./.test(id);
        const tree = parseIcuMessage(source);
        const sourceKinds = choices(tree, plural(id, catalog.source_locale));
        if (absent && absentTextError(source))
            errors.push(`K10 ${id} ${catalog.source_locale}`);
        if (!absent && typography(tree, catalog.source_locale))
            warnings.push(`TEXTS_TYPOGRAPHY ${id} ${catalog.source_locale}`);
        for (const locale of catalog.target_locales) {
            const translation = translations[locale];
            if (!translation) {
                errors.push(`K4 ${id} ${locale}`);
                continue;
            }
            const { message: target, based_on: basis } = translation;
            const targetTree = parseIcuMessage(target);
            const targetKinds = choices(targetTree, plural(id, locale));
            if (
                !sameSet(icuArguments(tree), icuArguments(targetTree)) ||
                !sameSet(sourceKinds, targetKinds)
            )
                errors.push(`K5 ${id} ${locale}`);
            if (basis !== source) errors.push(`K7 ${id} ${locale}`);
            if (absent && absentTextError(target))
                errors.push(`K10 ${id} ${locale}`);
            if (!absent && typography(targetTree, locale))
                warnings.push(`TEXTS_TYPOGRAPHY ${id} ${locale}`);
            const terms = glossary.glossary?.terms ?? [];
            if (
                target === source &&
                !terms.some((term) => term.invariable && term.fr === source)
            )
                warnings.push(`TEXTS_UNCHANGED ${id} ${locale}`);
            const old = previous[id]?.translations?.[locale];
            if (old && old.based_on !== basis && old.message === target)
                warnings.push(
                    `TRANSLATION_UNCHANGED_AFTER_SOURCE_CHANGE ${id} ${locale}`
                );
            for (const term of terms) {
                const expected = term.invariable ? term.fr : term[locale];
                if (
                    expected &&
                    source.includes(term.fr) &&
                    !target.includes(expected)
                )
                    warnings.push(
                        `TEXTS_GLOSSARY_TERM ${id} ${locale} ${term.fr}`
                    );
            }
        }
    }
    return { errors, warnings };
}
