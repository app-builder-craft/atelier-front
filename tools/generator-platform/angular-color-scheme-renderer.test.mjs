import assert from 'node:assert/strict';
import test from 'node:test';
import { renderAngularColorScheme } from './renderers/angular-color-scheme-renderer.mjs';

test('Angular initialise les signaux et réserve l’écriture à setPreference', () => {
    const source = renderAngularColorScheme();
    for (const signal of [
        /providedIn: 'root'/,
        /provideAppInitializer/,
        /computed<ResolvedColorScheme>/,
        /effect\(/,
        /matchMedia\('\(prefers-color-scheme: dark\)'\)/,
        /themeColor\('surface'\)/,
        /localStorage\.removeItem\(preferenceKey\)/,
        /const preferenceKey = 'socle-color-scheme-v1'/,
    ])
        assert.match(source, signal);
    assert.doesNotMatch(
        source.slice(0, source.indexOf('setPreference(')),
        /localStorage\.setItem/
    );
    assert.equal(source.match(/localStorage\.setItem/g).length, 1);
    assert.doesNotMatch(source, /export class ThemePreferences/);
});
