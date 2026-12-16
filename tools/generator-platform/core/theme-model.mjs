import { contrastRatio } from './wcag-contrast.mjs';

const accents = [
    'primary',
    'secondary',
    'tertiary',
    'error',
    'success',
    'warning',
    'info',
];
const fixed = ['primary', 'secondary', 'tertiary'];
const surfaces = [
    'background',
    'surface',
    'surface-dim',
    'surface-bright',
    'surface-container-lowest',
    'surface-container-low',
    'surface-container',
    'surface-container-high',
    'surface-container-highest',
    'surface-variant',
];
const content = ['on-background', 'on-surface', 'on-surface-variant'];
const inverse = ['inverse-surface', 'inverse-on-surface', 'inverse-primary'];

export const THEME_FOCUS_ROLES = Object.freeze({
    SURFACES: 'focus',
    INVERSE: 'inverse-primary',
});
export const THEME_COLOR_ROLES = Object.freeze([
    ...accents.flatMap((a) => [
        a,
        'on-' + a,
        a + '-container',
        'on-' + a + '-container',
    ]),
    ...fixed.flatMap((a) => [
        a + '-fixed',
        a + '-fixed-dim',
        'on-' + a + '-fixed',
        'on-' + a + '-fixed-variant',
    ]),
    ...surfaces,
    ...content,
    ...inverse,
    'outline',
    'outline-variant',
    'scrim',
    'shadow',
    'surface-tint',
    'focus',
]);
export const THEME_BASE_TYPES = Object.freeze(
    Object.fromEntries([
        ...['plain', 'brand'].map((name) => [
            'font-family.' + name,
            'fontFamily',
        ]),
        ...['regular', 'medium', 'bold'].map((name) => [
            'font-weight.' + name,
            'fontWeight',
        ]),
        ...['display', 'headline', 'title', 'body', 'label'].flatMap((role) =>
            ['large', 'medium', 'small'].map((size) => [
                'typography.' + role + '-' + size,
                'typography',
            ])
        ),
        ...[
            'none',
            'extra-small',
            'small',
            'medium',
            'large',
            'extra-large',
            'full',
        ].map((name) => ['shape.corner-' + name, 'dimension']),
        ...Array.from({ length: 6 }, (_, index) => [
            'elevation.level' + index,
            'shadow',
        ]),
        ['spacing.base', 'dimension'],
    ])
);

const cross = (foregrounds, backgrounds) =>
    foregrounds.flatMap((foreground) =>
        backgrounds.map((background) => [foreground, background])
    );
const rule = (id, minimum, criteria, pairs) =>
    Object.freeze({
        id,
        minimum,
        criteria: Object.freeze(criteria),
        pairs: Object.freeze(pairs.map((pair) => Object.freeze(pair))),
    });

export const THEME_ROLE_USAGE = Object.freeze([
    rule(
        'U1',
        4.5,
        ['1.4.3'],
        [
            ...accents.flatMap((role) => [
                ['on-' + role, role],
                ['on-' + role + '-container', role + '-container'],
            ]),
            ...fixed.map((role) => ['on-' + role + '-fixed', role + '-fixed']),
            ...content.map((role) => [role, role.slice(3)]),
        ]
    ),
    rule(
        'U2',
        4.5,
        ['1.4.3'],
        fixed.flatMap((role) => [
            ['on-' + role + '-fixed', role + '-fixed-dim'],
            ['on-' + role + '-fixed-variant', role + '-fixed'],
            ['on-' + role + '-fixed-variant', role + '-fixed-dim'],
        ])
    ),
    rule('U3', 4.5, ['1.4.3'], cross(content, surfaces)),
    rule('U4', 4.5, ['1.4.3'], cross(accents, surfaces)),
    rule(
        'U5',
        4.5,
        ['1.4.3'],
        cross(
            ['inverse-on-surface', THEME_FOCUS_ROLES.INVERSE],
            ['inverse-surface']
        )
    ),
    rule('U6', 3, ['1.4.11'], cross(['outline'], surfaces)),
    rule(
        'U7',
        3,
        ['1.4.11', '2.4.7'],
        cross([THEME_FOCUS_ROLES.SURFACES], surfaces)
    ),
]);
const decorative = ['outline-variant', 'scrim', 'shadow', 'surface-tint'];

export function deriveThemePairs(usage, roles = THEME_COLOR_ROLES) {
    const pairs = new Map();
    for (const { id, minimum, criteria, pairs: combinations } of usage) {
        for (const [foreground, background] of combinations) {
            if (!roles.includes(foreground) || !roles.includes(background))
                throw new Error('THEME_ROLE_USAGE ' + id);
            const key = foreground + '/' + background;
            const prior = pairs.get(key);
            pairs.set(
                key,
                Object.freeze({
                    foreground,
                    background,
                    minimum: Math.max(prior?.minimum ?? 0, minimum),
                    rules: Object.freeze([
                        ...new Set([...(prior?.rules ?? []), id]),
                    ]),
                    criteria: Object.freeze([
                        ...new Set([...(prior?.criteria ?? []), ...criteria]),
                    ]),
                })
            );
        }
    }
    return [...pairs.values()];
}

export function assertThemeRoleCoverage(roles, pairs, focus) {
    for (const family of ['SURFACES', 'INVERSE']) {
        if (!roles.includes(focus[family]))
            throw new Error('THEME_FOCUS_FAMILY ' + family);
    }
    const used = new Set([
        ...decorative,
        ...pairs.flatMap(({ foreground, background }) => [
            foreground,
            background,
        ]),
    ]);
    for (const role of roles) {
        if (!used.has(role)) throw new Error('THEME_UNUSED_ROLE ' + role);
    }
}

export const THEME_CONTRAST_PAIRS = Object.freeze(
    deriveThemePairs(THEME_ROLE_USAGE)
);
assertThemeRoleCoverage(
    THEME_COLOR_ROLES,
    THEME_CONTRAST_PAIRS,
    THEME_FOCUS_ROLES
);

export function themeContrastErrors(colors) {
    const errors = [];
    for (const mode of ['light', 'dark']) {
        for (const {
            foreground,
            background,
            minimum,
            rules,
            criteria,
        } of THEME_CONTRAST_PAIRS) {
            const a = colors[mode][foreground]?.hex;
            const b = colors[mode][background]?.hex;
            if (!a || !b) continue;
            const ratio = contrastRatio(a, b);
            if (ratio < minimum) {
                errors.push(
                    `THEME_CONTRAST ${foreground} sur ${background} (${mode}) : ${ratio} < ${minimum} (${rules.join(', ')}, WCAG ${criteria.join(', ')})`
                );
            }
        }
    }
    return errors;
}
