import {
    definitionSyntax,
    generate,
    ident,
    lexer,
    parse,
    walk,
} from 'css-tree';
import ts from 'typescript';
import { FRAME_CONTENT_ID } from './socle-names.mjs';
import { materialThemeErrors } from './css-color-guard-material.mjs';
import { tailwindThemeErrors } from '../renderers/theme-tailwind-renderer.mjs';

const ordinary = new Set([
    'transparent',
    'currentcolor',
    'inherit',
    'initial',
    'unset',
    'revert',
    'revert-layer',
]);
const compound = new Set(['light-dark', 'color-mix']);

// Même lecture pour la garde et les dépendances des propriétés de présentation.
export function readColorGrammar(name, property = false, recursive = true) {
    const functions = new Set();
    const types = new Set();
    const properties = new Set();
    function visit(key, isProperty) {
        const seen = isProperty ? properties : types;
        if (seen.has(key)) return;
        seen.add(key);
        const syntax = (
            isProperty ? lexer.getProperty(key) : lexer.getType(key)
        )?.syntax;
        if (syntax)
            definitionSyntax.walk(syntax, (node) => {
                if (node.type === 'Function') functions.add(node.name);
                if (
                    node.type === 'Type' ||
                    (property && node.type === 'Property')
                ) {
                    const child = node.type === 'Property';
                    if (recursive) visit(node.name, child);
                    else (child ? properties : types).add(node.name);
                }
            });
    }
    visit(name, property);
    return { functions, types, properties };
}
const { functions: colorFunctions } = readColorGrammar('color');

const decode = (name) => ident.decode(name).toLowerCase();
const canonical = (value) =>
    generate(parse(value, { context: 'value' })).toLowerCase();

const focusRules = [
    ':focus-visible { outline: 3px solid var(--socle-color-focus); outline-offset: 2px; }',
    '[data-socle-focus="inverse"]:focus-visible { outline-color: var(--socle-color-inverse-primary); }',
    `main#${FRAME_CONTENT_ID}[tabindex="-1"]:focus-visible { outline: none; }`,
].map((rule) => generate(parse(rule, { context: 'rule' })));

function allowedFocusRules(css, label) {
    const allowed = new Set();
    if (label.split('/').at(-1) !== 'theme.css') return allowed;
    // Une seule occurrence de chaque règle exacte, à la racine du thème.
    const remaining = new Set(focusRules);
    for (const rule of css.children)
        if (rule.type === 'Rule' && remaining.delete(generate(rule)))
            allowed.add(rule);
    return allowed;
}

function scanCss(source, label, allow, used, errors, context) {
    const issue = (name, value) => errors.push(`${name} ${label}: ${value}`);
    const checkLiteral = (value) => {
        const key = canonical(value);
        if (allow.has(key)) used.add(key);
        else issue('THEME_CSS_LITERAL', value);
    };
    try {
        const css = parse(source, {
            context,
            parseCustomProperty: true,
            onParseError: (error) => issue('THEME_CSS_PARSE', error.message),
        });
        const focus = allowedFocusRules(css, label);
        walk(css, {
            enter(node) {
                if (node.type === 'Raw') issue('THEME_CSS_RAW', node.value);
                if (node.type === 'Atrule' && decode(node.name) === 'import')
                    issue('THEME_CSS_IMPORT', node.name);
                if (node.type === 'Url' && /^data:/i.test(node.value.trim()))
                    issue('THEME_CSS_DATA', 'url(data:)');
                if (
                    node.type === 'String' &&
                    this.function &&
                    ['image-set', '-webkit-image-set'].includes(
                        decode(this.function.name)
                    ) &&
                    /^data:/i.test(node.value.trim())
                )
                    issue('THEME_CSS_DATA', 'image-set(data:)');
                if (node.type === 'Hash') checkLiteral('#' + node.value);
                if (node.type === 'Identifier') {
                    const name = decode(node.name);
                    if (
                        !name.startsWith('--') &&
                        !ordinary.has(name) &&
                        (lexer.matchType('color', name).matched ||
                            lexer.matchType('deprecated-system-color', name)
                                .matched)
                    )
                        checkLiteral(name);
                    if (name === '-webkit-focus-ring-color')
                        issue('THEME_CSS_LITERAL', name);
                }
                if (node.type === 'Function') {
                    const name = decode(node.name);
                    if (colorFunctions.has(name) && !compound.has(name))
                        checkLiteral(generate(node));
                }
                if (node.type === 'Declaration') {
                    const property = decode(node.property);
                    if (
                        (property === 'outline' ||
                            property.startsWith('outline-')) &&
                        !focus.has(this.rule)
                    )
                        issue('THEME_CSS_FOCUS', generate(node));
                }
            },
        });
    } catch (error) {
        issue('THEME_CSS_PARSE', error.message);
    }
}

function componentStyles(path, text, errors) {
    const source = ts.createSourceFile(
        path,
        text,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS
    );
    const found = [];
    function visit(node) {
        for (const decorator of ts.canHaveDecorators(node)
            ? (ts.getDecorators(node) ?? [])
            : []) {
            const call = decorator.expression;
            if (
                !ts.isCallExpression(call) ||
                !ts.isIdentifier(call.expression) ||
                call.expression.text !== 'Component'
            )
                continue;
            const options = call.arguments[0];
            if (!options || !ts.isObjectLiteralExpression(options)) {
                errors.push('THEME_CSS_COMPONENT ' + path);
                continue;
            }
            for (const property of options.properties) {
                if (
                    !property.name ||
                    !('text' in property.name) ||
                    property.name.text !== 'styles'
                )
                    continue;
                if (!ts.isPropertyAssignment(property)) {
                    errors.push('THEME_CSS_COMPONENT ' + path);
                    continue;
                }
                const value = property.initializer;
                for (const style of ts.isArrayLiteralExpression(value)
                    ? value.elements
                    : [value]) {
                    if (
                        ts.isStringLiteral(style) ||
                        ts.isNoSubstitutionTemplateLiteral(style)
                    )
                        found.push(style.text);
                    else errors.push('THEME_CSS_COMPONENT ' + path);
                }
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    return found;
}

export function renderedColorErrors(files, literalColors = {}) {
    const errors = [];
    for (const path of Object.keys(literalColors))
        if (!Object.hasOwn(files, path))
            errors.push('THEME_CSS_DECLARATION_PATH ' + path);
    for (const [path, text] of Object.entries(files)) {
        const allow = new Set((literalColors[path] ?? []).map(canonical));
        const used = new Set();
        if (path.endsWith('/theme.material.scss')) {
            errors.push(
                ...materialThemeErrors(text, (css, style) =>
                    scanCss(
                        css,
                        path + ' ' + style,
                        allow,
                        used,
                        errors,
                        'stylesheet'
                    )
                )
            );
        } else if (path.endsWith('/theme.tailwind.css')) {
            errors.push(...tailwindThemeErrors(text));
        } else if (/\.(?:css|scss)$/.test(path))
            scanCss(text, path, allow, used, errors, 'stylesheet');
        if (/\.ts$/.test(path)) {
            for (const style of componentStyles(path, text, errors))
                scanCss(style, path, allow, used, errors, 'stylesheet');
        }
        for (const color of allow)
            if (!used.has(color))
                errors.push(`THEME_CSS_UNUSED_LITERAL ${path}: ${color}`);
    }
    return errors;
}
