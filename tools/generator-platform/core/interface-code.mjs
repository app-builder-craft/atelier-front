import { visualRules } from './interface-visual.mjs';
import { INTERFACE_GUIDE } from './interface-guide.mjs';
import { RELAY_API_PREFIX } from './socle-names.mjs';
const messages = new Map(
    INTERFACE_GUIDE.filter((entry) => entry.level === 'E').map((entry) => [
        entry.id,
        entry.message,
    ])
);
function message(id) {
    if (!messages.has(id)) throw new Error('INTERFACE_RULE_SOURCE ' + id);
    return messages.get(id);
}
function restrict(id, ...selectors) {
    return selectors.map((selector) => ({ selector, message: message(id) }));
}

// Noms canoniques importés ou globaux. Un paramètre homonyme ne masque
// la racine que dans la fonction qui le déclare, y compris ses fermetures.
export function unitInversionOptions() {
    const selectors = ['it', 'test'].flatMap((name) => {
        const identifier = `Identifier[name="${name}"]`;
        const local = `[local.name="${name}"]`;
        const binding = `*:matches(${identifier}, :has(${identifier}))`;
        const shadow = [
            `ImportDeclaration[source.value!="vitest"] > *${local}`,
            `ImportDeclaration[source.value="vitest"] > *${local}:not(ImportSpecifier[imported.name=/^(?:it|test)$/])`,
            `VariableDeclarator > ${binding}.id`,
            `:matches(FunctionDeclaration, FunctionExpression, ClassDeclaration, ClassExpression)[id.name="${name}"]`,
            `CatchClause > ${binding}.param`,
        ].join(',');
        const program = `Program:not(:has(${shadow}))`;
        // Le sélecteur > dans :has limite la recherche aux paramètres
        // directs, sans prendre ceux d’une fonction imbriquée.
        const visible = `:not(:function:has(> ${binding}.params) *)`;
        const runner = `[object.type="Identifier"][object.name="${name}"]`;
        const chain =
            'MemberExpression[object.type="MemberExpression"]' +
            `[object.object.type="Identifier"][object.object.name="${name}"]` +
            ':matches([object.computed=false][object.property.name=/^(?:concurrent|sequential)$/],' +
            '[object.computed=true][object.property.value=/^(?:concurrent|sequential)$/])';
        return [
            `${program} :matches(MemberExpression${runner},${chain})${visible}` +
                ':matches([computed=false][property.name="fails"],' +
                '[computed=true][property.value="fails"]) > *.property',
            `${program} CallExpression[callee.type="Identifier"][callee.name="${name}"]${visible}` +
                ' > ObjectExpression.arguments:nth-child(2)' +
                ' > Property[value.type="Literal"][value.value=type(boolean)][value.value=true]' +
                ':matches([computed=false][key.name="fails"],[key.value="fails"]) > *.key',
        ];
    });
    return restrict('inversion', `:matches(${selectors.join(',')})`);
}

const globalGroups = {
    fenêtre: [
        'window',
        'self',
        'globalThis',
        'Window',
        'top',
        'parent',
        'frames',
        'opener',
        'frameElement',
    ],
    requête: [
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'EventSource',
        'WebTransport',
    ],
    agent: ['Worker', 'SharedWorker'],
    navigation: ['open', 'history', 'navigation'],
    stockage: [
        'localStorage',
        'sessionStorage',
        'indexedDB',
        'caches',
        'cookieStore',
    ],
    journal: ['console'],
    cssom: ['CSSStyleSheet'],
};
const globals = Object.entries(globalGroups).flatMap(([id, names]) =>
    names.map((name) => ({ name, message: message(id) }))
);
const forbiddenNames = globals.map((item) => item.name).join('|');
const properties = {
    beacon: ['sendBeacon', 'serviceWorker'],
    cookie: ['cookie'],
    'html-code': ['innerHTML', 'outerHTML', 'insertAdjacentHTML'],
    cssom: [
        'styleSheets',
        'adoptedStyleSheets',
        'insertRule',
        'deleteRule',
        'replaceSync',
    ],
    'style-dom': ['attributeStyleMap'],
};
const restrictedProperties = Object.entries(properties).flatMap(([id, names]) =>
    names.map((property) => ({ property, message: message(id) }))
);
const network = String.raw`^(?:axios(?:\x2f.*)?|rxjs\x2f(?:ajax|fetch|webSocket|internal)(?:\x2f.*)?)$`;
const navigation = restrict(
    'navigation',
    'AssignmentExpression[left.type="Identifier"][left.name="location"]',
    'AssignmentExpression[left.object.name="location"]',
    'AssignmentExpression[left.object.name=/^(?:document|window)$/][left.property.name="location"]',
    'AssignmentExpression[left.object.object.name=/^(?:document|window)$/][left.object.property.name="location"]',
    'CallExpression[callee.object.name="location"][callee.property.name=/^(?:assign|replace)$/]',
    'CallExpression[callee.object.object.name=/^(?:window|document)$/][callee.object.property.name="location"][callee.property.name=/^(?:assign|replace)$/]'
);
const host = "Property:matches([key.name='host'], [key.value='host'])";
const stylePath = String.raw`^\.\x2f[\w-]+(?:\.[\w-]+)*\.css$`;
const styleArray =
    'Decorator ObjectExpression > Property:matches([key.name="styleUrls"],[key.value="styleUrls"])';
