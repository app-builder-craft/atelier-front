import { lexer } from 'css-tree';

import { parseWithoutDuplicateKeys } from '../../check-library-setup-deps.mjs';
import {
    THEME_BASE_TYPES,
    THEME_COLOR_ROLES,
    themeContrastErrors,
} from './theme-model.mjs';

export const THEME_FILES = Object.freeze({
    base: 'base.tokens.json',
    light: 'light.tokens.json',
    dark: 'dark.tokens.json',
});
const metadata = ['$description', '$extensions'];
const record = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, required, optional = []) =>
    record(value) &&
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every(
        (key) => required.includes(key) || optional.includes(key)
    );
const reference = /^\{([a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+)\}$/;
const colorPaths = new Set(THEME_COLOR_ROLES.map((role) => 'color.' + role));
const resolverSchema =
    'https://www.designtokens.org/schemas/2025.10/resolver.json';

function parseSource(source, label, errors) {
    try {
        return parseWithoutDuplicateKeys(
            new TextDecoder('utf-8', { fatal: true }).decode(
                Buffer.from(source)
            ),
            label
        );
    } catch {
        errors.push('THEME_INVALID_JSON ' + label);
        return null;
    }
}

export function themeResolverErrors(source) {
    const errors = [];
    const resolver = parseSource(source, 'theme.resolver.json', errors);
    if (errors.length) return errors;
    const ref = (value, expected) =>
        keys(value, ['$ref']) && value.$ref === expected;
    const sourceList = (value, expected) =>
        Array.isArray(value) && value.length === 1 && ref(value[0], expected);
    if (
        !keys(
            resolver,
            ['version', 'sets', 'modifiers', 'resolutionOrder'],
            [...metadata, '$schema', 'name', 'description']
        )
    )
        return ['THEME_RESOLVER_SHAPE'];
    if (
        resolver.version !== '2025.10' ||
        (resolver.$schema !== undefined && resolver.$schema !== resolverSchema)
    )
        errors.push('THEME_RESOLVER_VERSION');
    if (
        !keys(resolver.sets, ['base']) ||
        !keys(resolver.sets.base, ['sources'], ['description']) ||
        !sourceList(resolver.sets.base.sources, THEME_FILES.base)
    )
        errors.push('THEME_RESOLVER_BASE');
    const modifier = resolver.modifiers?.mode;
    if (
        !keys(resolver.modifiers, ['mode']) ||
        !keys(modifier, ['contexts', 'default'], ['description']) ||
        !keys(modifier.contexts, ['light', 'dark']) ||
        modifier.default !== 'light' ||
        !sourceList(modifier.contexts.light, THEME_FILES.light) ||
        !sourceList(modifier.contexts.dark, THEME_FILES.dark)
    )
        errors.push('THEME_RESOLVER_MODE');
    const order = resolver.resolutionOrder;
    if (
        !Array.isArray(order) ||
        order.length !== 2 ||
        !ref(order[0], '#/sets/base') ||
        !ref(order[1], '#/modifiers/mode')
    )
        errors.push('THEME_RESOLVER_ORDER');
    return errors;
}

function flatten(source, mode, errors) {
    const result = new Map();
    function visit(value, path) {
        const label = path || mode;
        if (!record(value)) {
            errors.push('THEME_INVALID_GROUP ' + label);
            return;
        }
        if (Object.hasOwn(value, '$value') || Object.hasOwn(value, '$type')) {
            if (!path || !keys(value, ['$type', '$value'], metadata)) {
                errors.push('THEME_INVALID_TOKEN ' + label);
                return;
            }
            result.set(path, value);
            const expected = colorPaths.has(path)
                ? 'color'
                : THEME_BASE_TYPES[path];
            if (
                !expected ||
                (!Object.hasOwn(THEME_BASE_TYPES, path) &&
                    !colorPaths.has(path))
            )
                errors.push('THEME_UNKNOWN_TOKEN ' + path);
            else if (
                expected !== value.$type ||
                (expected === 'color') === (mode === 'base')
            )
                errors.push(`THEME_MISPLACED_TOKEN ${path} (${mode})`);
            return;
        }
        for (const [key, child] of Object.entries(value)) {
            if (metadata.includes(key)) continue;
            if (!/^[a-z][a-z0-9-]*$/.test(key))
                errors.push(
                    'THEME_INVALID_KEY ' + (path ? path + '.' : '') + key
                );
            else visit(child, path ? path + '.' + key : key);
        }
    }
    if (source !== null) visit(source, '');
    return result;
}

const weightAliases = new Map([
    ['thin', 100],
    ['hairline', 100],
    ['extra-light', 200],
    ['ultra-light', 200],
    ['light', 300],
    ['normal', 400],
    ['regular', 400],
    ['book', 400],
    ['medium', 500],
    ['semi-bold', 600],
    ['demi-bold', 600],
    ['bold', 700],
    ['extra-bold', 800],
    ['ultra-bold', 800],
    ['black', 900],
    ['heavy', 900],
    ['extra-black', 950],
    ['ultra-black', 950],
]);
const unitInterval = (number) =>
    Number.isFinite(number) && number >= 0 && number <= 1;

function color(value, translucent, fail) {
    if (
        !keys(value, ['colorSpace', 'components', 'hex'], ['alpha']) ||
        value.colorSpace !== 'srgb' ||
        !Array.isArray(value.components) ||
        value.components.length !== 3 ||
        !value.components.every(unitInterval) ||
        typeof value.hex !== 'string' ||
        !/^#[0-9a-f]{6}$/i.test(value.hex)
    )
        return fail('THEME_COLOR');
    const expected =
        '#' +
        value.components
            .map((n) =>
                Math.round(n * 255)
                    .toString(16)
                    .padStart(2, '0')
            )
            .join('');
    if (expected !== value.hex.toLowerCase()) return fail('THEME_COLOR_HEX');
    const alpha = Object.hasOwn(value, 'alpha') ? value.alpha : 1;
    if (!unitInterval(alpha)) return fail('THEME_COLOR_ALPHA');
    if (!translucent && alpha !== 1) return fail('THEME_COLOR_ALPHA');
    if (translucent && alpha >= 1) fail('THEME_SHADOW_OPAQUE');
    if (
        translucent &&
        !value.components.every((n) => n === value.components[0])
    )
        fail('THEME_SHADOW_NOT_NEUTRAL');
    return { ...value, hex: expected };
}

function resolveContext(base, current, other, mode, errors) {
    const active = new Set();
    const resolved = new Map();
    const available = new Map([...base, ...current]);
    for (const path of current.keys())
        if (base.has(path))
            errors.push(`THEME_DUPLICATE_TOKEN ${path} (${mode})`);
    for (const path of Object.keys(THEME_BASE_TYPES))
        if (!base.has(path)) errors.push(`THEME_INCOMPLETE ${path} (base)`);
    for (const path of colorPaths)
        if (!current.has(path))
            errors.push(`THEME_INCOMPLETE ${path} (${mode})`);

    function resolveValue(value, type, origin, fail) {
        const match = typeof value === 'string' && value.match(reference);
        if (match) {
            const target = available.get(match[1]);
            if (!target)
                return fail(
                    other.has(match[1])
                        ? 'THEME_CROSS_MODE_REFERENCE'
                        : 'THEME_UNKNOWN_REFERENCE'
                );
            if (origin === 'base' && !base.has(match[1]))
                return fail('THEME_CROSS_MODE_REFERENCE');
            if (target.$type !== type) return fail('THEME_REFERENCE_TYPE');
            return resolve(match[1]);
        }
        if (type === 'color') return color(value, false, fail);
        if (type === 'dimension') {
            if (
                keys(value, ['value', 'unit']) &&
                Number.isFinite(value.value) &&
                value.value >= 0 &&
                ['px', 'rem'].includes(value.unit)
            )
                return value;
            return fail('THEME_DIMENSION');
        }
        if (type === 'fontWeight') {
            const weight = weightAliases.get(value) ?? value;
            return Number.isInteger(weight) && weight >= 1 && weight <= 1000
                ? weight
                : fail('THEME_FONT_WEIGHT');
        }
        if (type === 'fontFamily') {
            if (
                !Array.isArray(value) ||
                value.length === 0 ||
                !value.every(
                    (name) =>
                        typeof name === 'string' &&
                        /^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(name)
                )
            )
                return fail('THEME_FONT_FAMILY');
            return lexer.matchType('generic-family', value.at(-1)).matched
                ? value
                : fail('THEME_FONT_GENERIC');
        }
        if (type === 'typography') {
            const fields = {
                fontFamily: 'fontFamily',
                fontSize: 'dimension',
                fontWeight: 'fontWeight',
                letterSpacing: 'dimension',
                lineHeight: 'number',
            };
            if (!keys(value, Object.keys(fields)))
                return fail('THEME_TYPOGRAPHY');
            return Object.fromEntries(
                Object.entries(fields).map(([key, kind]) => [
                    key,
                    resolveValue(value[key], kind, origin, fail),
                ])
            );
        }
        if (type === 'shadow') {
            const layers = Array.isArray(value) ? value : [value];
            if (!layers.length) return fail('THEME_SHADOW');
            return layers.map((layer) => {
                const dimensions = ['offsetX', 'offsetY', 'blur', 'spread'];
                if (
                    !keys(layer, ['color', ...dimensions], ['inset']) ||
                    (layer.inset !== undefined &&
                        typeof layer.inset !== 'boolean')
                )
                    return fail('THEME_SHADOW');
                const colorRef =
                    typeof layer.color === 'string' &&
                    layer.color.match(reference);
                const shade = colorRef
                    ? color(
                          resolveValue(layer.color, 'color', origin, fail),
                          true,
                          fail
                      )
                    : color(layer.color, true, fail);
                return {
                    color: shade,
                    inset: layer.inset ?? false,
                    ...Object.fromEntries(
                        dimensions.map((key) => [
                            key,
                            resolveValue(layer[key], 'dimension', origin, fail),
                        ])
                    ),
                };
            });
        }
        if (type === 'number')
            return Number.isFinite(value) && value >= 0
                ? value
                : fail('THEME_LINE_HEIGHT');
        return fail('THEME_TOKEN_VALUE');
    }
    function resolve(path) {
        const fail = (name) => {
            errors.push(`${name} ${path} (${mode})`);
            return undefined;
        };
        if (active.has(path)) return fail('THEME_CIRCULAR_REFERENCE');
        if (resolved.has(path)) return resolved.get(path);
        active.add(path);
        const token = available.get(path);
        const value = resolveValue(
            token.$value,
            token.$type,
            base.has(path) ? 'base' : mode,
            fail
        );
        active.delete(path);
        resolved.set(path, value);
        return value;
    }
    for (const path of available.keys()) resolve(path);
    return resolved;
}

export function readDesignTokens({ resolver, base, light, dark }) {
    const errors = themeResolverErrors(resolver);
    const sources = Object.fromEntries(
        Object.entries({ base, light, dark }).map(([mode, source]) => [
            mode,
            flatten(
                parseSource(source, THEME_FILES[mode], errors),
                mode,
                errors
            ),
        ])
    );
    const scheme = {
        light: resolveContext(
            sources.base,
            sources.light,
            sources.dark,
            'light',
            errors
        ),
        dark: resolveContext(
            sources.base,
            sources.dark,
            sources.light,
            'dark',
            errors
        ),
    };
    const colors = Object.fromEntries(
        Object.entries(scheme).map(([mode, values]) => [
            mode,
            Object.fromEntries(
                THEME_COLOR_ROLES.map((role) => [
                    role,
                    values.get('color.' + role),
                ])
            ),
        ])
    );
    errors.push(...themeContrastErrors(colors));
    return errors.length
        ? { errors: [...new Set(errors)], theme: null }
        : {
              errors: [],
              theme: {
                  colors,
                  base: Object.fromEntries(
                      Object.keys(THEME_BASE_TYPES).map((key) => [
                          key,
                          scheme.light.get(key),
                      ])
                  ),
              },
          };
}
