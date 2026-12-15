import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LOGO_MAX_BYTES, themeLogoErrors } from './core/theme-logo.mjs';

const svg = (content) =>
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
    content +
    '</svg>';
const logo = readFileSync(
    new URL('./test-support/themes/logo/logo.svg', import.meta.url)
);
test('logo statique admis et plafond vérifié sur les octets', () => {
    assert.deepEqual(themeLogoErrors(logo, logo), []);
    const empty = svg('<!-- -->');
    const at = (size) => svg('<!-- ' + 'x'.repeat(size - empty.length) + '-->');
    assert.deepEqual(themeLogoErrors(at(32768)), []);
    assert.deepEqual(themeLogoErrors(at(32769)), ['THEME_LOGO_TOO_LARGE']);
    assert.equal(LOGO_MAX_BYTES, 32768);
});

test('logo : refuse chaque forme active, distante ou malformée', () => {
    for (const [source, expected] of [
        [svg('<script/>'), 'ACTIVE_CONTENT'],
        [svg('<g onload="x"/>'), 'ACTIVE_CONTENT'],
        [svg('<foreignObject/>'), 'ACTIVE_CONTENT'],
        [svg('<a/>'), 'ACTIVE_CONTENT'],
        [
            svg(
                '<use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="https://example.invalid/image.svg"/>'
            ),
            'EXTERNAL_REFERENCE',
        ],
        [
            svg(
                '<style>g{fill:url(https://example.invalid/image.svg)}</style>'
            ),
            'EXTERNAL_REFERENCE',
        ],
        [svg('<style>@import "remote.css";</style>'), 'EXTERNAL_REFERENCE'],
        [svg('<image href="data:image/png,abc"/>'), 'EXTERNAL_REFERENCE'],
        ['<!DOCTYPE svg [<!ENTITY a "texte">]>' + svg(''), 'DOCTYPE'],
        ['<?paint directive?>' + svg(''), 'DOCTYPE'],
        [
            '<path xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>',
            'NOT_SVG',
        ],
        [
            svg('<style>g{fill:url(data:image/png,abc)}</style>'),
            'EXTERNAL_REFERENCE',
        ],
        ['<html/>', 'NOT_SVG'],
        ['<svg xmlns="http://www.w3.org/2000/svg"/>', 'NOT_SVG'],
        ...['animate', 'set', 'animateMotion', 'animateTransform'].map(
            (name) => [svg('<' + name + '/>'), 'ANIMATION']
        ),
    ])
        assert.ok(
            themeLogoErrors(source).includes('THEME_LOGO_' + expected),
            source
        );
    assert.deepEqual(themeLogoErrors(undefined, logo), [
        'THEME_LOGO_DARK_WITHOUT_LIGHT',
    ]);
    assert.deepEqual(
        themeLogoErrors(svg('<path id="a"/><use href="#a"/>')),
        []
    );
});

test('logo statique : aucune feuille de style ni attribut style', () => {
    for (const content of [
        '<style/>',
        '<style>@\\69mport "https://example.invalid/t.css";</style>',
        '<style>rect{background:image-set("https://example.invalid/t.png" 1x)}</style>',
        '<style>@keyframes k{to{opacity:0}}</style>',
        '<rect style="opacity:1"/>',
        `<rect style="background:image-set('https://example.invalid/t.png' 1x)"/>`,
    ])
        assert.ok(
            themeLogoErrors(svg(content)).includes('THEME_LOGO_ACTIVE_CONTENT'),
            content
        );
    assert.deepEqual(themeLogoErrors(svg('<rect fill="url(#gradient)"/>')), []);
});

test('logo : les fonctions image des attributs de présentation sont refusées', () => {
    for (const name of [
        'image-set',
        '-webkit-image-set',
        'IMAGE-SET',
        'image-\\73 et',
        'image',
        'cross-fade',
        '-webkit-cross-fade',
        'element',
        'src',
        'url',
        'u\\72l',
    ]) {
        const value = name + "('https://example.invalid/t.png')";
        assert.deepEqual(
            themeLogoErrors(svg(`<rect mask="${value}"/>`)),
            ['THEME_LOGO_EXTERNAL_REFERENCE'],
            name
        );
    }
    assert.deepEqual(
        themeLogoErrors(
            svg(`<rect fill="var(--paint, image-set('a.png' 1x))"/>`)
        ),
        ['THEME_LOGO_EXTERNAL_REFERENCE']
    );
    assert.deepEqual(
        themeLogoErrors(
            svg(
                '<g transform="translate(2 3)"><rect mask="url(#mask)" fill="rgb(1 2 3)"/></g>'
            )
        ),
        []
    );
});
