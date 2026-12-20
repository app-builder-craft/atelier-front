import { definitionSyntax, lexer } from 'css-tree';
import { readColorGrammar } from './css-color-guard.mjs';
import { presentation } from './interface-presentation.mjs';

const { colorProperties, fontProperties, legacyAttributes } = presentation();
const grammar = readColorGrammar('color');
const names = new Set();
for (const type of [...grammar.types, 'deprecated-system-color']) {
    if (
        !/^(?:named-color|system-color|deprecated-system-color|-non-standard-color)$/.test(
            type
        )
    )
        continue;
    const syntax = lexer.getType(type)?.syntax;
    if (syntax)
        definitionSyntax.walk(syntax, (node) => {
            if (node.type === 'Keyword') names.add(node.name.toLowerCase());
        });
}
names.delete('transparent');
names.delete('currentcolor');
const functions = [...grammar.functions].join('|');
const color = String.raw`^\s*(?:(?:#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})|${[...names].sort().join('|')})\s*$|(?:${functions})\()`;
const compare = 'BinaryExpression[operator=/^(?:===|!==|==|!=|<|<=|>|>=)$/]';
function technical(node) {
    return [
        compare + ' > ' + node,
        'MemberExpression > ' + node + '.property',
        'Property > ' + node + '.key',
        'TSLiteralType > ' + node,
    ].join(',');
}
const fonts = fontProperties.join('|');
const jsxFonts = fontProperties
    .map((name) =>
        name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())
    )
    .join('|');
function attributeValues(attributes, pattern) {
    return [
        `TextAttribute[name=/^(${attributes})$/i][value=/${pattern}/i]`,
        `BoundAttribute[name=/^(${attributes})$/i] LiteralPrimitive[value=/${pattern}/i]`,
    ];
}
export function visualRules(restrict) {
    return {
        code: restrict(
            'couleur-code',
            `Literal[value=/${color}/i]:not(${technical('Literal')})`,
            `TemplateElement[value.cooked=/${color}/i]:not(:matches(${technical('TemplateLiteral')}) > TemplateElement)`
        ),
        html: [
            ...restrict(
                'presentation-css-value',
                ...attributeValues(colorProperties.join('|'), color)
            ),
            ...restrict(
                'police-présentation',
                `:matches(TextAttribute,BoundAttribute)[name=/^(${fonts})$/i]`
            ),
            ...restrict(
                'ombre-svg',
                'Element[name=/(?:^|:)feDropShadow$/i]',
                ...attributeValues(
                    'filter|backdrop-filter',
                    String.raw`\bdrop-shadow\(`
                )
            ),
            ...restrict(
                'héritage-html',
                'Element[name=/^font$/i]',
                ...Object.entries(legacyAttributes)
                    .filter(([tag]) => tag !== 'font')
                    .map(
                        ([tag, attributes]) =>
                            `Element[name=/^${tag}$/i] > :matches(TextAttribute,BoundAttribute)[name=/^(${attributes.join('|')})$/i]`
                    )
            ),
        ],
        jsx: [
            ...restrict(
                'police-présentation',
                `JSXAttribute[name.name=/^(${fonts}|${jsxFonts})$/]`
            ),
            ...restrict(
                'ombre-svg',
                'JSXOpeningElement[name.name=/^feDropShadow$/i]',
                String.raw`JSXAttribute[name.name=/^(filter|backdropFilter)$/] Literal[value=/\bdrop-shadow\(/i]`
            ),
        ],
    };
}
