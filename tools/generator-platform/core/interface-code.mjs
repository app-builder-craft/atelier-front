import { focusTemplate, focusView } from './interface-focus.mjs';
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
        'RTCPeerConnection',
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
    stockage: ['localStorage', 'sessionStorage', 'indexedDB', 'cookieStore'],
    vue: ['defaultView', 'contentWindow', 'contentDocument'],
    cadre: ['srcdoc'],
    'html-code': [
        'innerHTML',
        'outerHTML',
        'insertAdjacentHTML',
        'setHTMLUnsafe',
        'parseHTMLUnsafe',
        'createContextualFragment',
    ],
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
const htmlNames = properties['html-code'].join('|');
// La destination du navigateur, écrite par son nom, par `document` ou par le
// document injecté (`this.document`, `inject(DOCUMENT)`). Une propriété métier
// nommée `location` reste libre, y compris `location.replace(avant, après)`.
const destination = [
    '[left.object.object.name=/^(?:document|window)$/][left.object.property.name="location"]',
    '[left.object.property.name="location"]:matches([left.property.name="href"],[left.property.value="href"])',
    '[left.property.name="location"]:matches([left.object.name=/^(?:document|window)$/],[left.object.property.name="document"],[left.object.arguments.0.name="DOCUMENT"])',
    '[left.object.name="location"]',
    '[left.type="Identifier"][left.name="location"]',
];
const departure =
    ':matches([callee.object.name="location"],[callee.object.property.name="location"])';
const navigation = restrict(
    'navigation',
    `AssignmentExpression:matches(${destination.join(',')})`,
    `CallExpression${departure}:matches([callee.property.name="assign"],[callee.property.value="assign"])`,
    `CallExpression${departure}[arguments.length=1]:matches([callee.property.name="replace"],[callee.property.value="replace"])`
);
// Noms propres au DOM, sans usage métier, puis noms ordinaires qui ne mènent
// à la fenêtre que depuis l'événement (L10-2 à L10-4).
const domPath =
    'ownerDocument|defaultView|getRootNode|composedPath|contentWindow|contentDocument';
const windowPath = 'view|navigation|location|opener|parent|top';
const eventAccess = [
    String.raw`\$event[\s\S]*(?:\.|\?\.)\s*(?:${domPath}|${windowPath})\b`,
    String.raw`\$event[\s\S]*\[`,
];
const eventRead = 'PropertyRead[name="$event"]';
const reads = ':matches(PropertyRead,SafePropertyRead)';
const keyedReads = ':matches(KeyedRead,SafeKeyedRead)';
const host = "Property:matches([key.name='host'], [key.value='host'])";
const decorated = (name) =>
    `Decorator[expression.callee.name="${name}"] > CallExpression`;
const hostListener = decorated('HostListener');
const hostBinding = decorated('HostBinding');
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
        ...eventAccess.map(
            (access) =>
                `Decorator ${host} > ObjectExpression > Property > Literal.value[value=/${access}/]`
        ),
        `${hostBinding} > :not(Literal, Identifier[name="HostBinding"])`
    ),
    ...restrict(
        'écouteur',
        ...eventAccess.map(
            (access) =>
                `${hostListener} > ArrayExpression > Literal[value=/${access}/]`
        ),
        `${hostListener} > ArrayExpression > :not(Literal)`,
        `${hostListener} > :not(Literal, ArrayExpression, Identifier[name="HostListener"])`
    ),
    ...restrict(
        'confiance',
        'MemberExpression:matches([property.name=/^bypassSecurityTrust/],[property.value=/^bypassSecurityTrust/])',
        'ObjectPattern > Property[key.name=/^bypassSecurityTrust/]'
    ),
    ...restrict(
        'http-angular',
        String.raw`ImportExpression[source.value=/^@angular\x2fcommon\x2fhttp(?:\x2f|$)/]`
    ),
    ...restrict(
        'style-dom',
        'CallExpression[callee.property.name="setStyle"][arguments.length>2]'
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
        `Decorator ${host} > ObjectExpression > Property:matches([key.name=/^style$/i],[key.value=/^(?:style|\\[(?:attr\\.)?style(?:\\.[^\\]]*)?\\]|\\[ngStyle\\])$/i])`,
        `${hostBinding} > Literal[value=/^(?:attr\\.)?style(?:\\.|$)/i]`,
        'PropertyDefinition[key.name="style"] > Decorator[expression.callee.name="HostBinding"][expression.arguments.length=0]'
    ),
];
const createElement =
    'CallExpression:matches([callee.name=/^createElement(?:NS)?$/],[callee.property.name=/^createElement(?:NS)?$/])';
