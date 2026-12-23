import { routerTextAttributes } from './react-router-text-attributes.mjs';
import {
    BUTTON_INPUT,
    technicalAttributes,
} from './native-text-attributes.mjs';
import { ignoredAttributes, LETTER_PATTERN } from './text-lint-rules.mjs';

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
    // Un élément natif ne donne à lire que les attributs de la norme ; un
    // composant, toute propriété que l'auteur n'a pas dite technique.
    const native = 'JSXOpeningElement[name.name=/^[a-z][A-Za-z0-9]*$/]';
    const button = `JSXOpeningElement[name.name="input"]:has(JSXAttribute[name.name="type"] > Literal[value=${BUTTON_INPUT}])`;
    const banned = `:matches(JSXAttribute[name.name!=/^(?:${regexNames(whitelist)}|on[A-Z]\\w*|data-[\\w-]+)$/i]:not(${native} > [name.name=${technicalAttributes().pattern}]), ${button} > JSXAttribute[name.name="value"])`;
    const text = `Literal[value=${LETTER_PATTERN}]`;
    const template = `TemplateElement[value.raw=${LETTER_PATTERN}]`;
    const comparison =
        'BinaryExpression[operator=/^(?:===|!==|==|!=|<|<=|>|>=)$/]';
    const technical = `${comparison} > Literal, MemberExpression > Literal.property, Property > Literal.key, TSLiteralType > Literal`;
    const exclusions = `${technical}, [value=/^(?:true|false)$/]`;
    const container =
        ':matches(JSXElement, JSXFragment) > JSXExpressionContainer';
    const directSlot = `JSXAttribute[name.name=/^(?:${regexNames(slots)})$/]`;
    const nestedSlot = directSlot + ' > JSXExpressionContainer';
    // Suivre les expressions du slot quelle que soit leur profondeur.
    // Les attributs JSX internes (dont Navigate.to) ont leurs propres règles.
    const innerAttribute = `${nestedSlot} :matches(JSXAttribute:not(${directSlot}), JSXSpreadAttribute)`;
    const technicalTemplate = `:matches(${comparison} > TemplateLiteral, MemberExpression > TemplateLiteral.property, Property > TemplateLiteral.key, TSLiteralType > TemplateLiteral) > TemplateElement`;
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
        `${nestedSlot} ${text}:not(${technical}, JSXAttribute > Literal, ${innerAttribute} Literal)`,
        `${nestedSlot} ${template}:not(${technicalTemplate}, ${innerAttribute} TemplateElement)`,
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
