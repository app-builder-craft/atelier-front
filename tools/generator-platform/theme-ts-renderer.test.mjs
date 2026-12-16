import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { readReferenceTheme } from './core/application-theme.mjs';
import { renderThemeTs } from './renderers/theme-ts-renderer.mjs';

test('themeColor suit le schéma résolu et dérive son union des rôles du modèle', async () => {
    const theme = readReferenceTheme();
    const source = renderThemeTs(theme);
    assert.match(source, /type ThemeColorRole = keyof /);
    const js = ts.transpile(source, {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
    });
    const rendered = await import(
        'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
    );
    for (const mode of ['light', 'dark']) {
        rendered.applyColorScheme(mode);
        for (const [role, color] of Object.entries(theme.colors[mode]))
            assert.equal(rendered.themeColor(role), color.hex);
    }
});
