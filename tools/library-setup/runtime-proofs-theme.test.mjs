import assert from 'node:assert/strict';
import test from 'node:test';
import { assertBrowserTheme } from './runtime-oracles/material-tailwind-browser.mjs';

const mode = (name) => ({
    primary: name + '-primary',
    material: name + '-primary',
    tailwind: name + '-primary',
    focus: name + '-focus',
    materialFocus: name + '-focus',
    inverse: name + '-inverse',
    snackFocus: name + '-inverse',
    matches: true,
    outlineColor: name + '-focus',
    outlineStyle: 'solid',
    outlineWidth: '3px',
    outlineOffset: '2px',
});

test('la sonde juge le focus de la coque et la famille inverse dans les deux schémas', () => {
    const modes = { light: mode('light'), dark: mode('dark') };
    assert.doesNotThrow(() => assertBrowserTheme(modes));
    for (const delta of [
        { snackFocus: modes.dark.focus },
        { matches: false },
        { outlineStyle: 'none' },
        { outlineWidth: '2px' },
        { material: modes.light.material },
    ])
        assert.throws(() =>
            assertBrowserTheme({ ...modes, dark: { ...modes.dark, ...delta } })
        );
    assert.throws(
        () => assertBrowserTheme({ ...modes, dark: modes.light }),
        /ne change pas/
    );
});
