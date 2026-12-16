import { THEME_BASE_TYPES, THEME_COLOR_ROLES } from '../core/theme-model.mjs';

const properties = [
    'color',
    'font',
    'font-weight',
    'text',
    'tracking',
    'leading',
    'radius',
    'shadow',
    'inset-shadow',
    'drop-shadow',
    'text-shadow',
];

export function renderThemeTailwind() {
    const entries = new Map(properties.map((name) => [name + '-*', 'initial']));
    const bind = (key, token) => entries.set(key, `var(--socle-${token})`);
    for (const role of THEME_COLOR_ROLES)
        bind('color-' + role, 'color-' + role);
    for (const key of Object.keys(THEME_BASE_TYPES)) {
        const [family, name] = key.split('.');
        if (family === 'font-family') bind('font-' + name, family + '-' + name);
        if (family === 'font-weight')
            bind(family + '-' + name, family + '-' + name);
        if (family === 'shape')
            bind('radius-' + name.replace(/^corner-/, ''), family + '-' + name);
        if (family === 'elevation') bind('shadow-' + name, family + '-' + name);
        if (family === 'typography') {
            for (const [utility, token] of [
                ['', '-size'],
                ['--line-height', '-line-height'],
                ['--letter-spacing', '-letter-spacing'],
                ['--font-weight', '-weight'],
            ])
                bind('text-' + name + utility, family + '-' + name + token);
        }
    }
    bind('spacing', 'spacing-base');
    return (
        '@theme inline {\n' +
        [...entries]
            .map(([key, value]) => `    --${key}: ${value};`)
            .join('\n') +
        '\n}\n'
    );
}

export function tailwindThemeErrors(source) {
    const block = /^\s*@theme\s+inline\s*\{([^{}]*)\}\s*$/.exec(source);
    if (!block) return ['THEME_TAILWIND_BLOCK'];
    const declarations = block[1].trim().split(/;\s*/);
    if (declarations.pop() !== '') return ['THEME_TAILWIND_DECLARATION'];
    return declarations
        .filter(
            (item) =>
                !/^--[a-z][a-z0-9-]*-\*:\s*initial$/.test(item) &&
                !/^--[a-z][a-z0-9-]*:\s*var\(--socle-[a-z][a-z0-9-]*\)$/.test(
                    item
                )
        )
        .map((item) => 'THEME_TAILWIND_DECLARATION ' + item);
}
