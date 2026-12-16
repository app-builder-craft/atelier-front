import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readDesignTokens } from './core/design-tokens.mjs';
import {
    assertThemeRoleCoverage,
    deriveThemePairs,
    THEME_COLOR_ROLES,
    THEME_CONTRAST_PAIRS,
    THEME_FOCUS_ROLES,
    THEME_ROLE_USAGE,
    themeContrastErrors,
} from './core/theme-model.mjs';

function theme(directory) {
    const bytes = (file) => readFileSync(new URL(file, directory));
    const { theme: result, errors } = readDesignTokens({
        resolver: bytes('theme.resolver.json'),
        base: bytes('base.tokens.json'),
        light: bytes('light.tokens.json'),
        dark: bytes('dark.tokens.json'),
    });
    assert.deepEqual(errors, []);
    return result;
}

test('les trois chartes passent et les bancs diffèrent pour chaque famille', () => {
    theme(
        new URL(
            '../../conventions/presentation/reference-theme/',
            import.meta.url
        )
    );
    const a = theme(
        new URL('./test-support/themes/observatory/', import.meta.url)
    );
    const b = theme(
        new URL('./test-support/themes/equipment-hire/', import.meta.url)
    );
    for (const role of [
        'primary',
        'primary-fixed',
        'surface',
        'on-surface',
        'inverse-surface',
        'outline',
        'surface-tint',
        'focus',
    ])
        assert.notEqual(
            a.colors.light[role].hex,
            b.colors.light[role].hex,
            role
        );
});

test('les usages couvrent le modèle et dédupliquent au seuil le plus fort', () => {
    assert.deepEqual(THEME_CONTRAST_PAIRS, deriveThemePairs(THEME_ROLE_USAGE));
    const pairs = deriveThemePairs([
        {
            id: 'A',
            minimum: 4.5,
            criteria: ['1.4.3'],
            pairs: [['primary', 'surface']],
        },
        {
            id: 'B',
            minimum: 3,
            criteria: ['1.4.11'],
            pairs: [['primary', 'surface']],
        },
    ]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].minimum, 4.5);
    assert.deepEqual(pairs[0].rules, ['A', 'B']);
    assert.throws(
        () =>
            assertThemeRoleCoverage(
                [...THEME_COLOR_ROLES, 'extra'],
                THEME_CONTRAST_PAIRS,
                THEME_FOCUS_ROLES
            ),
        /THEME_UNUSED_ROLE extra/
    );
    assert.throws(
        () =>
            assertThemeRoleCoverage(THEME_COLOR_ROLES, THEME_CONTRAST_PAIRS, {
                SURFACES: 'focus',
            }),
        /THEME_FOCUS_FAMILY INVERSE/
    );
});

test('les couleurs insuffisantes sont toutes signalées, dans les deux modes', () => {
    const cases = [
        ['on-primary-fixed', 'primary-fixed-dim', 'dark', 'U2'],
        ['primary', 'background', 'light', 'U4'],
        ['success', 'surface', 'dark', 'U4'],
        ['warning', 'surface-container-low', 'light', 'U4'],
        ['on-surface', 'surface-variant', 'light', 'U3'],
        ['outline', 'background', 'light', 'U6'],
        ['outline', 'background', 'dark', 'U6'],
        ['on-primary', 'primary', 'dark', 'U1'],
        ['on-primary', 'primary', 'light', 'U1'],
        ['inverse-primary', 'inverse-surface', 'dark', 'U5'],
        ['focus', 'surface', 'dark', 'U7'],
    ];
    for (const [foreground, background, mode, rule] of cases) {
        const colors = { light: {}, dark: {} };
        const [below, above] = ['U6', 'U7'].includes(rule)
            ? ['#b178ff', '#ff28ff']
            : ['#d33980', '#ec0640'];
        colors[mode][background] = { hex: '#ffffff' };
        colors[mode][foreground] = { hex: below, components: [0, 0, 0] };
        const message = `${rule} ${foreground} sur ${background} (${mode})`;
        const errors = themeContrastErrors(colors);
        assert.equal(errors.length, 1, message);
        assert.ok(
            errors[0].includes(`${foreground} sur ${background} (${mode})`),
            message
        );
        assert.match(errors[0], new RegExp(rule), message);
        colors[mode][foreground] = { hex: above };
        assert.deepEqual(themeContrastErrors(colors), [], message);
    }
    const colors = {
        light: {},
        dark: {
            focus: { hex: '#005fcc' },
            surface: { hex: '#1e1e1e' },
        },
    };
    assert.match(
        themeContrastErrors(colors).join('\n'),
        /focus sur surface .*U7/
    );
});
