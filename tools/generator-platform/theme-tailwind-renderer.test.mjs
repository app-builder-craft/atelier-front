import assert from 'node:assert/strict';
import test from 'node:test';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';

import {
    renderThemeTailwind,
    tailwindThemeErrors,
} from './renderers/theme-tailwind-renderer.mjs';

test('Tailwind compile les utilitaires de charte et écarte les valeurs par défaut', async () => {
    const refused = [
        'bg-red-500',
        'bg-white',
        'text-xl',
        'rounded-lg',
        'shadow-md',
        'font-sans',
        'font-semibold',
        'tracking-wide',
        'leading-tight',
        'text-shadow-sm',
    ];
    const candidates = [
        'bg-primary',
        'gap-3',
        'text-body-medium',
        'font-bold',
        ...refused,
    ];
    const source = `@import "tailwindcss" source(none);
@source inline("${candidates.join(' ')}");
${renderThemeTailwind()}`;
    const { css } = await postcss([tailwind({ optimize: false })]).process(
        source,
        {
            from: 'tools/generator-platform/theme-tailwind-test.css',
        }
    );
    assert.match(
        css,
        /\.bg-primary\s*\{\s*background-color: var\(--socle-color-primary\)/
    );
    assert.match(
        css,
        /\.font-bold\s*\{[^}]*font-weight: var\(--socle-font-weight-bold\)/
    );
    assert.match(
        css,
        /\.gap-3\s*\{\s*gap: calc\(var\(--socle-spacing-base\) \* 3\);/
    );
    const body = /\.text-body-medium\s*\{([^}]+)\}/.exec(css)?.[1];
    assert.ok(body, css);
    for (const [property, token] of [
        ['font-size', 'size'],
        ['line-height', 'line-height'],
        ['letter-spacing', 'letter-spacing'],
        ['font-weight', 'weight'],
    ])
        assert.ok(
            body
                .split(';')
                .some(
                    (line) =>
                        line.trimStart().startsWith(property + ':') &&
                        line.includes(
                            `var(--socle-typography-body-medium-${token})`
                        )
                ),
            body
        );
    for (const name of refused) assert.ok(!css.includes('.' + name), name);
});

test('la feuille Tailwind admet uniquement des remises et des variables de charte', () => {
    assert.deepEqual(tailwindThemeErrors(renderThemeTailwind()), []);
    for (const declaration of [
        '--color-primary: #fff;',
        '--color-primary: red;',
        '--color-primary: var(--autre);',
        '--color-primary: var(--socle-color-primary, #f00);',
        '--color-*: #f00;',
    ])
        assert.ok(
            tailwindThemeErrors('@theme inline {' + declaration + '}').length,
            declaration
        );
});
