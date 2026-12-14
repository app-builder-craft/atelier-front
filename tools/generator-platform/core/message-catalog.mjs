import { readFileSync } from 'node:fs';
import { validateJsonSchema } from '../validate-ir.mjs';
import { parseIcuMessage } from './icu-message.mjs';

const schema = JSON.parse(
    readFileSync(
        new URL('../schemas/message-catalog.schema.json', import.meta.url)
    )
);
const designSchema = JSON.parse(
    readFileSync(
        new URL('../schemas/application-design.schema.json', import.meta.url)
    )
);
const idPattern = new RegExp(designSchema.$defs.id.pattern);
const pagePattern = new RegExp(designSchema.$defs.pageId.pattern);
const localePattern = new RegExp(
    schema.properties.target_locales.items.pattern
);
const reserved = new Set(['socle', 'app']);
const object = (value) =>
    value && typeof value === 'object' && !Array.isArray(value);

export function messageCatalogErrors(catalog) {
    const errors = [];
    if (!object(catalog)) return ['TEXTS_CATALOG_SCHEMA'];
    if (catalog.source_locale !== 'fr') errors.push('TEXTS_SOURCE_LOCALE');
    const targets = Array.isArray(catalog.target_locales)
        ? catalog.target_locales
        : [];
    if (
        targets.length !== new Set(targets).size ||
        targets.some(
            (locale) =>
                typeof locale !== 'string' ||
                !localePattern.test(locale) ||
                locale === catalog.source_locale
        )
    )
        errors.push('TEXTS_TARGET_LOCALES');
    const entrySchema = schema.properties.messages.additionalProperties;
    const translationSchema =
        entrySchema.properties.translations.additionalProperties;
    const checkMessage = (label, value) => {
        if (typeof value !== 'string' || !value.trim()) {
            errors.push('TEXTS_MESSAGE ' + label);
            return;
        }
        try {
            parseIcuMessage(value);
        } catch (error) {
            errors.push(`TEXTS_ICU ${label} ${error.message}`);
        }
    };
    for (const [id, message] of Object.entries(catalog.messages ?? {})) {
        const parts = id.split('.');
        if (parts.length < 2 || !idPattern.test(id))
            errors.push('TEXTS_ID ' + id);
        if (validateJsonSchema(message, entrySchema).length)
            errors.push('TEXTS_ENTRY_SCHEMA ' + id);
        if (!object(message)) continue;
        if (
            typeof message.description !== 'string' ||
            !message.description.trim()
        )
            errors.push('TEXTS_DESCRIPTION ' + id);
        if (
            ['code', 'catalogue'].includes(message.origin) &&
            (reserved.has(parts[0]) || pagePattern.test(parts[0]))
        )
            errors.push('TEXTS_RESERVED ' + id);
        checkMessage(id, message.source);
        for (const [locale, translation] of Object.entries(
            message.translations ?? {}
        )) {
            if (validateJsonSchema(translation, translationSchema).length)
                errors.push(`TEXTS_TRANSLATION_SCHEMA ${id} ${locale}`);
            if (!targets.includes(locale))
                errors.push(`TEXTS_TRANSLATION_LOCALE ${id} ${locale}`);
            checkMessage(id + ' ' + locale, translation?.message);
        }
    }
    if (validateJsonSchema(catalog, schema).length)
        errors.push('TEXTS_CATALOG_SCHEMA');
    return errors;
}
