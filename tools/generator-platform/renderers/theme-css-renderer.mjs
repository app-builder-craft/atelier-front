import { compactMedia, compactSelector } from './spacing.mjs';
import { THEME_COLOR_ROLES, THEME_FOCUS_ROLES } from '../core/theme-model.mjs';
import { FRAME_CONTENT_ID, THEME_CSS_PREFIX } from '../core/socle-names.mjs';

const variable = (key) => THEME_CSS_PREFIX + key.replaceAll('.', '-');
const dim = ({ value, unit }) => value + unit;
const font = (family) =>
    family
        .map((name, index) =>
            index === family.length - 1 ? name : JSON.stringify(name)
        )
        .join(', ');
const shade = ({ components, alpha }) =>
    `rgb(${components.map((n) => Math.round(n * 255)).join(' ')} / ${alpha})`;
const shadow = (layers) =>
    layers
        .map((layer) =>
            [
                ...(layer.inset ? ['inset'] : []),
                ...['offsetX', 'offsetY', 'blur', 'spread'].map((key) =>
                    dim(layer[key])
                ),
                shade(layer.color),
            ].join(' ')
        )
        .join(', ');

function typography(key, value) {
    const fields = {
        size: dim(value.fontSize),
        'line-height': value.lineHeight,
        'letter-spacing': dim(value.letterSpacing),
        weight: value.fontWeight,
        'font-family': font(value.fontFamily),
    };
    return [
        ...Object.entries(fields).map(([suffix, part]) => [
            variable(key + '-' + suffix),
            part,
        ]),
        [
            variable(key),
            `${fields.weight} ${fields.size}/${fields['line-height']} ${fields['font-family']}`,
        ],
    ];
}

export function renderThemeCss(theme) {
    const properties = [['color-scheme', 'light dark']];
    const literals = new Set();
    for (const role of THEME_COLOR_ROLES) {
        const light = theme.colors.light[role].hex;
        const dark = theme.colors.dark[role].hex;
        literals.add(light).add(dark);
        properties.push([
            variable('color.' + role),
            `light-dark(${light}, ${dark})`,
        ]);
    }
    for (const [key, value] of Object.entries(theme.base)) {
        const family = key.split('.')[0];
        if (family === 'typography') properties.push(...typography(key, value));
        else {
            const css =
                family === 'font-family'
                    ? font(value)
                    : family === 'font-weight'
                      ? value
                      : family === 'elevation'
                        ? shadow(value)
                        : dim(value);
            if (family === 'elevation')
                for (const layer of value) literals.add(shade(layer.color));
            properties.push([variable(key), css]);
        }
    }
    properties.push([variable('control-height'), '44px']);
    const css = `:root {
${properties.map(([key, value]) => `    ${key}: ${value};`).join('\n')}
}

@media ${compactMedia} {
    ${compactSelector} {
        ${variable('spacing.base')}: calc(${dim(theme.base['spacing.base'])} * 0.75);
        ${variable('control-height')}: 34px;
    }
}

body {
    background: var(${variable('color.background')});
    color: var(${variable('color.on-background')});
    font-family: var(${variable('font-family.plain')});
    font-size: var(${variable('typography.body-medium-size')});
}

:focus-visible {
    outline: 3px solid var(${variable('color.' + THEME_FOCUS_ROLES.SURFACES)});
    outline-offset: 2px;
}

[data-socle-focus="inverse"]:focus-visible {
    outline-color: var(${variable('color.' + THEME_FOCUS_ROLES.INVERSE)});
}

main#${FRAME_CONTENT_ID}[tabindex="-1"]:focus-visible {
    outline: none;
}
`;
    return { css, literalColors: [...literals] };
}
