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
const written = String.raw`#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})`;
const named = [...names].sort().join('|');
const called = String.raw`(?:${functions})\(`;
const color = String.raw`^\s*(?:(?:${written}|${named})\s*$|${called})`;
// Un nom de couleur est aussi un mot courant : le rôle `menu`, l'état `mark`,
// une valeur métier `orange`. Dans le code, il n'est une couleur qu'à une place
// qui en reçoit une. Un code écrit ou une fonction l'est partout.
const colorCode = String.raw`^\s*(?:${written}\s*$|${called})`;
const colorName = String.raw`^\s*(?:${named})\s*$`;
const camel = (name) =>
    name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const accepts = (name, value) => !lexer.matchProperty(name, value).error;
// Une propriété qui admet n'importe quel mot ne dit rien de la couleur.
const receivers = colorProperties
    .filter((name) => accepts(name, 'red') && !accepts(name, 'mot'))
    .flatMap((name) => [...new Set([name, camel(name)])])
    .join('|');
const colorWord = '(?:colou?r|couleur|palette)';
const receiver = String.raw`/^(?:${receivers}|(?:fill|stroke)Style|[\w-]*${colorWord}s?)$/i`;
const places = [
    `Property:matches([key.name=${receiver}],[key.value=${receiver}])`,
    `PropertyDefinition[key.name=${receiver}]`,
    `VariableDeclarator:matches([id.name=${receiver}],[id.elements.0.name=${receiver}])`,
    `AssignmentExpression:matches([left.name=${receiver}],[left.property.name=${receiver}],[left.property.value=${receiver}])`,
    `AssignmentPattern[left.name=${receiver}]`,
    `JSXAttribute[name.name=${receiver}]`,
    `CallExpression:matches([callee.name=/${colorWord}/i],[callee.property.name=/${colorWord}/i])`,
].join(',');
// Le corps d'une fonction n'est plus la valeur de la place qui la porte.
const placed = (node) =>
    `:matches(${places}) ${node}:not(:matches(${places}) BlockStatement *)`;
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
const jsxFonts = fontProperties.map(camel).join('|');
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
            ...[
                [colorCode, (node) => node],
                [colorName, placed],
            ].flatMap(([pattern, at]) => [
                at(`Literal[value=/${pattern}/i]`) +
                    `:not(${technical('Literal')})`,
                at(`TemplateElement[value.cooked=/${pattern}/i]`) +
                    `:not(:matches(${technical('TemplateLiteral')}) > TemplateElement)`,
            ])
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
