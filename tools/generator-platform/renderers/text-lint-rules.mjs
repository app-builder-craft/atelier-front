import angular from 'angular-eslint';
import axe from 'axe-core';
import {
    BUTTON_INPUT,
    READ_ARIA,
    technicalAttributes,
} from './native-text-attributes.mjs';

const aria = Object.keys(axe.utils.getStandards().ariaAttrs).filter(
    (name) => !READ_ARIA.includes(name)
);
// Attributs techniques sur TOUT élément, composant compris. Ceux de HTML et
// de SVG (`technical`) ne le sont que sur un élément natif : un composant peut
// donner à lire une entrée du même nom.
export const ignoredAttributes = [
    ...new Set([
        ...angular.templatePlugin.rules.i18n.meta.defaultOptions[0]
            .ignoreAttributes,
        ...aria,
        // RouterLinkActive supplies the same enum as aria-current.
        'ariaCurrentWhenActive',
    ]),
].sort();

export const LETTER_PATTERN = '/\\p{L}/u';

// Seuls les opérandes directs d'une comparaison sont techniques.
// Une concaténation ou une branche de ternaire peut fournir le libellé.
const comparison = 'Binary[operation=/^(?:===|!==|==|!=|<|<=|>|>=)$/]';
// Le format d'un tube d'Angular (F21) : `date: 'mediumDate'`, un code de
// devise. Un format qui cite un mot (`"d 'de' MMMM"`) reste un texte.
const format = [
    'BindingPipe[name=/^(?:date|number|percent)$/] > LiteralPrimitive.args',
    // Le code de la devise, puis la langue ; l'affichage peut être un texte.
    'BindingPipe[name="currency"] > LiteralPrimitive.args:matches(:first-child, :nth-child(4))',
    'BindingPipe[name="currency"] > LiteralPrimitive.args[value=/^(?:code|symbol|symbol-narrow)$/]',
]
    .map((selector) => `${selector}:not([value=/'/])`)
    .join(', ');
const literal = `LiteralPrimitive[value=${LETTER_PATTERN}]:not(${comparison} > LiteralPrimitive, ${format})`;
const template = `TemplateLiteralElement[text=${LETTER_PATTERN}]:not(${comparison} > TemplateLiteral > TemplateLiteralElement)`;
const block =
    ':matches(IfBlockBranch[expressionAlias], ForLoopBlock) > *.expression';

const restriction = (selector, message) => ({ selector, message });

const { names: technical, pattern: technicalPattern } = technicalAttributes();
const component = 'Element[name=/-/]';
const button = `Element[name="input"]:has(TextAttribute[name="type"][value=${BUTTON_INPUT}])`;
const ignored = `/^(?:${ignoredAttributes.join('|')})$/`;
// Liaisons dont la valeur se lit : hors des attributs techniques, le libellé
// d'un bouton `input`, et toute entrée d'un composant.
const readBinding = `:matches(BoundAttribute[name!=${ignored}]:not([name=${technicalPattern}]), ${component} > BoundAttribute[name!=${ignored}], ${button} > BoundAttribute[name="value"])`;

const angularRuntimeCompilers = [
    '@angular/compiler',
    '@angular/platform-browser-dynamic',
];
const staticCompilerMessage =
    'Retirer l’import statique du compilateur Angular.';
const dynamicCompilerMessage =
    'Retirer le chargement dynamique du compilateur Angular.';

