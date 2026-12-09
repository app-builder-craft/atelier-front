import assert from 'node:assert/strict';
import test from 'node:test';
import { contrastRatio } from './core/wcag-contrast.mjs';

test('WCAG : contrastes calculés sans arrondi, y compris près des seuils', () => {
    for (const [color, threshold, accepted] of [
        ['#d33980', 4.5, false],
        ['#ec0640', 4.5, true],
        ['#b178ff', 3, false],
        ['#ff28ff', 3, true],
        ['#767676', 4.5, true],
        ['#777777', 4.5, false],
        ['#005fcc', 3, true],
    ])
        assert.equal(
            contrastRatio(color, '#ffffff') >= threshold,
            accepted,
            color
        );
    assert.equal(contrastRatio('#000000', '#ffffff'), 21);
    assert.equal(contrastRatio('#005fcc', '#005fcc'), 1);
    assert.ok(contrastRatio('#005fcc', '#1e1e1e') < 3);
});
