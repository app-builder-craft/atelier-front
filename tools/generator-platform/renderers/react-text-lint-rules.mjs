import { routerTextAttributes } from './react-router-text-attributes.mjs';
import { TEXT_RULES } from './text-lint-rules.mjs';

const ignoredAttributes = TEXT_RULES.angularTemplate.ignoreAttributes;
const letters = '[A-Za-zÀ-ÖØ-öø-ÿŒœŸ]';
const restriction = (selector, message) => ({ selector, message });

const jsxSpelling = (name) =>
    name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const regexNames = (items) =>
    [...new Set(items)]
        .sort()
        .map((name) => name.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&'))
        .join('|');

export function reactTextRules(navigation = routerTextAttributes()) {
    const { paths, slots, tokens } = navigation;
    const whitelist = [
        ...ignoredAttributes,
        ...ignoredAttributes.map(jsxSpelling),
        'className',
        'htmlFor',
        'key',
        ...paths,
        ...slots,
        ...tokens.keys(),
    ];
    const banned = `JSXAttribute[name.name!=/^(?:${regexNames(whitelist)}|on[A-Z]\\w*|data-[\\w-]+)$/i]`;
    const text = `Literal[value=/${letters}/]`;
    const template = `TemplateElement[value.raw=/${letters}/]`;
    const exclusions =
        'BinaryExpression[operator=/^(?:===|!==|==|!=|<|<=|>|>=)$/] > Literal, CallExpression > Literal.arguments, MemberExpression > Literal.property, Property > Literal.key, TSLiteralType > Literal, [value=/^(?:true|false)$/]';
    const container =
        ':matches(JSXElement, JSXFragment) > JSXExpressionContainer';
    const directSlot = `JSXAttribute[name.name=/^(?:${regexNames(slots)})$/]`;
    const nestedSlot = directSlot + ' > JSXExpressionContainer';
    const condition =
        nestedSlot + ' > :matches(ConditionalExpression, LogicalExpression)';
    const selectors = [
        `JSXText[value=/${letters}/]`,
        `${container} ${text}:not(${exclusions}, JSXAttribute Literal)`,
        `${container} ${template}:not(JSXAttribute TemplateElement, CallExpression > TemplateLiteral.arguments > TemplateElement)`,
        `${banned} > ${text}:not([value=/^(?:true|false)$/])`,
        `${banned} > JSXExpressionContainer ${text}:not(${exclusions})`,
        `${banned} > JSXExpressionContainer ${template}:not(CallExpression > TemplateLiteral.arguments > TemplateElement)`,
        `${directSlot} > ${text}`,
        `${nestedSlot} > ${text}`,
        `${nestedSlot} > TemplateLiteral > ${template}`,
        `${condition} > ${text}`,
        `${condition} > TemplateLiteral > ${template}`,
        ...[...paths]
            .sort()
            .map(
                (name) =>
                    `JSXAttribute[name.name="${name}"] > Literal[value=/\\s/]`
            ),
        ...[...tokens]
            .sort(([a], [b]) => a.localeCompare(b, 'en'))
            .map(
                ([name, allowed]) =>
                    `JSXAttribute[name.name="${name}"] > ${text}:not(${[
                        ...allowed,
                    ]
                        .sort()
                        .map((value) => `[value=${JSON.stringify(value)}]`)
                        .join(', ')})`
            ),
    ];
    return selectors.map((selector) =>
        restriction(
            selector,
            'Utiliser un message du catalogue pour le texte visible.'
        )
    );
}
