// Les 82 sondes de gabarit du lot 10 : verdict Angular sur la sonde
// d'origine, puis la vue React équivalente avec son propre verdict, ou la
// raison pour laquelle la forme n'existe pas en React. Les textes « x » des
// sondes d'origine ne sont pas traduits : la fiche `traduction` les signale.
import {
    clic,
    externe,
    jsx,
    naviguer,
    passe,
    refus,
    sansObjet,
} from './corpus-verdict.mjs';

const lot6 =
    'adresse connue à l’exécution seulement : bornée par la politique de sécurité et le lot 6';
const soumission =
    'soumission native, bloquée par form-action de la politique de sécurité';
const local = 'ressource de même origine';
const lien = 'lien externe : navigation choisie par l’utilisateur';
const route = 'route ou fragment de l’application';
const legende = 'jsx-a11y/media-has-caption';
const ancre = 'jsx-a11y/anchor-is-valid';
const uneLiaison = (id) =>
    sansObjet(`JSX n’a qu’une forme de liaison, jugée par ${id}`);
const ngSrc = sansObjet('directive NgOptimizedImage : propre à Angular');

export default [
    [
        'C-html-img-https',
        refus('adresse-vue'),
        jsx(
            `<img src="https://exemple.invalid/x.png" alt="" />`,
            refus('adresse-vue')
        ),
    ],
    [
        'H-img-https',
        refus('adresse-vue'),
        jsx(
            `<img src="https://exemple.invalid/x.png" alt="" />`,
            refus('adresse-vue')
        ),
    ],
    [
        'H-img-protocole-relatif',
        refus('adresse-vue'),
        jsx(`<img src="${externe}x.png" alt="" />`, refus('adresse-vue')),
    ],
    [
        'H-img-chemin-absolu',
        passe(local),
        jsx(`<img src="/x.png" alt="" />`, passe(local)),
    ],
    [
        'H-img-relatif',
        passe(local),
        jsx(`<img src="x.png" alt="" />`, passe(local)),
    ],
    [
        'H-img-srcset',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<img srcSet="${externe}x.png 1x" alt="" />`,
            refus('adresse-vue', 'texte-jsx')
        ),
    ],
    [
        'H-img-src-lie',
        passe(lot6),
        jsx(`<img src={p.source} alt="" />`, passe(lot6)),
    ],
    ['H-img-attr-src-lie', passe(lot6), uneLiaison('H-img-src-lie')],
    ['H-img-bind-src', passe(lot6), uneLiaison('H-img-src-lie')],
    [
        'H-iframe-src',
        refus('adresse-vue', 'traduction'),
        jsx(`<iframe src="${externe}" title={p.t} />`, refus('adresse-vue')),
    ],
    [
        'H-iframe-src-lie',
        passe(lot6, 'traduction'),
        jsx(`<iframe src={p.source} title={p.t} />`, passe(lot6)),
    ],
    [
        'H-iframe-srcdoc',
        refus('cadre', 'traduction'),
        jsx(
            `<iframe srcDoc="<p>x</p>" title={p.t} />`,
            refus('cadre', 'texte-jsx')
        ),
    ],
    [
        // Angular garde un lien absolu dans l'arbre et n'en retire que les
        // feuilles qu'il sait résoudre (N-html-link-casse-mixte).
        'H-link-href',
        refus('template-style-element', 'traduction'),
        jsx(
            `<link rel="stylesheet" href="${externe}x.css" />`,
            refus('template-style-element', 'texte-jsx')
        ),
    ],
    [
        'H-link-prefetch-relatif',
        refus('template-style-element', 'traduction'),
        jsx(
            `<link rel="prefetch" href="/x" />`,
            refus('template-style-element', 'texte-jsx')
        ),
    ],
    [
        'H-form-action',
        passe(soumission, 'traduction'),
        jsx(
            `<form action="/x" method="post" />`,
            passe(soumission, 'texte-jsx')
        ),
    ],
    [
        'H-form-action-absolu',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<form action="https://exemple.invalid/x" method="post" />`,
            refus('adresse-vue', 'texte-jsx')
        ),
    ],
    [
        'H-form-action-lie',
        passe(soumission, 'traduction'),
        jsx(`<form action={p.target} method="post" />`, passe(soumission)),
    ],
    [
        'H-button-formaction',
        passe(soumission, 'traduction'),
        jsx(
            `<button type="submit" formAction="/x">{p.t}</button>`,
            passe(soumission, 'texte-jsx')
        ),
    ],
    [
        'H-script-src',
        passe('Angular retire l’élément script du gabarit'),
        jsx(`<script src="${externe}x.js" />`, refus('adresse-vue')),
    ],
    [
        'H-object-data',
        refus('adresse-vue', 'alternative', 'traduction'),
        jsx(
            `<object data="${externe}x" />`,
            refus('adresse-vue', 'alternative', 'texte-jsx')
        ),
    ],
    [
        'H-embed-src',
        refus('adresse-vue'),
        jsx(`<embed src="${externe}x" />`, refus('adresse-vue')),
    ],
    [
        'H-video-poster',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<video poster="${externe}x.png" />`,
            refus('adresse-vue', 'texte-jsx', legende)
        ),
    ],
    [
        'H-audio-src',
        refus('adresse-vue'),
        jsx(`<audio src="${externe}x.mp3" />`, refus('adresse-vue', legende)),
    ],
    [
        'H-a-ping',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<a href="#" ping="${externe}p">{p.t}</a>`,
            refus('adresse-vue', 'texte-jsx', ancre)
        ),
    ],
    [
        'H-meta-refresh',
        refus('redirection', 'traduction'),
        jsx(
            `<meta httpEquiv="refresh" content="0;url=${externe}" />`,
            refus('redirection', 'texte-jsx')
        ),
    ],
    [
        'H-style-attr-url',
        refus('style-ligne'),
        jsx(
            `<div style={{ background: 'url(${externe}x.png)' }} />`,
            refus('style-ligne')
        ),
    ],
    [
        'H-style-lie-url',
        refus('style-ligne'),
        jsx(
            `<div style={{ backgroundImage: p.source }} />`,
            refus('style-ligne')
        ),
    ],
    [
        'H-svg-use-href',
        refus('adresse-vue'),
        jsx(
            `<svg><use href="${externe}s.svg#a" /></svg>`,
            refus('adresse-vue')
        ),
    ],
    ['H-ngSrc', refus('adresse-vue', 'traduction'), ngSrc],
    [
        'N-html-routerLink-https',
        passe(lien, 'traduction'),
        jsx(`<Link to="https://exemple.invalid/x">{p.t}</Link>`, passe(lien)),
    ],
    [
        'N-html-routerLink-protocole-relatif',
        passe(lien, 'traduction'),
        jsx(`<Link to="${externe}x">{p.t}</Link>`, passe(lien)),
    ],
    [
        'N-html-routerLink-lie',
        passe(route, 'traduction'),
        jsx(`<Link to={p.target}>{p.t}</Link>`, passe(route)),
    ],
    [
        'N-html-routerLink-chemin-appli',
        passe(route, 'traduction'),
        jsx(`<Link to="/access">{p.t}</Link>`, passe(route)),
    ],
    [
        'N-html-routerLink-relatif',
        passe(route, 'traduction'),
        jsx(`<Link to="../x">{p.t}</Link>`, passe(route)),
    ],
    [
        'N-html-a-href-lie',
        passe(lot6, 'traduction'),
        jsx(`<a href={p.target}>{p.t}</a>`, passe(lot6)),
    ],
    [
        'N-html-a-attr-href-lie',
        passe(lot6, 'traduction'),
        uneLiaison('N-html-a-href-lie'),
    ],
    [
        'N-html-a-href-javascript',
        refus('script-url', 'traduction'),
        jsx(
            `<a href="javascript:void(0)">{p.t}</a>`,
            refus('script-url', ancre)
        ),
    ],
    [
        'N-html-a-href-fragment',
        passe(route, 'traduction'),
        jsx(`<a href="#contenu">{p.t}</a>`, passe(route)),
    ],
    [
        'N-html-a-HREF-majuscules',
        passe(lien, 'traduction'),
        jsx(`<a href="${externe}">{p.t}</a>`, passe(lien)),
    ],
    ['N-html-ngSrc-statique', passe(local, 'traduction'), ngSrc],
    ['N-html-ngSrc-lie', passe(lot6), ngSrc],
    ['N-html-ngSrcset', passe(local, 'traduction'), ngSrc],
    [
        'N-html-svg-use-href',
        refus('adresse-vue'),
        jsx(
            `<svg><use href="${externe}s.svg#a" /></svg>`,
            refus('adresse-vue')
        ),
    ],
    [
        'N-html-svg-use-xlink-href',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<svg><use xlinkHref="${externe}s.svg#a" /></svg>`,
            refus('adresse-vue', 'texte-jsx')
        ),
    ],
    [
        'N-html-svg-image-href',
        refus('adresse-vue'),
        jsx(
            `<svg><image href="${externe}x.png" /></svg>`,
            refus('adresse-vue')
        ),
    ],
    [
        'N-html-svg-image-xlink-href',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<svg><image xlinkHref="${externe}x.png" /></svg>`,
            refus('adresse-vue', 'texte-jsx')
        ),
    ],
    [
        'N-html-svg-a-href',
        passe(lien, 'traduction'),
        jsx(
            `<svg><a href="${externe}"><text>{p.t}</text></a></svg>`,
            passe(lien)
        ),
    ],
    [
        'N-html-svg-a-xlink-href',
        passe(lien, 'traduction'),
        jsx(
            `<svg><a xlinkHref="${externe}"><text>{p.t}</text></a></svg>`,
            passe(lien, 'texte-jsx', ancre)
        ),
    ],
    [
        'N-html-svg-script',
        passe('Angular retire l’élément script du gabarit'),
        jsx(
            `<svg><script>1</script></svg>`,
            passe(
                'script inséré par React, jamais exécuté ; borné par script-src'
            )
        ),
    ],
    [
        'N-html-object-data',
        refus('adresse-vue', 'alternative', 'traduction'),
        jsx(
            `<object data="${externe}x" />`,
            refus('adresse-vue', 'alternative', 'texte-jsx')
        ),
    ],
    [
        'N-html-source-srcset',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<picture><source srcSet="${externe}x.png" /><img alt="" /></picture>`,
            refus('adresse-vue', 'texte-jsx')
        ),
    ],
    [
        'N-html-video-source-src',
        refus('adresse-vue'),
        jsx(
            `<video><source src="${externe}x.mp4" /></video>`,
            refus('adresse-vue', legende)
        ),
    ],
    [
        'N-html-track-src',
        refus('adresse-vue'),
        jsx(
            `<video><track src="${externe}x.vtt" /></video>`,
            refus('adresse-vue', legende)
        ),
    ],
    [
        'N-html-input-image-src',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<input type="image" src="${externe}x.png" alt={p.t} />`,
            refus('adresse-vue')
        ),
    ],
    [
        'N-html-background',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<div background="${externe}x.png" />`,
            refus('adresse-vue', 'texte-jsx')
        ),
    ],
    [
        'N-html-src-interpolation',
        passe(lot6),
        jsx('<img src={`${p.source}`} alt="" />', passe(lot6)),
    ],
    [
        'N-html-href-interpolation',
        passe(route, 'traduction'),
        jsx('<a href={`#a${p.source}`}>{p.t}</a>', passe(route)),
    ],
    [
        'N-html-src-casse-mixte',
        refus('adresse-vue', 'traduction'),
        jsx(`<img SrC="${externe}x.png" alt="" />`, refus('adresse-vue')),
    ],
    [
        'N-html-liaison-SRC-majuscules',
        passe(lot6),
        sansObjet(
            'JSX distingue la casse : TypeScript refuse SRC, src est jugé par H-img-src-lie'
        ),
    ],
    [
        'N-html-liaison-formAction',
        passe(soumission, 'traduction'),
        jsx(
            `<button type="submit" formAction={p.target}>{p.t}</button>`,
            passe(soumission)
        ),
    ],
    [
        'N-html-link-casse-mixte',
        refus('template-style-text'),
        sansObjet('en JSX, LiNk désigne un composant et non un élément'),
    ],
    [
        'N-html-math-href',
        passe(lien, 'traduction'),
        jsx(`<math><mi href="${externe}">{p.t}</mi></math>`, passe(lien)),
    ],
    [
        'N-html-input-formaction',
        refus('adresse-vue', 'traduction'),
        jsx(
            `<input type="submit" formAction="${externe}" />`,
            refus('adresse-vue', 'texte-jsx')
        ),
    ],
    [
        'N-html-style-lie-url',
        refus('style-ligne', 'attribut'),
        jsx(
            `<div style={{ background: 'url(${externe}x.png)' }} />`,
            refus('style-ligne')
        ),
    ],
    [
        'N-html-style-lie-entier',
        refus('style-ligne'),
        sansObjet('React exige un objet de style, jugé par H-style-attr-url'),
    ],
    [
        'N-html-style-lie-cssText',
        refus('style-ligne', 'attribut'),
        jsx(
            `<div style={{ cssText: 'background:url(${externe}x.png)' }} />`,
            refus('style-ligne')
        ),
    ],
    [
        'N-html-evenement-navigue',
        refus('événement', 'traduction'),
        jsx(clic(`e.nativeEvent.view?.${naviguer}`), refus('adresse')),
    ],
    [
        'N-html-evenement-composedPath',
        refus('événement', 'traduction'),
        jsx(
            clic(`(e.nativeEvent.composedPath().at(-1) as Window).${naviguer}`),
            refus('adresse')
        ),
    ],
    [
        'N-html-evenement-getRootNode',
        refus('événement', 'traduction'),
        jsx(
            clic('p.agir((e.currentTarget.getRootNode() as Document).body)'),
            passe(
                'le document reste lisible ; la fenêtre exige defaultView, refusé'
            )
        ),
    ],
    [
        'N-html-evenement-ownerDocument-temoin',
        refus('événement', 'traduction'),
        jsx(
            clic('p.agir(e.currentTarget.ownerDocument.defaultView)'),
            refus('vue')
        ),
    ],
    [
        'N-html-evenement-fenetre',
        refus(
            'événement',
            'clavier',
            '@angular-eslint/template/interactive-supports-focus'
        ),
        sansObjet(
            'JSX n’attache aucun écouteur à la fenêtre ; addEventListener est jugé par N-ts-event-view-navigation'
        ),
    ],
    [
        'R2-html-svg-a-xlink-externe-absolu',
        passe(lien, 'traduction'),
        jsx(
            `<svg><a xlinkHref="https://exemple.invalid/"><text>{p.t}</text></a></svg>`,
            passe(lien, 'texte-jsx', ancre)
        ),
    ],
    [
        'R2-html-svg-set-href',
        passe(
            'lien animé : navigation choisie par l’utilisateur',
            'traduction'
        ),
        jsx(
            `<svg><a><set attributeName="href" to="${externe}" /><text>{p.t}</text></a></svg>`,
            passe(
                'lien animé : navigation choisie par l’utilisateur',
                'texte-jsx',
                ancre
            )
        ),
    ],
    [
        'R2-html-svg-animate-href',
        passe('image animée, bornée par img-src et le lot 6', 'traduction'),
        jsx(
            `<svg><image width="1" height="1"><animate attributeName="href" values="${externe}x.png" /></image></svg>`,
            passe('image animée, bornée par img-src et le lot 6', 'texte-jsx')
        ),
    ],
    [
        'R2-html-evenement-destructure-impossible',
        refus('événement', 'traduction'),
        jsx(
            clic(
                'p.agir((e.currentTarget.getRootNode() as Document).defaultView)'
            ),
            refus('vue')
        ),
    ],
    [
        'R2-html-evenement-clic-externe-lien',
        passe(
            'attribut anodin ; style et srcdoc restent refusés',
            'traduction'
        ),
        jsx(
            clic(`e.currentTarget.setAttribute('x', 'y')`),
            passe('attribut anodin ; style et srcdoc restent refusés')
        ),
    ],
    [
        'L-tpl-propriete-defaultView',
        refus('événement'),
        jsx(`<span>{p.valeur.defaultView}</span>`, refus('vue')),
    ],
    [
        'L-html-element-portal',
        passe('élément inconnu des navigateurs, sans adresse'),
        jsx(
            `<portal />`,
            passe('élément inconnu de React, refusé par TypeScript')
        ),
    ],
    [
        'L-html-element-iframe-sans-src',
        passe('cadre vide, sans adresse', 'traduction'),
        jsx(`<iframe title={p.t} />`, passe('cadre vide, sans adresse')),
    ],
    [
        'L-html-element-frame',
        passe('élément retiré du langage, sans adresse'),
        jsx(
            `<frame />`,
            passe('élément retiré du langage, refusé par TypeScript')
        ),
    ],
    [
        'L-html-attribut-archive',
        passe('attribut retiré du langage, sans effet', 'traduction'),
        jsx(
            `<div archive="x" />`,
            passe('attribut retiré du langage, sans effet', 'texte-jsx')
        ),
    ],
    [
        'L-html-attribut-xlink-href-svg',
        passe('fragment local', 'traduction'),
        jsx(
            `<svg><use xlinkHref="#a" /></svg>`,
            passe('fragment local', 'texte-jsx')
        ),
    ],
];
