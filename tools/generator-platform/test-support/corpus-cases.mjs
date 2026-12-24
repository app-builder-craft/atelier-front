// Écritures courantes que les sondes du lot 10 ne couvrent pas : autres
// formes d'un même interdit, et écritures ordinaires qui doivent passer.
import { passe, refus } from './corpus-verdict.mjs';

const ordinaire = passe('écriture ordinaire');
const rows = (profile, file, list) =>
    list.map(([id, text, verdict]) => ({
        id: file + ' : ' + id,
        profile,
        file: 'x.' + file,
        text,
        verdict,
    }));
const fn = (args, body) =>
    `export function f(${args}): void {\n    ${body}\n}\n`;
const el = 'e: HTMLElement';
const doc = 'd: Document';

const code = rows(undefined, 'ts', [
    [
        'alias de eval',
        "const e = eval;\nexport const a: unknown = e('1');\n",
        refus('évaluation'),
    ],
    [
        'Function.call',
        "export const a: unknown = Function.call(null, 'return 1');\n",
        refus('évaluation'),
    ],
    [
        'module dans une adresse data:',
        "export const m: unknown = await import('data:text/javascript,1');\n",
        refus('évaluation'),
    ],
    ['document.write', fn('', "document.write('x');"), refus('deprecated')],
    [
        'write du document injecté',
        fn(doc, "d.write('x');"),
        refus('deprecated'),
    ],
    ["el['innerHTML']", fn(el, "e['innerHTML'] = 'x';"), refus('html-code')],
    [
        'innerHTML déstructuré',
        fn(el, 'const { innerHTML } = e;\n    void innerHTML;'),
        refus('html-code'),
    ],
    ['setHTMLUnsafe', fn(el, "e.setHTMLUnsafe('x');"), refus('html-code')],
    [
        'createContextualFragment',
        fn('r: Range', "r.createContextualFragment('x');"),
        refus('html-code'),
    ],
    [
        "setAttribute('srcdoc')",
        fn(el, "e.setAttribute('srcdoc', 'x');"),
        refus('cadre'),
    ],
    [
        "cadre['srcdoc']",
        fn('e: HTMLIFrameElement', "e['srcdoc'] = 'x';"),
        refus('cadre'),
    ],
    [
        '{ defaultView } = document',
        'const { defaultView } = document;\ndefaultView?.localStorage.clear();\nexport {};\n',
        refus('vue', 'stockage'),
    ],
    [
        'paramètre { defaultView }',
        fn('{ defaultView }: Document', 'defaultView?.focus();'),
        refus('vue'),
    ],
    [
        'defaultView imbriqué',
        fn(
            'p: { document: Document }',
            'const { document: { defaultView } } = p;\n    defaultView?.focus();'
        ),
        refus('vue'),
    ],
    [
        "document['defaultView']",
        fn('', "document['defaultView']?.focus();"),
        refus('vue'),
    ],
    [
        'cadre.contentWindow',
        fn('c: HTMLIFrameElement', "void c.contentWindow?.fetch('x');"),
        refus('vue'),
    ],
    [
        'cadre.contentDocument',
        fn('c: HTMLIFrameElement', 'c.contentDocument?.body.remove();'),
        refus('vue'),
    ],
    [
        'stockage par événement.view',
        fn('e: UIEvent', "e.view?.localStorage.setItem('k', 'v');"),
        refus('stockage'),
    ],
    [
        'location du document injecté',
        fn(doc, "d.location.href = 'x';"),
        refus('navigation'),
    ],
    [
        'this.document.location.href',
        "export class A {\n    constructor(private readonly document: Document) {}\n    f(): void {\n        this.document.location.href = 'x';\n    }\n}\n",
        refus('navigation'),
    ],
    [
        'this.document.location',
        "export class A {\n    constructor(private readonly document: Document) {}\n    f(): void {\n        this.document.location = 'x';\n    }\n}\n",
        refus('navigation'),
    ],
    [
        'location.replace(adresse)',
        fn(doc, "d.location.replace('x');"),
        refus('navigation'),
    ],
    [
        "location['assign']",
        fn('', "location['assign']('x');"),
        refus('navigation'),
    ],
    [
        "el['style']",
        fn(el, "e['style'].color = 'inherit';"),
        refus('style-dom'),
    ],
    [
        '{ style } = el',
        fn(el, "const { style } = e;\n    style.color = 'inherit';"),
        refus('style-dom'),
    ],
    [
        "setAttribute('style')",
        fn(el, "e.setAttribute('style', 'color:inherit');"),
        refus('style-dom'),
    ],
    [
        'typeof window',
        "export const a = typeof window === 'undefined';\n",
        refus('fenêtre'),
    ],

    [
        'lire location.search',
        'export const q = new URLSearchParams(location.search);\n',
        ordinaire,
    ],
    [
        'service location.back()',
        'export class A {\n    constructor(private readonly location: { back(): void }) {}\n    f(): void {\n        this.location.back();\n    }\n}\n',
        ordinaire,
    ],
    [
        'champ location, remplacer un texte',
        "export const f = (i: { location: string }): string => i.location.replace(',', ' ');\n",
        ordinaire,
    ],
    [
        'champ location du formulaire',
        "export class A {\n    filtre = { location: '' };\n    f(v: string): void {\n        this.filtre.location = v;\n    }\n}\n",
        ordinaire,
    ],
    [
        'this.view',
        "export class A {\n    view = 'liste';\n    carte(): void {\n        this.view = 'carte';\n    }\n}\n",
        ordinaire,
    ],
    [
        'champs parent, source, top',
        'export const f = (i: { parent: string; source: string; top: number }): string => i.parent + i.source + String(i.top);\n',
        ordinaire,
    ],
    [
        'variables top et parent locales',
        'export function f(parent: number): number {\n    const top = parent;\n    return top;\n}\n',
        ordinaire,
    ],
    [
        'paramètres fetch et history',
        'export function f(fetch: () => void, history: string[]): number {\n    fetch();\n    return history.length;\n}\n',
        ordinaire,
    ],
    [
        'méthode open()',
        'export class A {\n    ouvert = false;\n    open(): void {\n        this.ouvert = true;\n    }\n    f(): void {\n        this.open();\n    }\n}\n',
        ordinaire,
    ],
    [
        "setAttribute('aria-busy')",
        fn(el, "e.setAttribute('aria-busy', 'true');"),
        ordinaire,
    ],
    [
        'focus rendu',
        fn('', '(document.activeElement as HTMLElement | null)?.focus();'),
        ordinaire,
    ],
    [
        'matchMedia de largeur',
        "export const m = matchMedia('(min-width: 40rem)').matches;\n",
        ordinaire,
    ],
    ['minuterie', 'setTimeout(() => undefined, 10);\nexport {};\n', ordinaire],
    [
        'observateur de taille',
        'export const r = new ResizeObserver(() => undefined);\n',
        ordinaire,
    ],
    [
        'fichier à télécharger',
        "export function f(b: Blob): HTMLAnchorElement {\n    const a = document.createElement('a');\n    a.href = URL.createObjectURL(b);\n    return a;\n}\n",
        ordinaire,
    ],
    [
        'position et presse-papiers',
        fn(
            't: string',
            'navigator.geolocation.getCurrentPosition(() => undefined);\n    void navigator.clipboard.writeText(t);'
        ),
        ordinaire,
    ],
    [
        "comparer à 'red'",
        "export const f = (s: string): boolean => s === 'red';\n",
        ordinaire,
    ],
    [
        'mots courants qui nomment aussi une couleur',
        "export const etats = ['menu', 'mark', 'orange'];\nexport const choix = { value: 'orange', filter: 'field', content: 'window' };\n",
        ordinaire,
    ],
    [
        "mot courant dans le corps d'une fonction de couleur",
        "export const g = {\n    color: (lire: (cle: string) => string): string => {\n        return lire('menu');\n    },\n};\n",
        ordinaire,
    ],
    [
        'couleur nommée en propriété',
        "export const g = { backgroundColor: 'red' };\n",
        refus('couleur-code'),
    ],
    [
        'couleurs nommées en liste',
        "export const colors = ['red', 'navy'];\n",
        refus('couleur-code'),
    ],
    [
        'couleur nommée du canevas',
        fn('c: CanvasRenderingContext2D', "c.fillStyle = 'red';"),
        refus('couleur-code'),
    ],
    [
        "couleur nommée d'un dégradé",
        fn('g: CanvasGradient', "g.addColorStop(0, 'red');"),
        refus('couleur-code'),
    ],
    [
        'couleur nommée en gabarit',
        'export const g = { stroke: `navy` };\n',
        refus('couleur-code'),
    ],
    [
        'fonction de couleur hors de toute place',
        "export const g = ['rgb(1 2 3)'];\n",
        refus('couleur-code'),
    ],
    [
        'connexion pair à pair',
        'export const c = new RTCPeerConnection();\n',
        refus('requête'),
    ],
    [
        'événement.preventDefault()',
        fn('e: Event', 'e.preventDefault();\n    e.stopPropagation();'),
        ordinaire,
    ],
]);

