import assert from 'node:assert/strict';
import test from 'node:test';
import {
    icuArguments,
    icuPluralCases,
    parseIcuMessage,
} from './core/icu-message.mjs';

test('analyse le texte, les arguments et les cas imbriqués', () => {
    assert.deepEqual(parseIcuMessage("L'équipe"), [
        { type: 'text', value: "L'équipe" },
    ]);
    assert.deepEqual(parseIcuMessage('{total}'), [
        { type: 'argument', name: 'total' },
    ]);
    const tree = parseIcuMessage(
        '{n, plural, =0 {aucun} one {un} many {beaucoup} other {{genre, select, f {{n} éléments} other {éléments}}}}'
    );
    assert.deepEqual(icuArguments(tree), new Set(['n', 'genre']));
    assert.deepEqual(
        icuPluralCases(tree),
        new Map([['n', new Set(['=0', 'one', 'many', 'other'])]])
    );
    assert.deepEqual(
        icuArguments(parseIcuMessage('{a} {n, plural, one {{b}} other {{c}}}')),
        new Set(['a', 'n', 'b', 'c'])
    );
});

test('nomme chaque refus du sous-ensemble commun', () => {
    for (const [source, refusal] of [
        ['#', 'ICU_POUND'],
        ['{n, plural, offset:1 other {x}}', 'ICU_OFFSET'],
        ['{n, selectordinal, other {x}}', 'ICU_SELECTORDINAL'],
        ['{n, number}', 'ICU_FORMAT'],
        ['{d, date}', 'ICU_FORMAT'],
        ['{d, time}', 'ICU_FORMAT'],
        ['<b>x</b>', 'ICU_MARKUP'],
        ["'{'", 'ICU_ESCAPE'],
        ['{n, plural, one {x}}', 'ICU_MISSING_OTHER'],
        ['{g, select, f {x}}', 'ICU_MISSING_OTHER'],
        ['{n, plural, invalid {x} other {y}}', 'ICU_PLURAL_CATEGORY'],
        ['{n, plural, =01 {a} =1 {b} other {c}}', 'ICU_DUPLICATE_CASE'],
        ['{n', 'ICU_SYNTAX'],
        ['un}', 'ICU_SYNTAX'],
    ])
        assert.throws(
            () => parseIcuMessage(source),
            new RegExp('^Error: ' + refusal + ' '),
            source
        );
});

test('refuse les amorces de balisage imbriquées, contrôles et marques bidi', () => {
    for (const tag of ['<h1 ', '</', '<!', '<?'])
        assert.throws(
            () =>
                parseIcuMessage(
                    '{n, plural, other {' + tag + '{v, select, other {x}}}}'
                ),
            /ICU_MARKUP/
        );
    for (const control of [
        '\0',
        '\t',
        '\r',
        '\u007f',
        '\u0085',
        '\u061c',
        '\u200f',
        '\u202e',
        '\u2066',
        '\u2069',
    ])
        assert.throws(
            () => parseIcuMessage('Prix ' + control + '10'),
            /ICU_CONTROL 5/
        );
    assert.doesNotThrow(() => parseIcuMessage('a < b\nc > d'));
});
