import assert from 'node:assert/strict';
import test from 'node:test';
import { messageCatalogErrors } from './core/message-catalog.mjs';
import { resolveDesignDigests } from './core/application-sources.mjs';
import { messageFixture } from './test-support/message-catalog-fixture.mjs';

test('les deux catalogues fictifs sont admis et portent des textes différents', () => {
    const a = messageFixture('observatory');
    const b = messageFixture('equipment-hire');
    assert.deepEqual(messageCatalogErrors(a), []);
    assert.deepEqual(messageCatalogErrors(b), []);
    assert.notDeepEqual(a, b);
});

test('le catalogue cumule les refus de forme, de langue, d’espace et d’ICU', () => {
    const catalog = messageFixture('observatory');
    const title = catalog.messages['socle.document.title'];
    Object.assign(catalog, { source_locale: 'en', target_locales: ['en;x'] });
    Object.assign(catalog.messages, {
        a: { ...title, description: '' },
        'socle.x': { ...title, origin: 'code' },
        'socle.document.title': { ...title, origin: 'catalogue' },
        'page_0123456789abcdef.title': { ...title, origin: 'code' },
        'fixture.caption': {
            ...title,
            source: '{n, plural, one {x}}',
            translations: { de: { message: 'x', based_on: 'y' } },
        },
    });
    const errors = messageCatalogErrors(catalog).join('\n');
    for (const refusal of [
        'TEXTS_SOURCE_LOCALE',
        'TEXTS_TARGET_LOCALES',
        'TEXTS_ID a',
        'TEXTS_DESCRIPTION a',
        'TEXTS_RESERVED socle.x',
        'TEXTS_RESERVED socle.document.title',
        'TEXTS_RESERVED page_0123456789abcdef.title',
        'TEXTS_TRANSLATION_LOCALE fixture.caption de',
        'TEXTS_ICU fixture.caption ICU_MISSING_OTHER',
    ])
        assert.ok(errors.includes(refusal), refusal + '\n' + errors);
});

test('la garde refuse texts uniquement en atelier et l’exige en extérieur', async () => {
    await assert.rejects(
        resolveDesignDigests(
            { schema_version: '1.4.0', texts: { catalog_uri: 'catalog.json' } },
            { mode: 'internal' }
        ),
        /TEXTS_UNSUPPORTED/
    );
    await assert.rejects(
        resolveDesignDigests(
            {
                schema_version: '1.4.0',
                theme: { resolver_uri: 'theme.resolver.json' },
            },
            { mode: 'external' }
        ),
        /TEXTS_MISSING/
    );
});
