import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPrerequisites } from './core/interface-rules.mjs';
import {
    scopedFilter,
    workshop,
    current,
    declaration,
    verdict,
    warning,
} from './test-support/m7-compiled-probes.mjs';

const offset = '--tw-ring-offset-color';
const internal = '*, ::before, ::after, ::backdrop';
const author = '[--tw-ring-offset-color:#fff]';
const safe = 'ring-2 shadow-level1 text-body-medium';
const hex = ['color-no-hex', 'Remplacer le code hexadécimal par son rôle.'];
const named = ['color-named', 'Utiliser le rôle de texte adapté.'];
const allowed = 'declaration-property-value-allowed-list';
const forbidden = 'declaration-property-value-disallowed-list';
const selector = (token) =>
    '.' + token.replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c);

// Exactement les mêmes nom et valeur que dans les initialisations Tailwind.
function ring(sheet) {
    const decls = [];
    sheet.walkDecls(offset, (decl) => {
        if (decl.parent.selector === internal && decl.value === '#fff')
            decls.push(decl);
    });
    return decls;
}

function healthy(rows, page) {
    const { row, sheet, raw } = current(rows, page);
    const initial = [];
    raw.walkAtRules('property', (rule) => {
        if (rule.params === offset)
            rule.walkDecls('initial-value', (d) => {
                initial.push(d.value);
            });
    });
    assert.deepEqual(initial, ['#fff']);
    sheet.walkAtRules('property', (rule) => {
        if (rule.params === offset)
            rule.walkDecls('initial-value', () =>
                assert.fail('initialisation conservée')
            );
    });
    assert.equal(ring(raw).length, 1);
    assert.equal(ring(sheet).length, 0);
    assert.match(
        declaration(sheet, '.ring-2', '--tw-ring-shadow').value,
        /2px/
    );
    assert.equal(
        declaration(sheet, '.shadow-level1', '--tw-shadow').value,
        'var(--socle-elevation-level1)'
    );
    assert.equal(
        declaration(sheet, '.text-body-medium', 'font-size').value,
        'var(--socle-typography-body-medium-size)'
    );
    verdict(row);
    return row.before;
}

function preserved(rows, page, token, property, value, diagnostics) {
    const { row, sheet, raw } = current(rows, page);
    const target = selector(token);
    const first = declaration(raw, target, property);
    assert.equal(first.value, value);
    const actual = declaration(sheet, target, property);
    assert.equal(actual.value, value);
    verdict(
        row,
        diagnostics.map((args) => warning(actual, ...args))
    );
}

const cases = [
    [author, offset, '#fff', [['#fff', ...hex]]],
    ['bg-[#f00]', 'background-color', '#f00', [['#f00', ...hex]]],
    [
        'text-[13px]',
        'font-size',
        '13px',
        [['13px', allowed, 'Utiliser l’échelle typographique.']],
    ],
    [
        'rounded-[3px]',
        'border-radius',
        '3px',
        [['3px', allowed, 'Choisir un angle du thème.']],
    ],
    [
        'font-[Arial]',
        'font-family',
        'Arial',
        [['Arial', allowed, 'Choisir une famille publiée.']],
    ],
    ['[color:red]', 'color', 'red', [['red', ...named]]],
    [
        'shadow-[0_0_2px_red]',
        '--tw-shadow',
        '0 0 2px var(--tw-shadow-color, red)',
        [
            ['0 0 2px', allowed, 'Appliquer une élévation définie.'],
            ['red', ...named],
        ],
    ],
    ...['outline', 'outline-style', 'outline-width', 'outline-color'].map(
        (prop, i) => {
            const value = ['none', 'none', '0', 'transparent'][i];
            return [
                '[' + prop + ':' + value + ']',
                prop,
                value,
                [[value, forbidden, 'Laisser le contour au thème.']],
            ];
        }
    ),
];

for (const profile of ['angular-pwa', 'react-spa']) {
    test(
        'D5 — conservation des valeurs et mutations du banc ' + profile,
        { timeout: 900000 },
        async (t) => {
            await checkPrerequisites(5);
            const { observe, page, save } = await workshop(t, profile);
            const positive = async () => healthy(await observe(safe), page);
            await save(await positive());
            for (const entry of cases) {
                preserved(await observe(entry[0]), page, ...entry);
                t.diagnostic(profile + ' ' + entry[0] + ' refusé');
            }
            const dark = current(await observe('dark:bg-primary'), page);
            const media = [];
            dark.sheet.walkAtRules('media', (rule) => {
                if (rule.params === '(prefers-color-scheme: dark)')
                    media.push(rule);
            });
            assert.equal(media.length, 1);
            const [query] = media;
            const token = 'prefers-color-scheme';
            const { line, column } = query.positionBy({ word: token });
            const rule = 'media-feature-name-disallowed-list';
            verdict(dark.row, [
                {
                    rule,
                    line,
                    column,
                    text: 'Laisser le socle piloter le mode. (' + rule + ')',
                },
            ]);
            await positive();

            // Le faux succès du CLI doit être réel, et le lecteur doit le refuser
            // pour la bonne raison. Rejouer ensuite le cas sans mutation.
            for (const [edit, index] of [
                ['large', 0],
                ['concrete', 1],
            ]) {
                const entry = cases[index];
                const rows = await observe(entry[0], edit);
                verdict(rows[1]);
                assert.equal(
                    declaration(
                        current(rows, page).raw,
                        selector(entry[0]),
                        entry[1]
                    ).value,
                    entry[2]
                );
                assert.throws(
                    () => preserved(rows, page, ...entry),
                    /déclaration auteur absente/
                );
                preserved(await observe(entry[0]), page, ...entry);
            }
            const omitted = await observe(safe, 'omission');
            assert.equal(omitted.length, 1);
            assert.throws(
                () => healthy(omitted, page),
                /compilation de la page omise/
            );
            await positive();

            // Le CLI reçoit un fichier neuf, mais dont le contenu provient
            // du passage sain antérieur malgré une faute dans le nouvel arbre.
            const stale = await observe(author, 'ancienne');
            verdict(stale[1]);
            assert.equal(
                declaration(current(stale, page).raw, selector(author), offset)
                    .value,
                '#fff'
            );
            assert.throws(
                () => preserved(stale, page, ...cases[0]),
                /déclaration auteur absente/
            );
            preserved(await observe(author), page, ...cases[0]);

            const outside = await observe(safe, 'externe');
            verdict(outside[1]);
            assert.throws(() => healthy(outside, page), /source extérieure/);
            await positive();
            await assert.rejects(observe('block', 'après'), (error) => {
                assert.equal(error.code, 1);
                assert.match(
                    error.stderr,
                    /Error: INTERFACE_STYLE_STALE src\/pages\/auteur/
                );
                return true;
            });
            const restored = current(await observe('block'), page);
            assert.equal(
                declaration(restored.sheet, '.block', 'display').value,
                'block'
            );
            verdict(restored.row);
        }
    );
}

test('D5 — frontière synthétique du repli properties/supports', scopedFilter);
