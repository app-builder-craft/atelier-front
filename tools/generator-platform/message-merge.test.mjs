import assert from 'node:assert/strict';
import test from 'node:test';
import {
    assertPlainDocumentTitle,
    designMessages,
    mergeMessages,
    messagesFromArb,
} from './core/message-merge.mjs';
import { messageFixture } from './test-support/message-catalog-fixture.mjs';

test('les marqueurs Angular mesurés sont conservés ou refusés', () => {
    const arb = {
        'probe.named': 'Bonjour {$PERSON}',
        '@probe.named': { description: 'Nom' },
        'probe.plural': '{VAR_PLURAL, plural, =0 {aucun} other {plusieurs}}',
        '@probe.plural': { description: 'Nombre' },
    };
    const messages = messagesFromArb(arb);
    assert.equal(messages['probe.named'].source, 'Bonjour {PERSON}');
    assert.equal(messages['probe.plural'].source, arb['probe.plural']);
    for (const [value, error] of [
        ['{$INTERPOLATION_1}', /MESSAGE_PLACEHOLDER_UNNAMED/],
        ['{$START_TAG_STRONG}', /MESSAGE_MARKUP/],
        ['bonjour {$ICU}', /MESSAGE_ICU_EMBEDDED/],
    ])
        assert.throws(
            () => messagesFromArb({ ...arb, 'probe.named': value }),
            error
        );
});

test('le titre suit la conception et conserve la base de traduction', () => {
    const catalog = messageFixture('observatory');
    const id = 'socle.document.title';
    const changed = { ...catalog.messages[id], source: 'Nouveau titre' };
    const merged = mergeMessages(catalog, [{ [id]: changed }]);
    assert.equal(merged.messages[id].origin, 'conception');
    assert.equal(
        merged.messages[id].translations.en.based_on,
        catalog.messages[id].source
    );
    assertPlainDocumentTitle(merged);
    assert.throws(
        () =>
            assertPlainDocumentTitle({
                ...merged,
                messages: { [id]: { ...changed, source: '{name}' } },
            }),
        /TEXTS_DOCUMENT_TITLE_NOT_PLAIN/
    );
});

test('un texte Angular extrait conserve son origine déclarée', () => {
    const catalog = messageFixture('observatory');
    const id = 'socle.document.title';
    const message = catalog.messages[id];
    const extracted = messagesFromArb({
        [id]: ' ' + message.source + ' ',
        ['@' + id]: { description: message.description },
    });
    for (const sets of [
        [{ [id]: message }, extracted],
        [extracted, { [id]: message }],
    ])
        assert.deepEqual(mergeMessages(catalog, sets).messages[id], message);
    assert.throws(
        () =>
            mergeMessages(catalog, [
                { [id]: message },
                {
                    [id]: { ...extracted[id], source: 'Autre texte' },
                },
            ]),
        /MESSAGE_CONFLICT/
    );
});

test('le catalogue refuse une traduction de titre blanche et conserve l’origine du titre déclaré', () => {
    const catalog = messageFixture('observatory');
    catalog.messages['socle.document.title'].translations.en.message = '  ';
    assert.throws(
        () => assertPlainDocumentTitle(catalog),
        /TEXTS_DOCUMENT_TITLE_BLANK en/
    );
    assert.equal(
        designMessages(
            { design: { title: 'Produit' }, pages: [] },
            { page_ids: [] }
        )['socle.document.title'].origin,
        'conception'
    );
});
