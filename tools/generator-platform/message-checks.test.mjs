import assert from 'node:assert/strict';
import test from 'node:test';
import { checkMessages } from './core/message-checks.mjs';
import { messageFixture } from './test-support/message-catalog-fixture.mjs';

const title = 'socle.document.title';
const absent = 'page_0123456789abcdef.absent.reading';
const plural = (locale) =>
    '{n, plural, ' +
    new Intl.PluralRules(locale)
        .resolvedOptions()
        .pluralCategories.map((category) => category + ' {x}')
        .join(' ') +
    '}';
const entry = (source, message, based_on = source) => ({
    description: 'Témoin',
    origin: 'conception',
    source,
    translations: { en: { message, based_on } },
});

test('réunit les erreurs K4, K5, K6, K7 et K10', () => {
    const catalog = messageFixture('observatory');
    catalog.messages = {
        [title]: { ...entry('Titre', 'Title'), translations: {} },
        'page.add': entry('Bonjour', 'Hello {name}'),
        'page.omit': entry('Bonjour {name}', 'Hello'),
        'page.plural': entry(
            '{n, plural, =0 {x} =1 {x} other {x}}',
            '{n, plural, other {x}}'
        ),
        'page.previous': entry('Nouvelle source', 'Text', 'Ancienne source'),
        [absent]: entry('Absent !', 'Not\u00a0found'),
    };
    const { errors, warnings } = checkMessages(catalog);
    for (const error of [
        'K4 ' + title + ' en',
        'K5 page.add en',
        'K5 page.omit en',
        'K6 page.plural fr n one : ajouter la branche one {…}, exigée par la langue ; son texte peut répéter celui de other',
        'K6 page.plural fr n many : ajouter la branche many {…}, exigée par la langue ; son texte peut répéter celui de other',
        'K6 page.plural en n one : ajouter la branche one {…}, exigée par la langue ; son texte peut répéter celui de other',
        'K7 page.previous en',
        'K10 ' + absent + ' en',
    ])
        assert.ok(errors.includes(error), error);
    assert.ok(!warnings.some((warning) => warning.includes(absent)));
});

test('admet toutes les catégories CLDR et émet les avertissements sans bloquer', () => {
    for (const domain of ['observatory', 'equipment-hire'])
        assert.deepEqual(checkMessages(messageFixture(domain)).errors, []);
    const catalog = messageFixture('observatory');
    catalog.messages[title] = entry('Vraiment !', 'Vraiment !');
    catalog.messages['page.plural'] = entry(plural('fr'), plural('en'));
    const result = checkMessages(catalog, {
        previous: { [title]: entry('Ancien', 'Vraiment !') },
    });
    assert.deepEqual(result.errors, []);
    for (const warning of [
        'TEXTS_GLOSSARY_ABSENT',
        'TEXTS_TYPOGRAPHY ' + title + ' fr',
        'TEXTS_UNCHANGED ' + title + ' en',
        'TRANSLATION_UNCHANGED_AFTER_SOURCE_CHANGE ' + title + ' en',
    ])
        assert.ok(result.warnings.includes(warning), warning);
});