export const TEXT_RULES = Object.freeze({
    angularTemplate: {
        checkText: true,
        checkAttributes: true,
        checkId: true,
        requireDescription: true,
        allowMarkupInContent: true,
        checkDuplicateId: false,
        ignoreAttributes: [
            ...new Set([...ignoredAttributes, ...technical]),
        ].sort(),
    },
    angularHtml: [
        restriction(
            `${block} :matches(${literal}, ${template})`,
            'Traduire le texte littéral du bloc.'
        ),
        restriction(
            `LetDeclaration ${literal}`,
            'Traduire le texte littéral déclaré.'
        ),
        restriction(
            `:matches(BoundText, LetDeclaration, ${readBinding}) ${template}`,
            'Traduire le texte du littéral de gabarit.'
        ),
        restriction(
            `BoundText ${literal}`,
            'Traduire le texte littéral interpolé.'
        ),
        restriction(
            `${readBinding} ${literal}`,
            'Traduire le libellé littéral lié.'
        ),
        // Ce que la règle i18n ne sait pas dire : un nom natif sur un
        // composant, la valeur d'un bouton `input`.
        restriction(
            `:matches(${component} > TextAttribute[name=${technicalPattern}][name!=${ignored}], ${button} > TextAttribute[name="value"])[value=${LETTER_PATTERN}]:not([i18n], [value=/^(?:true|false)$/])`,
            'Traduire le libellé littéral de l’attribut.'
        ),
    ],
    angularCode: [
        restriction(
            'TaggedTemplateExpression[tag.name="$localize"] TemplateElement[value.raw=/,\\s*(?:plural|select)\\s*,/]',
            'Écrire les ICU dans le gabarit Angular.'
        ),
    ],
    angularCompilerImports: angularRuntimeCompilers.map((name) => ({
        name,
        message: staticCompilerMessage,
    })),
    angularInterface: [
        ...angularRuntimeCompilers.map((name) =>
            restriction(
                'ImportExpression[source.value=' + JSON.stringify(name) + ']',
                dynamicCompilerMessage
            )
        ),
        restriction(
            'Decorator ObjectExpression > Property:matches([key.name="template"], [key.value="template"])',
            'Utiliser un fichier HTML voisin pour le gabarit Angular.'
        ),
        restriction(
            'Decorator ObjectExpression > Property:matches([key.name="templateUrl"], [key.value="templateUrl"]):not([value.type="Literal"][value.value=/^\\.\\/[\\w-]+(?:\\.[\\w-]+)*\\.html$/])',
            'Indiquer un chemin HTML littéral à la racine du composant.'
        ),
    ],
});

// Table écrite dans la configuration du produit. Le vocabulaire natif tient
// sur une ligne : un nom par ligne dépasserait le poids d'une source.
export function renderedTextRules(react) {
    const names = TEXT_RULES.angularTemplate.ignoreAttributes;
    return JSON.stringify({ ...TEXT_RULES, ...react }).replace(
        JSON.stringify(names),
        () => `${JSON.stringify(names.join(' '))}.split(' ')`
    );
}

export function angularTypeScriptSyntax(layer, imports, code) {
    const interfaceRules =
        layer === 'interface'
            ? '...INTERFACE_RESTRICTED_SYNTAX, ...TEXT_RULES.angularInterface, '
            : '';
    return (
        imports +
        interfaceRules +
        '...TEXT_RULES.angularCode' +
        (code ? ', ...' + code + '.code' : '')
    );
}

// `views` : règles de gabarit propres à l'application, hors de son espace.
export function angularTextLintGroups(
    layer,
    imports = '',
    code = '',
    views = []
) {
    return `
    {
        files: ['**/*.html'],
        ${layer === 'coque' ? "ignores: ['**/src/index.html']," : ''}
        rules: {
            '@angular-eslint/template/i18n': ['error', TEXT_RULES.angularTemplate],
            'no-restricted-syntax': ['error', ...TEXT_RULES.angularHtml${code ? `, ...${code}.html, ...${JSON.stringify(views)}` : ''}],${code ? `\n            '@angular-eslint/template/no-any': 'error',\n            '@angular-eslint/template/no-outerhtml': 'error',\n            '@angular-eslint/template/no-inline-styles': 'error',` : ''}
        },
    },
    {
        files: ['**/*.ts'],
        rules: {
            'no-restricted-syntax': ['error', ${angularTypeScriptSyntax(layer, imports, code)}],
        },
    },`;
}
