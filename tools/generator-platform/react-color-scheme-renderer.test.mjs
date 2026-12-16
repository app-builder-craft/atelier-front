import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { renderReactColorScheme } from './renderers/react-color-scheme-renderer.mjs';

test('React : le magasin écoute les changements et n’écrit que sur demande', async () => {
    const source = renderReactColorScheme();
    const updates = [];
    let listener;
    const prefs = new Map([['socle-color-scheme-v1', 'inconnu']]);
    const document = {
        documentElement: { style: {} },
        querySelector: (selector) => {
            assert.equal(selector, 'meta[name="theme-color"]');
            return {
                setAttribute: (_, value) => updates.push(value),
            };
        },
    };
    const themeColor = (role) => {
        assert.equal(role, 'surface');
        return updates.length;
    };
    const window = {
        matchMedia: () => ({
            matches: false,
            addEventListener: (_, cb) => {
                listener = cb;
            },
        }),
    };
    let writes = 0;
    const localStorage = {
        getItem: (key) => prefs.get(key) ?? null,
        removeItem: (key) => prefs.delete(key),
        setItem: (key, value) => {
            writes++;
            prefs.set(key, value);
        },
    };
    const exports = {};
    const compiled = ts.transpile(source.replace(/^import .*\n/gm, ''), {
        module: ts.ModuleKind.CommonJS,
    });
    const useSyncExternalStore = (_, get) => get();
    // Le code rendu est du texte fixe. Le contexte isole les interfaces du navigateur.
    const evaluate = new Function(
        'window',
        'document',
        'localStorage',
        'exports',
        'useSyncExternalStore',
        'applyColorScheme',
        'themeColor',
        compiled
    );
    evaluate(
        window,
        document,
        localStorage,
        exports,
        useSyncExternalStore,
        () => undefined,
        themeColor
    );
    exports.initializeColorScheme();
    assert.equal(prefs.size, 0);
    listener();
    assert.equal(writes, 0);
    assert.equal(updates.length, 2);
    exports.setPreference('dark');
    assert.equal(writes, 1);
    assert.equal(exports.useColorScheme(), 'dark');
    assert.equal(document.documentElement.style.colorScheme, 'dark');
});
