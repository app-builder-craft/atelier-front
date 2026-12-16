import { generate, parse, walk } from 'css-tree';
import { compileString } from 'sass';
import { fileURLToPath } from 'node:url';

import {
    MATERIAL_INVERSE_CONTAINERS,
    MATERIAL_THEME_CONFIG,
    materialThemeBindings,
} from '../renderers/theme-material-renderer.mjs';
import { THEME_FOCUS_ROLES } from './theme-model.mjs';

const loadPaths = [
    fileURLToPath(new URL('../../../node_modules', import.meta.url)),
];
const styles = ['expanded', 'compressed'];
const systems = '--mat-sys-';
const focusProperty = '--mat-focus-indicator-border-color';
const focusValue = (role) => `var(--socle-color-${role})`;
const parseCss = (css) =>
    parse(css, {
        parseCustomProperty: true,
        onParseError: (error) => {
            throw error;
        },
    });
const compiled = new Map();
const normalize = (value) =>
    generate(parse(value, { context: 'value' })).trim();

function compile(source, style) {
    const key = style + '\0' + source;
    if (!compiled.has(key)) {
        const css = compileString(source, { loadPaths, style }).css;
        // Le cache est borné aux rendus de charte répétitifs de ce processus.
        if (compiled.size >= 16) compiled.clear();
        compiled.set(key, css);
    }
    return parseCss(compiled.get(key));
}

function systemDeclarations(css) {
    const result = new Set();
    walk(css, {
        visit: 'Declaration',
        enter({ property }) {
            if (
                property.startsWith(systems) &&
                !property.endsWith('-state-layer-opacity')
            )
                result.add(property.slice(systems.length));
        },
    });
    return result;
}

export function materialThemeErrors(source, scan, focus = THEME_FOCUS_ROLES) {
    const errors = [];
    const { overrides, elevations } = materialThemeBindings();
    const definitions = { ...overrides, ...elevations };
    for (const style of styles) {
        try {
            const css = compile(source, style);
            const baseline = compile(
                `@use '@angular/material' as mat; html { @include mat.theme(${MATERIAL_THEME_CONFIG}); }`,
                style
            );
            const expected = systemDeclarations(baseline);
            const html = new Map();
            const focusBySelector = new Map();
            walk(css, {
                visit: 'Rule',
                enter(rule) {
                    const selector = generate(rule.prelude);
                    const last = new Map();
                    rule.block.children.forEach((node, item) => {
                        if (node.type !== 'Declaration') return;
                        if (node.important)
                            errors.push(
                                'THEME_MATERIAL_IMPORTANT ' + node.property
                            );
                        if (last.has(node.property))
                            rule.block.children.remove(last.get(node.property));
                        last.set(node.property, item);
                    });
                    if (selector === 'html' && !this.atrule) {
                        for (const [property, item] of last)
                            html.set(
                                property,
                                generate(item.data.value).trim()
                            );
                    }
                    if (last.has(focusProperty) && !this.atrule)
                        focusBySelector.set(
                            selector,
                            generate(last.get(focusProperty).data.value).trim()
                        );
                },
            });
            for (const name of new Set([
                ...expected,
                ...Object.keys(definitions),
            ])) {
                if (
                    !expected.has(name) ||
                    definitions[name] === undefined ||
                    html.get(systems + name) !== normalize(definitions[name])
                )
                    errors.push('THEME_MATERIAL_TOKEN ' + name);
            }
            for (const [selector, role] of [
                ['html', focus.SURFACES],
                ...Object.values(MATERIAL_INVERSE_CONTAINERS)
                    .filter(Boolean)
                    .map((selector) => [selector, focus.INVERSE]),
            ]) {
                if (focusBySelector.get(selector) !== focusValue(role))
                    errors.push('THEME_MATERIAL_FOCUS ' + selector);
            }
            scan(generate(css), style);
        } catch (error) {
            errors.push('THEME_MATERIAL_COMPILE ' + error.message);
        }
    }
    return [...new Set(errors)];
}
