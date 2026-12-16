import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    readDesignTokens,
    themeResolverErrors,
} from './core/design-tokens.mjs';

function input() {
    const root = '../../conventions/presentation/reference-theme/';
    return Object.fromEntries(
        Object.entries({
            resolver: 'theme.resolver.json',
            base: 'base.tokens.json',
            light: 'light.tokens.json',
            dark: 'dark.tokens.json',
        }).map(([mode, name]) => [
            mode,
            JSON.parse(readFileSync(new URL(root + name, import.meta.url))),
        ])
    );
}
const serialize = (values) =>
    Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
            key,
            JSON.stringify(value),
        ])
    );

test('résolveur fermé : sources voisines et deux contextes explicites', () => {
    for (const mutate of [
        (r) => {
            r.version = '2';
        },
        (r) => {
            r.sets.base.sources = ['base.tokens.json'];
        },
        (r) => {
            r.sets.base.sources[0].$ref =
                'https://example.invalid/base.tokens.json';
        },
        (r) => {
            r.modifiers.mode.contexts.extra = [];
        },
        (r) => {
            delete r.modifiers.mode.default;
        },
        (r) => {
            r.modifiers.mode.context = r.modifiers.mode.contexts;
        },
        (r) => {
            r.resolutionOrder.reverse();
        },
        (r) => {
            r.resolutionOrder[0] = '#/sets/base';
        },
    ]) {
        const { resolver } = input();
        mutate(resolver);
        assert.match(
            themeResolverErrors(JSON.stringify(resolver)).join('\n'),
            /THEME_RESOLVER_/
        );
    }
});

test('valide la charte, le rôle shadow opaque et ses couches translucides', () => {
    const result = readDesignTokens(serialize(input()));
    assert.deepEqual(result.errors, []);
    assert.ok(result.theme.colors.light.shadow.hex);
    assert.equal(result.theme.base['elevation.level1'][0].color.alpha, 0.05);
    assert.equal(result.theme.base['typography.body-medium'].fontWeight, 400);
});

test('refuse chaque forme de jeton fautive', () => {
    for (const [code, mutate] of [
        [
            'THEME_COLOR_ALPHA',
            (x) => {
                x.light.color.primary.$value.alpha = null;
            },
        ],
        [
            'THEME_DIMENSION',
            (x) => {
                x.base.spacing.base.$value.value = -1;
            },
        ],
        [
            'THEME_DIMENSION',
            (x) => {
                x.base.typography['body-medium'].$value.fontSize.value = -1;
            },
        ],
        [
            'THEME_LINE_HEIGHT',
            (x) => {
                x.base.typography['body-medium'].$value.lineHeight = -0.1;
            },
        ],
        [
            'THEME_INCOMPLETE',
            (x) => {
                delete x.dark.color.primary;
            },
        ],
        [
            'THEME_UNKNOWN_TOKEN',
            (x) => {
                x.light.color.other = x.light.color.primary;
            },
        ],
        [
            'THEME_MISPLACED_TOKEN',
            (x) => {
                x.base.color = { primary: x.light.color.primary };
            },
        ],
        [
            'THEME_DUPLICATE_TOKEN',
            (x) => {
                x.dark.spacing = x.base.spacing;
            },
        ],
        [
            'THEME_COLOR_HEX',
            (x) => {
                x.light.color.primary.$value.hex = '#ffffff';
            },
        ],
        [
            'THEME_COLOR_ALPHA',
            (x) => {
                x.light.color.primary.$value.alpha = 0.5;
            },
        ],
        [
            'THEME_DIMENSION',
            (x) => {
                x.base.spacing.base.$value.unit = 'em';
            },
        ],
        [
            'THEME_FONT_GENERIC',
            (x) => {
                x.base['font-family'].plain.$value = ['Inter'];
            },
        ],
        [
            'THEME_FONT_FAMILY',
            (x) => {
                x.base['font-family'].plain.$value = ['A;B', 'sans-serif'];
            },
        ],
        [
            'THEME_INVALID_KEY',
            (x) => {
                x.light.$ref = 'file';
            },
        ],
        [
            'THEME_INVALID_KEY',
            (x) => {
                x.base.spacing.$extends = 'file';
            },
        ],
        [
            'THEME_INVALID_TOKEN',
            (x) => {
                x.light.color.primary.$deprecated = true;
            },
        ],
        [
            'THEME_CIRCULAR_REFERENCE',
            (x) => {
                x.light.color.primary.$value = '{color.primary}';
            },
        ],
        [
            'THEME_REFERENCE_TYPE',
            (x) => {
                x.light.color.primary.$value = '{spacing.base}';
            },
        ],
        [
            'THEME_CROSS_MODE_REFERENCE',
            (x) => {
                delete x.dark.color.secondary;
                x.dark.color.primary.$value = '{color.secondary}';
            },
        ],
        [
            'THEME_SHADOW_OPAQUE',
            (x) => {
                x.base.elevation.level1.$value[0].color.alpha = 1;
            },
        ],
        [
            'THEME_SHADOW_NOT_NEUTRAL',
            (x) => {
                x.base.elevation.level1.$value[0].color.components = [1, 0, 0];
                x.base.elevation.level1.$value[0].color.hex = '#ff0000';
            },
        ],
    ]) {
        const values = input();
        mutate(values);
        const { errors, theme } = readDesignTokens(serialize(values));
        assert.ok(
            errors.some((error) => error.startsWith(code)),
            `${code}: ${errors.join('\n')}`
        );
        assert.equal(theme, null);
    }
});

test('dimensions et interligne acceptent zéro et les grandes valeurs finies', () => {
    for (const value of [0, Number.MAX_VALUE]) {
        const tokens = input();
        tokens.base.spacing.base.$value.value = value;
        tokens.base.typography['body-medium'].$value.lineHeight = value;
        delete tokens.light.color.primary.$value.alpha;
        assert.deepEqual(readDesignTokens(serialize(tokens)).errors, []);
    }
});
