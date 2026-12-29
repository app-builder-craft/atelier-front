import assert from 'node:assert/strict';
import test from 'node:test';
import { renderAngularColorScheme } from './renderers/angular-color-scheme-renderer.mjs';

test('Angular initialise les signaux et n’écrit que sur demande', () => {
    const source = renderAngularColorScheme();
    for (const signal of [
        /@Service\(\{ autoProvided: true \}\)\s+class ThemePreferences/,
        /readonly spacing = signal<Spacing>\(readSpacing\(\)\)/,
        /constructor\(\) \{\s+applySpacing\(this.spacing\(\)\)/,
        /save\(spacingKey, value\)/,
        /save\(preferenceKey, preference\)/,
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
