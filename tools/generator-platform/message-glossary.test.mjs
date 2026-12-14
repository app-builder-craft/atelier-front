import assert from 'node:assert/strict';
import test from 'node:test';
import {
    glossaryTermsDigest,
    readMessageGlossary,
} from './core/message-glossary.mjs';

test('le glossaire distingue l’absence, l’approbation et une empreinte périmée', () => {
    const document = {
        schema_version: '1.0.0',
        kind: 'glossary',
        tone: { fr: 'formel' },
        terms: [{ fr: 'relevé', en: 'reading' }],
    };
    assert.equal(readMessageGlossary().state, 'absent');
    assert.equal(readMessageGlossary(document).state, 'unapproved');
    document.approval = {
        by: 'owner',
        date: '2026-11-19',
        terms_sha256: glossaryTermsDigest(document.terms),
    };
    assert.equal(readMessageGlossary(document).state, 'approved');
    document.terms[0].en = 'measurement';
    assert.equal(readMessageGlossary(document).state, 'stale');
    document.terms[0]['en;x'] = 'invalid';
    assert.throws(() => readMessageGlossary(document), /TEXTS_GLOSSARY_SCHEMA/);
});
