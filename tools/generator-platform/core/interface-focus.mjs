import axe from 'axe-core';
import { Linter } from 'eslint';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';

// WCAG 2.1.1 : une zone qui défile doit être atteinte au clavier. Son arrêt de
// tabulation porte un rôle de zone et un nom ; aucun autre élément sans
// interaction n'en reçoit. React juge par la règle recommandée de jsx-a11y-x,
// ouverte à ces rôles ; Angular n'a pas de règle équivalente : la sienne est
// DÉDUITE de celle de React, élément par élément, donc la même.
const ZONES = Object.freeze(['region', 'tabpanel']);
export const FOCUS_RULE = 'jsx-a11y-x/no-noninteractive-tabindex';
export const focusOptions = Object.freeze({
    ...jsxA11y.configs.recommended.rules[FOCUS_RULE][1],
    roles: ZONES,
});

// Noms dont la règle admet (ou refuse) l'arrêt de tabulation, un par ligne.
function judged(names, element, admitted) {
    const source = `<>\n${names.map(element).join('\n')}\n</>`;
    const messages = new Linter().verify(source, {
        languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { 'jsx-a11y-x': jsxA11y },
        rules: { [FOCUS_RULE]: ['error', focusOptions] },
    });
    if (messages.some(({ fatal }) => fatal))
        throw new Error('INTERFACE_FOCUS ' + messages[0].message);
    const refused = new Set(messages.map(({ line }) => names[line - 2]));
    if (!refused.size || refused.size === names.length)
        throw new Error('INTERFACE_FOCUS');
    return names.filter((name) => refused.has(name) !== admitted);
}

const standards = axe.utils.getStandards();
const union = (names) => `/^(?:${names.join('|')})$/i`;
// Un lien n'est interactif qu'avec son adresse, liée ou posée par le routeur :
// `a` n'est pas jugé.
const tags = union(
    judged(
        Object.keys(standards.htmlElms).filter((name) => name !== 'a'),
        (name) => `<${name} tabIndex={0} />`,
        false
    )
);
const roles = union(
    judged(
        Object.keys(standards.ariaRoles),
        (name) => `<div role="${name}" tabIndex={0} />`,
        true
    )
);

const zone = union(ZONES);
const named = '[name=/^aria-?label(?:ledby)?$/i]';
const either = ':matches(TextAttribute, BoundAttribute)';
const stop = (parent) => [
    `${parent} > TextAttribute[name=/^tabindex$/i][value=/^\\s*\\d/]`,
    `${parent} > BoundAttribute[name=/^tabindex$/i]:has(LiteralPrimitive[value>=0]):not(:has(Conditional))`,
];

export const focusTemplate = [
    ...stop(
        `Element[name=${tags}]:not(:has(> TextAttribute[name="role"][value=${roles}]), :has(> BoundAttribute[name="role"]))`
    ),
    ...stop(
        `Element:has(> TextAttribute[name="role"][value=${zone}]):not(:has(> ${either}${named}))`
    ),
];
export const focusView = [
    `JSXOpeningElement:has(> JSXAttribute[name.name="role"][value.value=${zone}]):not(:has(> JSXAttribute[name.name=/^aria-label(?:ledby)?$/]), :has(> JSXSpreadAttribute)) > JSXAttribute[name.name="tabIndex"]:matches([value.value=/^\\s*\\d/], [value.expression.value>=0])`,
];
