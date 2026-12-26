import { compactMedia, compactSelector } from './spacing.mjs';
import {
    THEME_BASE_TYPES,
    THEME_COLOR_ROLES,
    THEME_FOCUS_ROLES,
} from '../core/theme-model.mjs';

export const MATERIAL_INVERSE_CONTAINERS = Object.freeze({
    'snack-bar': '.mat-mdc-snack-bar-container',
    tooltip: null,
});
const variable = (token) => `var(--socle-${token})`;

export const MATERIAL_THEME_CONFIG = `(color: (primary: mat.$azure-palette, theme-type: color-scheme),
        typography: (plain-family: var(--socle-font-family-plain), brand-family: var(--socle-font-family-brand)), density: 0)`;

export function materialThemeBindings() {
    const colors = Object.fromEntries(
        THEME_COLOR_ROLES.filter(
            (role) =>
                !/(?:^|-)success(?:-|$)|(?:^|-)warning(?:-|$)|(?:^|-)info(?:-|$)|^focus$/.test(
                    role
                )
        ).map((role) => [role, variable('color-' + role)])
    );
    const overrides = {
        ...colors,
        neutral10: variable('color-on-surface'),
        'neutral-variant20': variable('color-scrim'),
    };
    for (const name of Object.keys(THEME_BASE_TYPES)) {
        const [family, role] = name.split('.');
        if (family === 'typography') {
            for (const [suffix, token] of [
                ['', ''],
                ['-font', '-font-family'],
                ['-line-height', '-line-height'],
                ['-size', '-size'],
                ['-tracking', '-letter-spacing'],
                ['-weight', '-weight'],
            ])
                overrides[role + suffix] = variable(
                    'typography-' + role + token
                );
        }
        if (family === 'shape') overrides[role] = variable('shape-' + role);
    }
    for (const label of ['large', 'medium'])
        overrides['label-' + label + '-weight-prominent'] =
            variable('font-weight-bold');
    const corner = (name) => overrides['corner-' + name];
    Object.assign(overrides, {
        'corner-extra-large-top': `${corner('extra-large')} ${corner('extra-large')} 0 0`,
        'corner-extra-small-top': `${corner('extra-small')} ${corner('extra-small')} 0 0`,
        'corner-large-top': `${corner('large')} ${corner('large')} 0 0`,
        'corner-large-end': `0 ${corner('large')} ${corner('large')} 0`,
        'corner-large-start': `${corner('large')} 0 0 ${corner('large')}`,
    });
    const elevations = Object.fromEntries(
        Object.keys(THEME_BASE_TYPES)
            .filter((name) => name.startsWith('elevation.'))
            .map((name) => [
                name.split('.')[1],
                variable(name.replace('.', '-')),
            ])
    );
    return { overrides, elevations };
}

export function renderThemeMaterial(focus = THEME_FOCUS_ROLES) {
    const { overrides, elevations } = materialThemeBindings();
    const entries = (map) =>
        Object.entries(map)
            .map(([key, value]) => `        ${key}: ${value},`)
            .join('\n');
    return `@use '@angular/material' as mat;
html {
    @include mat.theme(${MATERIAL_THEME_CONFIG}, $overrides: (
${entries(overrides)}
    ));
    @include mat.theme-overrides((
${entries(elevations)}
    ));
    @include mat.strong-focus-indicators((border-color: ${variable('color-' + focus.SURFACES)}));
}

@media ${compactMedia} {
    ${compactSelector} {
        @include mat.all-component-densities(mat.define-density((scale: -2)));
    }
}

${Object.values(MATERIAL_INVERSE_CONTAINERS)
    .filter(Boolean)
    .map(
        (selector) =>
            `${selector} {\n    --mat-focus-indicator-border-color: ${variable('color-' + focus.INVERSE)};\n}`
    )
    .join('\n')}
`;
}
