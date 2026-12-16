import { routerTextAttributes } from './react-router-text-attributes.mjs';
import { LETTER_PATTERN, TEXT_RULES } from './text-lint-rules.mjs';

const ignoredAttributes = TEXT_RULES.angularTemplate.ignoreAttributes;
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
    const text = `Literal[value=${LETTER_PATTERN}]`;
    const template = `TemplateElement[value.raw=${LETTER_PATTERN}]`;
    const exclusions =
        'BinaryExpression[operator=/^(?:===|!==|==|!=|<|<=|>|>=)$/] > Literal, MemberExpression > Literal.property, Property > Literal.key, TSLiteralType > Literal, [value=/^(?:true|false)$/]';
    const container =
        ':matches(JSXElement, JSXFragment) > JSXExpressionContainer';
    const directSlot = `JSXAttribute[name.name=/^(?:${regexNames(slots)})$/]`;
    const nestedSlot = directSlot + ' > JSXExpressionContainer';
    const condition =
        nestedSlot + ' > :matches(ConditionalExpression, LogicalExpression)';
    const slotCall = `:matches(${nestedSlot}, ${condition}) > CallExpression`;
    const classProperty =
        'JSXSpreadAttribute > ObjectExpression > Property:matches([computed=false][key.name="className"], [key.value="className"])';
    const selectors = [
        `JSXSpreadAttribute ${text}:not(${exclusions}, ${classProperty} > Literal.value)`,
        `JSXSpreadAttribute ${template}:not(${classProperty} > TemplateLiteral.value > TemplateElement)`,
        `JSXText[value=${LETTER_PATTERN}]`,
        `${container} ${text}:not(${exclusions}, JSXAttribute Literal)`,
        `${container} ${template}:not(JSXAttribute TemplateElement)`,
        `${banned} > ${text}:not([value=/^(?:true|false)$/])`,
        `${banned} > JSXExpressionContainer ${text}:not(${exclusions})`,
        `${banned} > JSXExpressionContainer ${template}`,
        `${directSlot} > ${text}`,
        `${nestedSlot} > ${text}`,
        `${slotCall} ${text}:not(${exclusions})`,
        `${slotCall} ${template}`,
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
