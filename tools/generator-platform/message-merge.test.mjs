import assert from 'node:assert/strict';
import test from 'node:test';
import {
    assertPlainDocumentTitle,
    assertDeclaredMessages,
    designMessages,
    mergeMessages,
    messagesFromArb,
} from './core/message-merge.mjs';
import { bindSessionProtocols } from './core/session-protocol.mjs';
import { signInMessages } from './core/socle-messages.mjs';
import { messageFixture } from './test-support/message-catalog-fixture.mjs';
import { challengeFixture } from './test-support/session-challenge-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';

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

test('F14, F15 : chaque refus d’extraction dit quoi écrire, tous ensemble', () => {
    assert.throws(
        () =>
            messagesFromArb({
                'page.total': ' {$ICU} ',
                'page.nom': 'Bonjour {$INTERPOLATION}',
                'page.sain': 'Bonjour',
            }),
        (error) => {
            const lines = error.message.split('\n');
            assert.equal(lines.length, 2);
            assert.match(
                lines[0],
                /^MESSAGE_ICU_EMBEDDED page\.total : .*seul dans son élément.*prettier-ignore/
            );
            assert.match(
                lines[1],
                /^MESSAGE_PLACEHOLDER_UNNAMED page\.nom : .*i18n\(ph=/
            );
            return true;
        }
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

test('un défi ajouté à la session demande ses textes au catalogue de l’appli', async () => {
    const { design, protocol } = challengeFixture({
        shape: 'account',
        mode: 'members',
    });
    await bindSessionProtocols(design, async () => bytesOf(protocol));
    const [experience] = design.experiences;
    const { challenge, ...direct } = experience.session;
    assert.ok(challenge);
    const messages = designMessages(design, { ...experience, session: direct });
    assert.throws(
        () =>
            assertDeclaredMessages(design, experience.id, { messages }, 'app'),
        (error) => {
            assert.deepEqual(
                error.message.match(/app\.signin\.[a-z]+/g),
                Object.keys(signInMessages).sort()
            );
            return / ; lancer d'abord extract:messages --app app$/.test(
                error.message
            );
        }
    );
    assertDeclaredMessages(
        design,
        experience.id,
        { messages: designMessages(design, experience) },
        'app'
    );
});

test('un réglage absent du catalogue indique comment extraire ses textes', () => {
    const experience = { id: 'app', page_ids: [] };
    const design = {
        design: { title: 'Produit' },
        experiences: [experience],
        pages: [],
        texts: { catalog_uri: 'messages.json' },
    };
    const messages = designMessages(design, experience);
    delete messages['socle.display.label'];
    assert.throws(
        () => assertDeclaredMessages(design, 'app', { messages }, 'app'),
        /TEXTS_MESSAGES_MISSING.*socle\.display\.label.*extract:messages --app app/
    );
});
