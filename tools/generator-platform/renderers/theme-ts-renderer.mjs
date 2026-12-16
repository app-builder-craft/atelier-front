import { THEME_COLOR_ROLES } from '../core/theme-model.mjs';

export function renderThemeTs(theme) {
    const table = Object.fromEntries(
        ['light', 'dark'].map((mode) => [
            mode,
            Object.fromEntries(
                THEME_COLOR_ROLES.map((role) => [
                    role,
                    theme.colors[mode][role].hex,
                ])
            ),
        ])
    );
    return `const colors = ${JSON.stringify(table, null, 4)} as const;

export type ResolvedColorScheme = keyof typeof colors;
export type ThemeColorRole = keyof (typeof colors)['light'];

let current: ResolvedColorScheme = 'light';

export function applyColorScheme(scheme: ResolvedColorScheme): void {
    current = scheme;
}

export function themeColor(role: ThemeColorRole): string {
    return colors[current][role];
}
`;
}
