import angular from 'angular-eslint';
import axe from 'axe-core';

const aria = Object.entries(axe.utils.getStandards().ariaAttrs)
    .filter(([, { type }]) => type !== 'string')
    .map(([name]) => name);
const ignoredAttributes = [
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
const literal = `LiteralPrimitive[value=${LETTER_PATTERN}]:not(${comparison} > LiteralPrimitive)`;
const template = `TemplateLiteralElement[text=${LETTER_PATTERN}]:not(${comparison} > TemplateLiteral > TemplateLiteralElement)`;
const block =
    ':matches(IfBlockBranch[expressionAlias], ForLoopBlock) > *.expression';

const restriction = (selector, message) => ({ selector, message });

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
        ignoreAttributes: ignoredAttributes,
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
            `:matches(BoundText, LetDeclaration, BoundAttribute[name!=/^(?:${ignoredAttributes.join('|')})$/]) ${template}`,
            'Traduire le texte du littéral de gabarit.'
        ),
        restriction(
            `BoundText ${literal}`,
            'Traduire le texte littéral interpolé.'
        ),
        restriction(
            `BoundAttribute[name!=/^(?:${ignoredAttributes.join('|')})$/] ${literal}`,
            'Traduire le libellé littéral lié.'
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

export function angularTextLintGroups(layer, imports = '', code = '') {
    return `
    {
        files: ['**/*.html'],
        ${layer === 'coque' ? "ignores: ['**/src/index.html']," : ''}
        rules: {
            '@angular-eslint/template/i18n': ['error', TEXT_RULES.angularTemplate],
            'no-restricted-syntax': ['error', ...TEXT_RULES.angularHtml${code ? `, ...${code}.html` : ''}],${code ? `\n            '@angular-eslint/template/no-any': 'error',\n            '@angular-eslint/template/no-outerhtml': 'error',\n            '@angular-eslint/template/no-inline-styles': 'error',` : ''}
        },
    },
    {
        files: ['**/*.ts'],
        rules: {
            'no-restricted-syntax': ['error', ${angularTypeScriptSyntax(layer, imports, code)}],
        },
    },`;
}
