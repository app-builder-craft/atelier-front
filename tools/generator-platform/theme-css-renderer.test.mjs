import assert from 'node:assert/strict';
import test from 'node:test';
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
