// Écritures d'une page ordinaire que la première application réelle a vues
// refusées à tort, et la faute voisine que la même règle doit garder. Une
// ligne par écriture et par pile : [nom, Angular, React, verdict attendu ou
// un verdict par pile].
import { passe, refus } from './corpus-verdict.mjs';

const ordinaire = passe('écriture ordinaire d’une page');
const VIEWS = [
    ['angular-pwa', 'html'],
    ['react-spa', 'tsx'],
];
const vues = (list) =>
    list.flatMap(([id, template, view, ...verdicts]) =>
        [template, view].flatMap((text, index) => {
            if (!text) return [];
            const [profile, extension] = VIEWS[index];
            return {
                id: `vue ${extension} : ${id}`,
                profile,
                file: 'x.' + extension,
                text: extension === 'html' ? text + '\n' : text,
                verdict: verdicts[index] ?? verdicts[0],
            };
        })
    );
const texte = [refus('traduction'), refus('texte-jsx')];

const textes = vues([
    [
        'tableau accessible',
        '<table><thead><tr><th scope="col">{{ t() }}</th></tr></thead><tbody><tr><th scope="row">{{ t() }}</th></tr></tbody></table>',
        '<table><thead><tr><th scope="col">{p.t}</th></tr></thead><tbody><tr><th scope="row">{p.t}</th></tr></tbody></table>',
        ordinaire,
    ],
    [
        'lien avec rel',
        '<a href="/aide" rel="help nofollow">{{ t() }}</a>',
        '<a href="/aide" rel="help nofollow">{p.t}</a>',
        ordinaire,
    ],
    [
        'tracé SVG',
        '<svg viewBox="0 0 8 8" aria-hidden="true"><path d="M1 1h6v6z" stroke-linecap="round" /></svg>',
        '<svg viewBox="0 0 8 8" aria-hidden="true"><path d="M1 1h6v6z" strokeLinecap="round" /></svg>',
        ordinaire,
    ],
    [
        'champ avec aide à la saisie',
        '<input type="text" autocomplete="off" inputmode="numeric" enterkeyhint="search" [attr.aria-label]="t()" />',
        '<input type="text" autoComplete="off" inputMode="numeric" enterKeyHint="search" aria-label={p.t} />',
        ordinaire,
    ],
    [
        'titre non traduit',
        '<p title="Aide">{{ t() }}</p>',
        '<p title="Aide">{p.t}</p>',
        ...texte,
    ],
    [
        'abréviation de colonne non traduite',
        '<table><tbody><tr><th scope="col" abbr="Pop.">{{ t() }}</th></tr></tbody></table>',
        '<table><tbody><tr><th scope="col" abbr="Pop.">{p.t}</th></tr></tbody></table>',
        ...texte,
    ],
    [
        'libellé d’un bouton input',
        '<input type="submit" value="Envoyer" />',
        '<input type="submit" value="Envoyer" />',
        refus('attribut'),
        refus('texte-jsx'),
    ],
    [
        'nom d’attribut natif sur un composant',
        '<app-total prefix="Total" />',
        undefined,
        refus('attribut'),
    ],
    [
        'format de date d’un tube',
        "<p>{{ jour() | date: 'mediumDate' }}</p>",
        undefined,
        ordinaire,
    ],
    [
        'mot cité dans un format de date',
        `<p>{{ jour() | date: "d 'de' MMMM" }}</p>`,
        undefined,
        refus('interpolation'),
    ],
]);

// F22 : la même règle sur les deux piles (WCAG 2.1.1).
const zone = refus('focus-zone');
const zones = vues([
    [
        'zone défilante nommée',
        '<div tabindex="0" role="region" aria-labelledby="titre"><p id="titre">{{ t() }}</p></div>',
        '<div tabIndex={0} role="region" aria-labelledby="titre"><p id="titre">{p.t}</p></div>',
        ordinaire,
    ],
    [
        'zone défilante au nom lié',
        '<div [attr.tabindex]="0" role="region" [attr.aria-label]="t()"></div>',
        '<div tabIndex={0} role="region" aria-label={p.t} />',
        ordinaire,
    ],
    [
        'cible du focus par code',
        '<h2 tabindex="-1">{{ t() }}</h2>',
        '<h2 tabIndex={-1}>{p.t}</h2>',
        ordinaire,
    ],
    [
        'zone défilante sans nom',
        '<div tabindex="0" role="region"></div>',
        '<div tabIndex={0} role="region" />',
        zone,
    ],
    [
        'arrêt de tabulation sans rôle',
        '<div tabindex="0" [attr.aria-label]="t()"></div>',
        '<div tabIndex={0} aria-label={p.t} />',
        zone,
    ],
    [
        'arrêt de tabulation sur un rôle de structure',
        '<div role="note" [attr.tabindex]="0" [attr.aria-label]="t()"></div>',
        '<div role="note" tabIndex={0} aria-label={p.t} />',
        zone,
    ],
]);

// F18 : la forme abrégée publiée par la charte, sur les deux piles.
const feuilles = [
    ['jeton de typographie abrégé', 'font: var(--socle-typography-body-small)'],
    ['police héritée', 'font: inherit'],
    ['police écrite', 'font: 12px serif', refus('échelle')],
    ['police système', 'font: caption', refus('échelle')],
    [
        'jeton qui n’est pas une typographie',
        'font: var(--socle-spacing-base)',
        refus('échelle'),
    ],
].map(([id, body, verdict = ordinaire]) => ({
    id: 'feuille : ' + id,
    file: 'x.css',
    text: `.a {\n    ${body};\n}\n`,
    verdict,
}));

export const APPLICATION = Object.freeze([...textes, ...zones, ...feuilles]);