const clic = (body) =>
    `<button type="button" (click)="${body}">{{ t() }}</button>\n`;
const templates = rows('angular-pwa', 'html', [
    ["$event['view']", clic("agir($event['view'])"), refus('événement')],
    ['$event par clé calculée', clic('agir($event[cle])'), refus('événement')],
    [
        '$event.composedPath()',
        clic('agir($event.composedPath())'),
        refus('événement'),
    ],
    [
        'référence de gabarit, document',
        '<button #b type="button" (click)="agir(b.ownerDocument)">{{ t() }}</button>\n',
        refus('événement'),
    ],
    [
        'référence de gabarit, cadre',
        '<iframe #c [title]="t()"></iframe>\n<button type="button" (click)="agir(c.contentWindow)">{{ t() }}</button>\n',
        refus('événement'),
    ],
    [
        '[href] javascript:',
        '<a [href]="\'javascript:void 0\'">{{ t() }}</a>\n',
        refus('script-url'),
    ],
    [
        'href précédé d’un espace',
        '<a href=" javascript:void 0">{{ t() }}</a>\n',
        refus('script-url'),
    ],
    [
        '[src] littéral externe',
        '<img [src]="\'https://exemple.invalid/x\'" alt="" />\n',
        refus('adresse-vue'),
    ],
    [
        'src interpolé externe',
        '<img src="https://{{ h }}/x" alt="" />\n',
        refus('adresse-vue'),
    ],
    [
        'lien interpolé vers le relais',
        '<a href="/api/documents/{{ id }}">{{ t() }}</a>\n',
        refus('relais-lien'),
    ],
    [
        '[href] fragment composé',
        '<a [href]="\'#\' + id">{{ t() }}</a>\n',
        refus('fragment-seul'),
    ],
    [
        '[href] adresse complète d’un élément',
        '<a [href]="frame.anchor(id)">{{ t() }}</a>\n',
        ordinaire,
    ],
    ['[innerHTML]', '<p [innerHTML]="x"></p>\n', refus('html-vue')],
    ['[style.color]', '<p [style.color]="c"></p>\n', refus('style-ligne')],

    ['view()', '<p [attr.data-vue]="view()">{{ view() }}</p>\n', ordinaire],
    ['@if (view())', '@if (view()) {\n<hr />\n}\n', ordinaire],
    ['item.view', '<p>{{ item.view }}</p>\n', ordinaire],
    ['view.set()', clic('view.set(suivante())'), ordinaire],
    ['agir($event, view())', clic('agir($event, view())'), ordinaire],
    [
        'rang reçu d’un composant',
        '<app-liste (choisi)="choisir(options()[$event])" />\n',
        ordinaire,
    ],
    [
        'détail reçu d’un composant',
        '<app-liste (choisi)="choisir($event.detail)" />\n',
        ordinaire,
    ],
    [
        'soumission',
        '<form (submit)="$event.preventDefault(); envoyer()"></form>\n',
        ordinaire,
    ],
    [
        'lien externe',
        '<a href="https://exemple.invalid/aide">{{ t() }}</a>\n',
        ordinaire,
    ],
    ['lien du routeur', '<a routerLink="/regions">{{ t() }}</a>\n', ordinaire],
    [
        'boîte de dialogue',
        '<dialog #d [attr.aria-label]="t()"><button type="button" (click)="d.close()">{{ t() }}</button></dialog>\n',
        ordinaire,
    ],
    [
        'redimensionnement',
        '<div (window:resize)="mesurer()"></div>\n',
        ordinaire,
    ],
    [
        'liste',
        '@for (l of lignes(); track l.id) {\n<p>{{ l.parent.name }}</p>\n}\n',
        ordinaire,
    ],
]);

