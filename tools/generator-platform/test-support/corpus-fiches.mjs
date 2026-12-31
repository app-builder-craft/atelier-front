// Une faute par fiche bloquante que ni les sondes du lot 10 ni les
// écritures courantes n'exercent. Le corpus exige que chaque fiche refuse
// réellement une écriture sur chaque pile où elle est publiée.
import { refus } from './corpus-verdict.mjs';

const rule = (body) => `.a {\n    ${body};\n}\n`;
const component = (metadata) =>
    `import { Component } from '@angular/core';\n@Component({ selector: 'app-a', ${metadata} })\nexport class A {\n    readonly pret = true;\n}\n`;

const both = [
    ['ts', 'référence', '/// <reference lib="dom" />\nexport const a = 1;\n'],
    ['ts', 'frontière', "export * from '@socle/other';\n"],
    ['ts', 'client', "import '@socle-client/other/a';\n"],
    ['ts', 'coque', "import '@socle-coque/app';\n"],
    [
        'ts',
        'vite-glob',
        "export const a: unknown = import.meta.glob('./*.ts');\n",
        'meta',
        'any',
    ],
    [
        'ts',
        'vite-worker',
        "export const a = new Worker(new URL('./w.ts', import.meta.url));\n",
        'meta',
        'agent',
    ],
    ['ts', 'meta', 'export const a = import.meta.url;\n'],
    [
        'ts',
        'any',
        'export const a = (valeur: any): string => String(valeur);\n',
    ],
    [
        'ts',
        'destructuration',
        'export const lire = ({ titre }: { titre: string; texte?: string }) => titre;\n',
    ],
    ['ts', 'directives', '// @ts-nocheck\nexport const a = 1;\n'],
    ['ts', 'cookie', 'export const a = document.cookie;\n'],
    ['ts', 'clé-meta', "export const a = { httpEquiv: 'refresh' };\n"],
    ['ts', 'débogueur', 'export function f(): void {\n    debugger;\n}\n'],
    ['ts', 'journal', "console.info('a');\nexport {};\n"],
    ['ts', 'couleur-code', "export const encre = '#c00';\n"],
    [
        'ts',
        'mode-code',
        "export const m = matchMedia('(prefers-color-scheme: dark)');\n",
    ],
    ['ts', 'cssom', 'document.adoptedStyleSheets = [];\nexport {};\n'],
    ['css', 'arrondi', rule('border-radius: 3px')],
    ['css', 'famille', rule('font-family: Arial')],
    ['css', 'focus-reserved', rule('outline: none')],
    ['css', 'fonction', rule('color: rgb(1 2 3)')],
    ['css', 'hex', rule('color: #f00')],
    ['css', 'mode-css', rule('color-scheme: dark')],
    ['css', 'nom', rule('color: red')],
    ['css', 'rôle', rule('color: var(--socle-color-primay)')],
    ['css', 'système', rule('color: CanvasText')],
    ['css', 'échelle', rule('font-size: 13px')],
    ['css', 'élévation', rule('box-shadow: 0 1px 2px')],
];
const angular = [
    ['ts', 'angular-inline-template', component("template: ''")],
    ['ts', 'angular-template-url', component("templateUrl: '../a.html'")],
    [
        'ts',
        'angular-inline-styles',
        component("templateUrl: './a.html', styles: ''"),
    ],
    [
        'ts',
        'angular-style-url',
        component("templateUrl: './a.html', styleUrl: '../a.css'"),
    ],
    [
        'ts',
        'sélecteur-angular',
        component("templateUrl: './a.html'").replace('app-a', 'mauvaisNom'),
    ],
    ['ts', 'compilateur-statique', "import '@angular/compiler';\n"],
    [
        'ts',
        'compilateur-dynamique',
        "export const a: unknown = await import('@angular/compiler');\n",
    ],
    [
        'ts',
        'privée',
        "import { ɵgetDOM } from '@angular/common';\nexport const a = ɵgetDOM;\n",
    ],
    [
        'ts',
        'icu',
        'export const a = (n: number): string => $localize`:@@a:{${n}:n:, plural, other {x}}`;\n',
    ],
    ['ts', 'création', "export const a = document.createElement('style');\n"],
    ['html', 'traduction', '<p>Bonjour</p>\n'],
    ['html', 'attribut', '<app-a [libelle]="\'Bonjour\'" />\n'],
    ['html', 'bloc', "@for (a of ['Bonjour']; track a) {\n<hr />\n}\n"],
    ['html', 'déclaration', "@let a = 'Bonjour';\n<p>{{ a }}</p>\n"],
    ['html', 'gabarit', '<p>{{ `Bonjour ${nom}` }}</p>\n'],
    ['html', 'interpolation', "<p>{{ 'Bonjour' }}</p>\n"],
    ['html', 'any-html', '<p>{{ $any(a).b }}</p>\n'],
    ['html', 'html-extérieur', '<p [outerHTML]="a"></p>\n'],
    ['html', 'cadre', '<iframe [title]="t" [srcdoc]="a"></iframe>\n'],
    ['html', 'alternative', '<img src="a.png" />\n'],
    [
        'html',
        'clavier',
        '<p (click)="agir()">{{ t }}</p>\n',
        '@angular-eslint/template/interactive-supports-focus',
    ],
    ['html', 'base', '<base href="/" />\n'],
    ['html', 'opener', '<a href="/a" rel="opener">{{ t }}</a>\n'],
    [
        'html',
        'héritage-html',
        '<table><tr><td bgcolor="red"></td></tr></table>\n',
    ],
    ['html', 'ombre-svg', '<svg><filter><feDropShadow /></filter></svg>\n'],
    [
        'html',
        'police-présentation',
        '<svg><text font-size="12">{{ t }}</text></svg>\n',
    ],
    ['html', 'presentation-css-value', '<svg><rect fill="#c00" /></svg>\n'],
];
const react = [
    ['tsx', 'texte-jsx', '<p>Bonjour</p>'],
    ['tsx', 'alternative', '<img src="a.png" />'],
    [
        'tsx',
        'clavier',
        '<p onClick={() => { p.agir(1); }}>{p.t}</p>',
        'jsx-a11y-x/no-noninteractive-element-interactions',
    ],
    ['tsx', 'base', '<base href="/" />'],
    ['tsx', 'opener', '<a href="/a" rel="opener">{p.t}</a>'],
    ['tsx', 'ombre-svg', '<svg><filter><feDropShadow /></filter></svg>'],
    [
        'tsx',
        'police-présentation',
        '<svg><text fontSize="12">{p.t}</text></svg>',
    ],
];

// Fiches publiées dont la faute se constate par un autre contrôle.
export const ELSEWHERE = {
    'angular-pwa': {
        'neutralisation-css':
            'une désactivation ne retire aucun diagnostic : interface-m7-style',
    },
    'react-spa': {
        'neutralisation-css':
            'une désactivation ne retire aucun diagnostic : interface-m7-style',
        'héritage-html':
            'attribut et élément refusés par TypeScript : interface-m7-code',
        'presentation-css-value': 'un littéral JSX est vu par couleur-code',
    },
};

const rows = (profile, list) =>
    list.map(([file, fiche, text, ...voisines]) => ({
        id: `fiche ${fiche}`,
        profile,
        file: 'x.' + file,
        text,
        verdict: refus(fiche, ...voisines),
    }));
export const FAULTS = Object.freeze([
    ...rows(undefined, both),
    ...rows('angular-pwa', angular),
    ...rows('react-spa', react),
]);
