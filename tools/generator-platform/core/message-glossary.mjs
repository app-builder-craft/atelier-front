import { readFileSync } from 'node:fs';
import { validateJsonSchema } from '../validate-ir.mjs';
import { sha256, stableStringify } from './generation-manifest.mjs';

const schema = JSON.parse(
    readFileSync(new URL('../schemas/glossary.schema.json', import.meta.url))
);

export function glossaryTermsDigest(terms) {
    return sha256(stableStringify(terms));
}

export function readMessageGlossary(glossary) {
    if (glossary === undefined) return { state: 'absent' };
    const locale = new RegExp(schema.properties.tone.propertyNames.pattern);
    const { tone, terms } = glossary ?? {};
    if (
        validateJsonSchema(glossary, {
            ...schema,
            properties: {
                ...schema.properties,
                terms: {
                    ...schema.properties.terms,
                    items: {
                        ...schema.properties.terms.items,
                        additionalProperties: true,
                    },
                },
            },
        }).length ||
        Object.entries(tone).some(
            ([name, value]) =>
                !locale.test(name) || typeof value !== 'string' || !value.trim()
        ) ||
        terms.some((term) =>
            Object.entries(term).some(
                ([name, value]) =>
                    !['note', 'invariable'].includes(name) &&
                    (!locale.test(name) ||
                        typeof value !== 'string' ||
                        !value.trim())
            )
        )
    )
        throw new Error('TEXTS_GLOSSARY_SCHEMA');
    const digest = glossaryTermsDigest(glossary.terms);
    const state = !glossary.approval
        ? 'unapproved'
        : glossary.approval.terms_sha256 === digest
          ? 'approved'
          : 'stale';
    return { state, glossary, termsSha256: digest };
}