const angularCode = [
    ...restrict(
        'hôte',
        'Decorator > CallExpression > ObjectExpression > Property[computed=true]',
        `Decorator ${host} > ObjectExpression > Property[value.type!='Literal']`,
        `Decorator ${host} > :not(ObjectExpression).value`,
        `Decorator ${host} > ObjectExpression > :matches(SpreadElement,Property[computed=true])`,
        `Decorator ${host} > ObjectExpression > Property > Literal.value[value=/\\$event|window:|document:|body:/]`
    ),
    ...restrict(
        'écouteur',
        "Decorator[expression.callee.name='HostListener'] > CallExpression > ArrayExpression > Literal[value=/\\$event/]"
    ),
    ...restrict(
        'confiance',
        'MemberExpression[property.name=/^bypassSecurityTrust/]'
    ),
    ...restrict(
        'privée',
        'MemberExpression[property.name=/^ɵ/]',
        'ImportDeclaration[source.value=/^@angular\\x2f/] > ImportNamespaceSpecifier'
    ),
    ...restrict(
        'angular-inline-styles',
        'Decorator ObjectExpression > Property:matches([key.name="styles"],[key.value="styles"])'
    ),
    ...restrict(
        'angular-style-url',
        `Decorator ObjectExpression > Property:matches([key.name="styleUrl"],[key.value="styleUrl"]):not([value.type="Literal"][value.value=/${stylePath}/])`,
        `${styleArray}[value.type!="ArrayExpression"]`,
        `${styleArray} > ArrayExpression.value > :not(Literal[value=/${stylePath}/])`
    ),
    ...restrict(
        'style-hôte',
        `Decorator ${host} > ObjectExpression > Property[key.value=/style/i]`
    ),
];
const visual = visualRules(restrict);
const code = [
    ...visual.code,
    ...navigation,
    ...restrict(
        'ambiante',
        `VariableDeclaration[declare=true] > VariableDeclarator[id.name=/^(?:${forbiddenNames})$/]`,
        `TSDeclareFunction[id.name=/^(?:${forbiddenNames})$/]`,
        `ClassDeclaration[declare=true][id.name=/^(?:${forbiddenNames})$/]`
    ),
    ...restrict(
        'transport',
        `ImportExpression[source.value=/${network}/]`,
        `ImportExpression > TemplateLiteral > TemplateElement[value.cooked=/${network}/]`
    ),
    ...restrict(
        'clé-meta',
        'Property:matches([key.name=/^(?:httpEquiv|http-equiv)$/i],[key.value=/^(?:httpEquiv|http-equiv)$/i])'
    ),
    ...restrict(
        'html-code',
        ...['name', 'value'].map(
            (key) =>
                `Property[key.${key}=/^(${properties['html-code'].join('|')})$/]`
        )
    ),
    ...restrict('cadre', 'MemberExpression[property.name="srcdoc"]'),
    ...restrict('vue', 'MemberExpression[property.name="defaultView"]'),
    ...restrict(
        'création',
        'CallExpression[callee.property.name=/^createElement(?:NS)?$/] > Literal[value=/^(?:style|link|base|meta|font)$/i]'
    ),
    ...restrict('style-dom', 'MemberExpression[property.name="style"]'),
    ...restrict('mode-code', 'Literal[value=/prefers-color-scheme/i]'),
    ...restrict(
        'adresse',
        String.raw`Literal[value=/^(?:(?:https?|wss?):)?\x2f\x2f/i]`,
        String.raw`TemplateElement[value.cooked=/^(?:(?:https?|wss?):)?\x2f\x2f/i]`
    ),
    ...restrict(
        'relais',
        ...['Literal[value', 'TemplateElement[value.cooked'].map(
            (prefix) =>
                `${prefix}=/^${RELAY_API_PREFIX.replace('/', '\\x2f')}(?:\\x2f|$)/]`
        )
    ),
];
const addresses = String.raw`^(?:src|srcset|ngSrc|ngSrcset|action|formaction|poster|data|ping|background)$`;
const absolute = String.raw`^(?:(?:https?|wss?):)?\x2f\x2f`;
const relay = '^' + RELAY_API_PREFIX.replace('/', '\\x2f') + '(?:\\x2f|$)';
const html = [
    ...visual.html,
    ...restrict(
        'adresse-vue',
        `TextAttribute[name=/${addresses}/i][value=/${absolute}/i]`,
        `Element[name=/^(?::svg:)?(?:use|image|feImage)$/i] > TextAttribute[name=/^(?:href|xlink:href|:xlink:href)$/i][value=/${absolute}/i]`
    ),
    ...restrict(
        'relais-lien',
        `TextAttribute[name=/^(?:href|${addresses})$/i][value=/${relay}/]`
    ),
    ...restrict('script-url', 'TextAttribute[value=/^javascript:/i]'),
    ...restrict(
        'html-vue',
        'BoundAttribute[name=/^innerHTML$/i]',
        `:matches(PropertyRead, SafePropertyRead)[name=/^(${properties['html-code'].join('|')})$/]`,
        `:matches(KeyedRead, SafeKeyedRead) > LiteralPrimitive[value=/^(${properties['html-code'].join('|')})$/]`
    ),
    ...restrict(
        'template-style-text',
        String.raw`Program[value=/<(?:style|link)(?=[\s\x2f>])/i]:not(:has(Element[name=/(?:^|:)(?:style|link)$/i]))`
    ),
    ...restrict(
        'événement',
        ':matches(PropertyRead,SafePropertyRead)[name=/^(?:view|ownerDocument|defaultView|getRootNode)$/]'
    ),
    ...restrict(
        'redirection',
        'Element[name=/^meta$/i] > :matches(TextAttribute,BoundAttribute)[name=/^http-equiv$/i]'
    ),
    ...restrict(
        'cadre',
        'Element[name=/^iframe$/i] > :matches(TextAttribute,BoundAttribute)[name=/^srcdoc$/i]'
    ),
    ...restrict('base', 'Element[name=/^base$/i]'),
    ...restrict(
        'template-style-element',
        'Element[name=/(?:^|:)(?:style|link)$/i]'
    ),
    ...restrict(
        'opener',
        String.raw`TextAttribute[name="rel"][value=/\bopener\b/i]`
    ),
];
const jsx = [
    ...visual.jsx,
    ...restrict(
        'adresse-vue',
        `JSXAttribute[name.name=/${addresses}/i][value.value=/${absolute}/i]`
    ),
    ...restrict(
        'relais-lien',
        `JSXAttribute[name.name=/^(?:href|${addresses})$/i][value.value=/${relay}/]`
    ),
    ...restrict(
        'html-jsx',
        'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
        'Property[key.name="dangerouslySetInnerHTML"]'
    ),
    ...restrict('style-ligne', 'JSXAttribute[name.name="style"]'),
    ...restrict(
        'redirection',
        'JSXOpeningElement[name.name="meta"] > JSXAttribute[name.name=/^(?:httpEquiv|http-equiv)$/i]'
    ),
    ...restrict('cadre', 'JSXAttribute[name.name=/^srcDoc$/i]'),
    ...restrict('base', 'JSXOpeningElement[name.name="base"]'),
    ...restrict(
        'template-style-element',
        'JSXOpeningElement[name.name=/^(?:style|link)$/]'
    ),
    ...restrict(
        'opener',
        String.raw`JSXAttribute[name.name="rel"][value.value=/\bopener\b/i]`
    ),
];
export function codeRules(profile) {
    const angular = profile === 'angular-pwa';
    return {
        code: angular ? [...code, ...angularCode] : code,
        html,
        jsx,
        patterns: [
            { regex: network, message: message('transport') },
            ...(angular
                ? [
                      {
                          regex: '^@angular/common/http(?:/|$)',
                          message: message('http-angular'),
                      },
                      {
                          regex: '^@angular/',
                          importNamePattern: '^[ɵ_]',
                          message: message('privée'),
                      },
                  ]
                : []),
        ],
        paths: angular
            ? [
                  {
                      name: '@angular/common',
                      importNames: ['XhrFactory'],
                      message: message('http-angular'),
                  },
              ]
            : [],
        rules: {
            'no-restricted-globals': [
                'error',
                { globals, checkGlobalObject: true },
            ],
            'no-restricted-properties': ['error', ...restrictedProperties],
            'no-script-url': 'error',
            '@typescript-eslint/no-deprecated': 'error',
            '@typescript-eslint/ban-ts-comment': [
                'error',
                {
                    'ts-check': true,
                    'ts-ignore': true,
                    'ts-expect-error': true,
                    'ts-nocheck': true,
                },
            ],
        },
    };
}