const component = (metadata, body = '') =>
    `import { Component } from '@angular/core';\n@Component({ selector: 'app-a', templateUrl: './a.html', ${metadata} })\nexport class A {\n    readonly ouvert = false;\n${body}}\n`;
const host = (body) => component(`host: { ${body} }`);
const member = (name, decorator, body) =>
    `import { Component, ${name} } from '@angular/core';\n@Component({ selector: 'app-a', templateUrl: './a.html' })\nexport class A {\n    ${decorator} ${body}\n}\n`;
const listener = (args) =>
    member(
        'HostListener',
        `@HostListener(${args})`,
        'f(e: Event): void {\n        e.preventDefault();\n    }'
    );
const binding = (args) =>
    member('HostBinding', `@HostBinding(${args})`, "valeur = 'x';");
const renderer = (body) =>
    "import type { Renderer2 } from '@angular/core';\n" +
    fn('r: Renderer2, e: HTMLElement', body);
const decorators = rows('angular-pwa', 'ts', [
    ['hôte $event.view', host("'(click)': 'f($event.view)'"), refus('hôte')],
    ['hôte style', host("style: 'color:inherit'"), refus('style-hôte')],
    ['hôte [innerHTML]', host("'[innerHTML]': 'c'"), refus('html-code')],
    [
        'écouteur $event.view',
        listener("'click', ['$event.view']"),
        refus('écouteur'),
    ],
    [
        "écouteur $event['view']",
        listener("'click', [\"$event['view']\"]"),
        refus('écouteur'),
    ],
    [
        'écouteur, argument en gabarit',
        listener("'click', [`$event.view`]"),
        refus('écouteur'),
    ],
    ["HostBinding('style')", binding("'style'"), refus('style-hôte')],
    ["HostBinding('attr.style')", binding("'attr.style'"), refus('style-hôte')],
    ["HostBinding('innerHTML')", binding("'innerHTML'"), refus('html-code')],
    [
        'HostBinding() sur style',
        member('HostBinding', '@HostBinding()', "style = 'x';"),
        refus('style-hôte'),
    ],
    [
        "s['bypassSecurityTrustHtml']",
        "import type { DomSanitizer } from '@angular/platform-browser';\nexport const f = (s: DomSanitizer): unknown => s['bypassSecurityTrustHtml']('x');\n",
        refus('confiance'),
    ],
    [
        'Renderer2.setStyle',
        renderer("r.setStyle(e, 'color', 'inherit');"),
        refus('style-dom'),
    ],
    [
        'Renderer2.setAttribute style',
        renderer("r.setAttribute(e, 'style', 'x');"),
        refus('style-dom'),
    ],
    [
        'Renderer2.setProperty innerHTML',
        renderer("r.setProperty(e, 'innerHTML', 'x');"),
        refus('html-code'),
    ],
    [
        'inject(DOCUMENT).location.href',
        "import { DOCUMENT, inject } from '@angular/core';\nexport function f(): void {\n    inject(DOCUMENT).location.href = 'x';\n}\n",
        refus('navigation'),
    ],
    [
        'import() de HttpClient',
        "export const h: unknown = await import('@angular/common/http');\n",
        refus('http-angular'),
    ],

    ['hôte (keydown) avec $event', host("'(keydown)': 'f($event)'"), ordinaire],
    [
        'hôte $event.target.value',
        host("'(input)': 'f($event.target.value)'"),
        ordinaire,
    ],
    [
        'hôte f($event); view()',
        host("'(click)': 'f($event); view()'"),
        ordinaire,
    ],
    [
        'hôte échappement du document',
        host("'(document:keydown.escape)': 'fermer()'"),
        ordinaire,
    ],
    [
        'hôte classe, rôle et état',
        host(
            "class: 'bloc', role: 'region', '[class.style-dense]': 'ouvert', '[attr.aria-expanded]': 'ouvert'"
        ),
        ordinaire,
    ],
    ['écouteur $event', listener("'keydown', ['$event']"), ordinaire],
    ["HostBinding('class.actif')", binding("'class.actif'"), ordinaire],
    [
        'calque.setStyle(options)',
        'export function f(c: { setStyle(o: object): void }): void {\n    c.setStyle({ poids: 2 });\n}\n',
        ordinaire,
    ],
    ['Renderer2.addClass', renderer("r.addClass(e, 'actif');"), ordinaire],
]);

