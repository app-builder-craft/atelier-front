import assert from 'node:assert/strict';
import test from 'node:test';
import { libraryThemeDir } from './library-theme-dir.mjs';
import { REFERENCE_THEME_DIR } from './qualified-adapters.mjs';

test('T3 : seule la bibliothèque interne utilise la charte de référence', () => {
    assert.equal(libraryThemeDir(), REFERENCE_THEME_DIR);
    assert.equal(libraryThemeDir('internal'), REFERENCE_THEME_DIR);
    for (const mode of ['external', 'unknown']) {
        assert.throws(() => libraryThemeDir(mode), {
            message: 'EXTERNAL_LIBRARY_THEME_PENDING',
        });
    }
});
