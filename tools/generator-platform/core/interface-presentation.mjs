import { lexer } from 'css-tree';
import { readColorGrammar } from './css-color-guard.mjs';
import {
    THEME_BASE_TYPES,
    THEME_FOCUS_ROLES,
    THEME_ROLE_USAGE,
} from './theme-model.mjs';

// CSS Tree. Une propriété peut référencer une autre propriété ou un type.
const properties = Object.keys(lexer.properties)
    .sort()
    .map((name) => [name, readColorGrammar(name, true)]);
export const COLOR_PROPERTIES = properties
    .filter(([, graph]) => graph.types.has('color'))
    .map(([name]) => name);
const fontProperties = properties
    .filter(([, graph]) =>
        [
            'font-family',
            'font-size',
            'font-weight',
            'line-height',
            'letter-spacing',
        ].some((name) => graph.properties.has(name))
    )
    .map(([name]) => name);

// HTML Living Standard §15 Rendering, relevé du 22 novembre 2026.
const background = ['bgcolor', 'background'];
export const legacyAttributes = {
    body: ['text', 'link', 'vlink', 'alink', ...background],
    table: [...background, 'bordercolor'],
    ...Object.fromEntries(
        ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'].map((name) => [
            name,
            background,
        ])
    ),
    marquee: ['bgcolor'],
    font: ['color'],
    hr: ['color'],
};
export function presentation(usage = THEME_ROLE_USAGE) {
    return {
        roles: [
            ...new Set([
                ...usage.flatMap(({ pairs }) => pairs.flat()),
                ...Object.values(THEME_FOCUS_ROLES),
            ]),
        ].sort(),
        tokens: Object.keys(THEME_BASE_TYPES),
        colorProperties: COLOR_PROPERTIES,
        fontProperties,
        legacyAttributes,
    };
}
