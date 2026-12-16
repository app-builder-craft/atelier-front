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
    assert.doesNotThrow(() => assertBrowserTheme(modes, { shellFocus: true }));
    for (const delta of [
        { snackFocus: modes.dark.focus },
        { matches: false },
        { outlineStyle: 'none' },
        { outlineWidth: '2px' },
        { material: modes.light.material },
    ])
        assert.throws(() =>
            assertBrowserTheme(
                { ...modes, dark: { ...modes.dark, ...delta } },
                { shellFocus: true }
            )
        );
    assert.throws(
        () => assertBrowserTheme({ ...modes, dark: modes.light }),
        /ne change pas/
    );
});

test('la qualification Material juge son propre anneau sans exiger le contour de la coque fraîche', () => {
    const light = { ...mode('light'), matches: false, outlineStyle: 'none' };
    const modes = { light, dark: mode('dark') };
    assert.doesNotThrow(() => assertBrowserTheme(modes));
    assert.throws(
        () => assertBrowserTheme(modes, { shellFocus: true }),
        /contour du focus/
    );
    assert.throws(
        () =>
            assertBrowserTheme({
                ...modes,
                light: { ...light, snackFocus: light.focus },
            }),
        /indicateur de focus/
    );
});
