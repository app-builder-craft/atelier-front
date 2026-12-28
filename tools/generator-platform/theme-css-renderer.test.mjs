import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { themeZone } from './renderers/shell-theme-wiring.mjs';
import { SOCLE_THEME_DIR } from './core/socle-names.mjs';
import { readReferenceTheme } from './core/application-theme.mjs';
import { THEME_COLOR_ROLES } from './core/theme-model.mjs';
import { renderThemeMaterial } from './renderers/theme-material-renderer.mjs';
import { renderThemeTailwind } from './renderers/theme-tailwind-renderer.mjs';
import { renderThemeCss } from './renderers/theme-css-renderer.mjs';

test('les rôles sont tous rendus dans les deux schémas et la base est typée', () => {
    const theme = readReferenceTheme();
    const { css } = renderThemeCss(theme);
    for (const role of THEME_COLOR_ROLES)
        assert.ok(
            css.includes(
                `--socle-color-${role}: light-dark(${theme.colors.light[role].hex}, ${theme.colors.dark[role].hex})`
            ),
            role
        );
    for (const key of [
        '--socle-font-family-plain',
        '--socle-font-weight-bold',
        '--socle-typography-body-medium-size',
        '--socle-shape-corner-small',
        '--socle-elevation-level1',
        '--socle-spacing-base',
    ])
        assert.ok(css.includes(key + ':'), key);
    assert.match(
        css,
        /outline: 3px solid var\(--socle-color-focus\);\s+outline-offset: 2px;/
    );
});

test('le mode compact suit la base du produit, avec le même seuil pour Material et les espaces Tailwind', () => {
    const theme = readReferenceTheme();
    const base = { ...theme.base, 'spacing.base': { value: 0.5, unit: 'rem' } };
    const { css } = renderThemeCss({ ...theme, base });
    const compact =
        '@media (min-width: 48rem) and (pointer: fine) {\n    html[data-socle-spacing="compact"] {';
    const [normal, reduced] = css.split(compact);
    assert.match(normal, /--socle-control-height: 44px;/);
    assert.match(normal, /--socle-spacing-base: 0.5rem;/);
    assert.match(reduced, /--socle-spacing-base: calc\(0.5rem \* 0.75\);/);
    assert.match(reduced, /--socle-control-height: 34px;/);
    const [standard, dense] = renderThemeMaterial().split(compact);
    assert.match(standard, /density: 0/);
    assert.match(
        dense,
        /mat\.all-component-densities\(mat\.define-density\(\(scale: -2\)\)\)/
    );
    assert.match(
        renderThemeTailwind(),
        /--spacing: var\(--socle-spacing-base\);/
    );
});

const referenceTheme = readReferenceTheme();

function referenceRgb(role) {
    const hex = referenceTheme.colors.light[role].hex;
    const channels = [1, 3, 5].map((start) =>
        Number.parseInt(hex.slice(start, start + 2), 16)
    );
    return `rgb(${channels.join(', ')})`;
}

for (const profile of ['angular-pwa', 'react-spa']) {
    const css = themeZone(profile, referenceTheme)[
        SOCLE_THEME_DIR + '/theme.css'
    ];
    function focusedStyle(markup) {
        const { window } = new JSDOM(`<style>${css}</style>${markup}`);
        const target = window.document.body.firstElementChild;
        target.focus();
        assert.ok(target.matches(':focus-visible'));
        return window.getComputedStyle(target);
    }

    test(`${profile} : seul le contenu du cadre perd le contour à l’arrivée`, () => {
        assert.equal(
            focusedStyle('<main id="app-main" tabindex="-1"></main>')
                .outlineStyle,
            'none'
        );
        for (const control of [
            '<input>',
            '<button tabindex="-1"></button>',
            '<a href="#">Lien</a>',
        ]) {
            const style = focusedStyle(control);
            assert.equal(style.outlineStyle, 'solid');
            assert.equal(style.outlineWidth, '3px');
            assert.equal(style.outlineColor, referenceRgb('focus'));
            assert.equal(style.outlineOffset, '2px');
        }
    });

    test(`${profile} : le contrôle sur fond inverse reçoit la couleur inverse`, () => {
        const style = focusedStyle(
            '<button data-socle-focus="inverse"></button>'
        );
        assert.equal(style.outlineColor, referenceRgb('inverse-primary'));
        assert.equal(style.outlineOffset, '2px');
    });
}
