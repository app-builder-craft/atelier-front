import assert from 'node:assert/strict';
import test from 'node:test';
import { readReferenceTheme } from './core/application-theme.mjs';
import { THEME_COLOR_ROLES } from './core/theme-model.mjs';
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
