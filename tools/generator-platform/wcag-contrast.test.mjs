import assert from 'node:assert/strict';
import test from 'node:test';
import { THEME_ROLE_USAGE } from './core/theme-model.mjs';
import { contrastRatio } from './core/wcag-contrast.mjs';

test('WCAG : contrastes calculés sans arrondi, y compris près des seuils', () => {
    const minimum = (id) =>
        THEME_ROLE_USAGE.find((rule) => rule.id === id).minimum;
    for (const [color, rule, accepted] of [
        ['#d33980', 'U4', false],
        ['#ec0640', 'U4', true],
        ['#b178ff', 'U6', false],
        ['#ff28ff', 'U6', true],
        ['#767676', 'U4', true],
        ['#777777', 'U4', false],
        ['#005fcc', 'U7', true],
    ])
        assert.equal(
            contrastRatio(color, '#ffffff') >= minimum(rule),
            accepted,
            color
        );
    assert.equal(contrastRatio('#000000', '#ffffff'), 21);
    assert.equal(contrastRatio('#005fcc', '#005fcc'), 1);
    assert.ok(contrastRatio('#005fcc', '#1e1e1e') < minimum('U7'));
});
