import { checkMessages } from './message-checks.mjs';
import { assertPlainDocumentTitle } from './message-merge.mjs';
import {
    externalFailure,
    safeRelativePath,
} from './external-application-paths.mjs';
import { messageCatalogErrors } from './message-catalog.mjs';
import { readMessageGlossary } from './message-glossary.mjs';

const boundTexts = new WeakMap();

export function checkTextsDesign(design, mode) {
    if (mode === 'internal' && Object.hasOwn(design, 'texts'))
        externalFailure('TEXTS_UNSUPPORTED');
    if (
        mode === 'external' &&
        (!design.texts ||
            typeof design.texts !== 'object' ||
            Array.isArray(design.texts))
    )
        externalFailure('TEXTS_MISSING');
    if (mode === 'external') {
        safeRelativePath(design.texts.catalog_uri);
        if (design.texts.glossary_uri !== undefined)
            safeRelativePath(design.texts.glossary_uri);
    }
}

export async function bindApplicationTexts(design, read) {
    async function document(uri, label) {
        const bytes = await read(uri);
        try {
            return JSON.parse(bytes.toString('utf8'));
        } catch {
            externalFailure(`TEXTS_${label}_JSON ${uri}`);
        }
    }
    const catalog = await document(design.texts.catalog_uri, 'CATALOG');
    const errors = messageCatalogErrors(catalog);
    if (errors.length) externalFailure(errors.join('\n'));
    const glossary = readMessageGlossary(
        design.texts.glossary_uri === undefined
            ? undefined
            : await document(design.texts.glossary_uri, 'GLOSSARY')
    );
    assertPlainDocumentTitle(catalog);
    const checks = checkMessages(catalog, { glossary });
    if (checks.errors.length) externalFailure(checks.errors.join('\n'));
    boundTexts.set(design, { catalog, glossary });
}

export function boundApplicationTexts(design) {
    return boundTexts.get(design);
}