// `setAttribute(nom, valeur)` du DOM, `setAttribute(élément, nom, valeur)` de
// Renderer2 et `setAttributeNS(espace, nom, valeur)`.
const setAttribute = (name) =>
    'CallExpression[callee.property.name=/^setAttribute(?:NS)?$/]' +
    `:matches([arguments.0.value=/^${name}$/i],[arguments.length>2][arguments.1.value=/^${name}$/i])`;
const reactCode = [
    ...restrict(
        'html-jsx',
        'Property:matches([key.name="dangerouslySetInnerHTML"],[key.value="dangerouslySetInnerHTML"])'
    ),
    ...restrict(
        'cadre',
        'Property:matches([key.name=/^srcDoc$/i],[key.value=/^srcDoc$/i])'
    ),
    ...restrict(
        'style-ligne',
        `${createElement} > ObjectExpression > Property:matches([key.name="style"],[key.value="style"])`,
        'JSXSpreadAttribute > ObjectExpression > Property:matches([key.name="style"],[key.value="style"])'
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
    // Le paqueteur intègre ce module sans qu'aucun contrôle ne le lise.
    ...restrict(
        'évaluation',
        ':matches(ImportDeclaration,ImportExpression,ExportNamedDeclaration,ExportAllDeclaration)[source.value=/^\\s*(?:data|blob):/i]'
    ),
    ...restrict(
        'clé-meta',
        'Property:matches([key.name=/^(?:httpEquiv|http-equiv)$/i],[key.value=/^(?:httpEquiv|http-equiv)$/i])'
    ),
    ...restrict(
        'html-code',
        `Property[key.name=/^(?:${htmlNames})$/]:not(ObjectPattern > Property)`,
        `Literal[value=/^\\[?(?:${htmlNames})\\]?$/]:not(MemberExpression > Literal.property)`
    ),
    ...restrict('cadre', setAttribute('srcdoc')),
    ...restrict(
        'création',
        `${createElement} > Literal[value=/^(?:style|link|base|meta|font)$/i]`
    ),
    ...restrict(
        'style-dom',
        'MemberExpression:matches([computed=false][property.name="style"],[property.value="style"])',
        'VariableDeclarator > ObjectPattern > Property[key.name="style"]',
        setAttribute('style')
    ),
    ...restrict('mode-code', 'Literal[value=/prefers-color-scheme/i]'),
    ...restrict(
        'adresse',
        String.raw`Literal[value=/^(?:(?:https?|wss?):)?\x2f\x2f/i]:not(JSXAttribute > Literal)`,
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
const script = String.raw`^\s*javascript:`;
// Le document porte `<base>` : un fragment seul désigne l'accueil. Une image
// SVG, elle, désigne son propre document (`<use href="#a">`).
const fragment = String.raw`^\s*#`;
// Un littéral lié ou le début d'une interpolation fixe la même adresse que
// l'attribut statique.
function attributes(filter, pattern, parent = '') {
    return [
        `${parent}TextAttribute${filter}[value=/${pattern}/i]`,
        `${parent}BoundAttribute${filter} LiteralPrimitive[value=/${pattern}/i]`,
        `${parent}BoundAttribute${filter} Interpolation[strings.0=/${pattern}/i]`,
        `${parent}BoundAttribute${filter} TemplateLiteralElement[text=/${pattern}/i]`,
    ];
}
const html = [
    ...visual.html,
    ...restrict(
        'adresse-vue',
        ...attributes(`[name=/${addresses}/i]`, absolute),
        ...attributes(
            '[name=/^(?:href|xlink:href|:xlink:href)$/i]',
            absolute,
            'Element[name=/^(?::svg:)?(?:use|image|feImage)$/i] > '
        )
    ),
    ...restrict(
        'relais-lien',
        ...attributes(`[name=/^href$|${addresses}/i]`, relay)
    ),
    ...restrict('script-url', ...attributes('', script)),
    ...restrict(
        'html-vue',
        'BoundAttribute[name=/^innerHTML$/i]',
        `${reads}[name=/^(?:${htmlNames})$/]`,
        `${keyedReads} > LiteralPrimitive[value=/^(?:${htmlNames})$/]`
    ),
    ...restrict(
        'template-style-text',
        String.raw`Program[value=/<(?:style|link)(?=[\s\x2f>])/i]:not(:has(Element[name=/(?:^|:)(?:style|link)$/i]))`
    ),
    ...restrict(
        'événement',
        `${reads}[name=/^(?:${domPath})$/]`,
        `${keyedReads} > LiteralPrimitive[value=/^(?:${domPath})$/]`,
        `${reads}[name=/^(?:${windowPath})$/]:has(${eventRead})`,
        `${keyedReads} > :matches(${eventRead}, :has(${eventRead})).receiver`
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
    ...restrict('focus-zone', ...focusTemplate),
];
const jsx = [
    ...visual.jsx,
    ...restrict(
        'adresse-vue',
        `JSXAttribute[name.name=/${addresses}/i][value.value=/${absolute}/i]`,
        `JSXOpeningElement[name.name=/^(?:use|image|feImage)$/] > JSXAttribute:matches([name.name=/^(?:href|xlinkHref)$/],[name.name.name="href"])[value.value=/${absolute}/i]`
    ),
    ...restrict(
        'relais-lien',
        `JSXAttribute[name.name=/^(?:href|${addresses})$/i][value.value=/${relay}/]`
    ),
    ...restrict(
        'html-jsx',
        'JSXAttribute[name.name="dangerouslySetInnerHTML"]'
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
    ...restrict('focus-zone', ...focusView),
];
// Rendue dans la configuration de l'application, jamais dans l'espace du produit
// (`codeRules`) : `update-app` ne change pas l'espace, et une règle qui y entre
// ne rejoindrait aucune application existante.
export const anchorRules = (profile) =>
    profile === 'angular-pwa'
        ? [
              ...restrict(
                  'fragment-seul',
                  ...attributes(
                      '[name=/^href$/i]',
                      fragment,
                      'Element[name=/^(?:a|area)$/i] > '
                  )
              ),
          ]
        : [
              ...restrict(
                  'fragment-seul',
                  ...[
                      `[value.value=/${fragment}/]`,
                      ` > JSXExpressionContainer Literal[value=/${fragment}/]`,
                      ` > JSXExpressionContainer TemplateElement:first-child[value.raw=/${fragment}/]`,
                  ].map(
                      (value) =>
                          `JSXOpeningElement[name.name=/^(?:a|area)$/] > JSXAttribute[name.name="href"]${value}`
                  )
              ),
          ];
export function codeRules(profile) {
    const angular = profile === 'angular-pwa';
    return {
        code: [...code, ...(angular ? angularCode : reactCode)],
        // La vue de la pile, elle seule.
        ...(angular ? { html } : { jsx }),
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
            'no-eval': 'error',
            'no-new-func': 'error',
            'no-script-url': 'error',
            '@typescript-eslint/no-deprecated': 'error',
            '@typescript-eslint/no-unused-destructure-type-properties': 'error',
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