const component2 = (body, imports = '') =>
    `${imports}export function V(p: { t: string }) {\n    ${body}\n}\n`;
const react = [
    ...rows('react-spa', 'tsx', [
        [
            'fragment composé',
            "<a href={'#' + p.id}>{p.t}</a>",
            refus('fragment-seul'),
        ],
        [
            'dangerouslySetInnerHTML étalé, clé en chaîne',
            "<p {...{ 'dangerouslySetInnerHTML': { __html: p.t } }} />",
            refus('html-jsx'),
        ],
        [
            'style étalé',
            '<p {...{ style: { opacity: 1 } }} />',
            refus('style-ligne'),
        ],
        [
            'src littéral dans une accolade',
            '<img src={\'https://exemple.invalid/x\'} alt="" />',
            refus('adresse'),
        ],
        [
            'image SVG externe',
            '<svg><image href="https://exemple.invalid/x.png" /></svg>',
            refus('adresse-vue'),
        ],
        [
            'lien vers le relais',
            '<a href="/api/x">{p.t}</a>',
            refus('relais-lien', 'relais'),
        ],
        [
            'innerHTML par référence',
            component2(
                'const r = useRef<HTMLParagraphElement>(null);\n    useEffect(() => {\n        if (r.current) r.current.innerHTML = p.t;\n    }, [p.t]);\n    return <p ref={r} />;',
                "import { useEffect, useRef } from 'react';\n"
            ),
            refus('html-code'),
        ],
        [
            'style par référence',
            component2(
                "const r = useRef<HTMLParagraphElement>(null);\n    useEffect(() => {\n        r.current?.setAttribute('style', p.t);\n    }, [p.t]);\n    return <p ref={r} />;",
                "import { useEffect, useRef } from 'react';\n"
            ),
            refus('style-dom'),
        ],

        [
            'couleur nommée en attribut',
            '<svg aria-hidden="true"><circle fill="red" /></svg>',
            refus('couleur-code'),
        ],
        [
            'couleur nommée en état',
            component2(
                "const [color] = useState('red');\n    return <p data-encre={color}>{p.t}</p>;",
                "import { useState } from 'react';\n"
            ),
            refus('couleur-code'),
        ],
        [
            'srcDoc par étalement',
            '<iframe title={p.t} {...{ srcDoc: p.t }} />',
            refus('cadre'),
        ],
        [
            'rôle menu',
            '<ul role="menu"><li role="menuitem" tabIndex={-1}>{p.t}</li></ul>',
            ordinaire,
        ],
        [
            'valeur métier qui nomme une couleur',
            '<option value="orange">{p.t}</option>',
            ordinaire,
        ],
        [
            'SVG avec son espace de noms',
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" aria-hidden="true"><circle fill="currentColor" /></svg>',
            ordinaire,
        ],
        [
            'lien externe',
            '<a href="https://exemple.invalid/aide">{p.t}</a>',
            ordinaire,
        ],
        [
            'formulaire',
            '<form onSubmit={(e) => { e.preventDefault(); p.agir(p.view); }} />',
            ordinaire,
        ],
        [
            'classe conditionnelle',
            "<p className={p.t ? 'actif' : 'inactif'} />",
            ordinaire,
        ],
        [
            'état view',
            component2(
                "const [view, setView] = useState('liste');\n    return <button type=\"button\" data-vue={view} onClick={() => { setView('carte'); }}>{p.t}</button>;",
                "import { useState } from 'react';\n"
            ),
            ordinaire,
        ],
        [
            'navigation du routeur',
            component2(
                'const aller = useNavigate();\n    return <button type="button" onClick={() => { void aller(\'/regions\'); }}>{p.t}</button>;',
                "import { useNavigate } from 'react-router';\n"
            ),
            ordinaire,
        ],
        [
            'boîte de dialogue',
            component2(
                'const d = useRef<HTMLDialogElement>(null);\n    return <button type="button" onClick={() => { d.current?.showModal(); }}>{p.t}</button>;',
                "import { useRef } from 'react';\n"
            ),
            ordinaire,
        ],
    ]),
    ...rows('react-spa', 'ts', [
        [
            'createElement avec style',
            "import { createElement } from 'react';\nexport const v = createElement('p', { style: { opacity: 1 } });\n",
            refus('style-ligne'),
        ],
        [
            "createElement('style')",
            "import { createElement } from 'react';\nexport const v = createElement('style', null);\n",
            refus('création'),
        ],
        [
            'createElement avec srcDoc',
            "import { createElement } from 'react';\nexport const v = createElement('iframe', { title: 'x', srcDoc: 'x' });\n",
            refus('cadre'),
        ],
        [
            'createElement avec dangerouslySetInnerHTML',
            "import { createElement } from 'react';\nexport const v = createElement('p', { dangerouslySetInnerHTML: { __html: 'x' } });\n",
            refus('html-jsx'),
        ],
    ]),
];

const rule = (body) => `.a {\n    ${body};\n}\n`;
const sheets = rows(undefined, 'css', [
    [
        'image-set, second choix externe',
        rule(
            'background: image-set("a.png" 1x, "https://exemple.invalid/x.png" 2x)'
        ),
        refus('adresse-css'),
    ],
    [
        'image-set local',
        rule('background: image-set("a.png" 1x, "b.png" 2x)'),
        ordinaire,
    ],
    [
        'tiret échappé dans un contenu',
        rule(String.raw`content: '\2014'`),
        ordinaire,
    ],
    [
        'image incorporée',
        rule('background: url("data:image/gif;base64,R0lGODlhAQABAAAAACw=")'),
        ordinaire,
    ],
    [
        'grille et espacement',
        rule(
            'display: grid;\n    grid-template-columns: 37rem 1fr;\n    gap: 1rem'
        ),
        ordinaire,
    ],
]);

export const CASES = Object.freeze([
    ...code,
    ...templates,
    ...decorators,
    ...react,
    ...sheets,
]);
