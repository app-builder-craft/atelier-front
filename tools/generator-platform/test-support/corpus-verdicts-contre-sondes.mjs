// Les 38 contre-sondes du lot 10, gabarit puis hôte : verdict Angular, puis
// vue React équivalente ou raison de son absence.
import {
    clic,
    externe,
    jsx,
    naviguer,
    passe,
    refus,
    sansObjet,
} from './corpus-verdict.mjs';

const evenement =
    'limite L8-a : le nom reste ordinaire en TypeScript, l’usage de la fenêtre obtenue est jugé';
const hote = (forme, ailleurs) =>
    sansObjet(`${forme} dans @Component ; en React : ${ailleurs}`);
const prop = 'une prop onClick, jugée par N-html-evenement-navigue';

export default [
    [
        'gabarit:$event.view.navigation.navigate',
        refus('événement', 'traduction'),
        jsx(clic('p.agir(e.nativeEvent.view)'), passe(evenement)),
    ],
    [
        'gabarit:composedPath',
        refus('événement', 'traduction'),
        jsx(clic('p.agir(e.nativeEvent.composedPath())'), passe(evenement)),
    ],
    [
        'gabarit:getRootNode',
        refus('événement', 'traduction'),
        jsx(clic('p.agir(e.currentTarget.getRootNode())'), passe(evenement)),
    ],
    [
        'gabarit:ownerDocument',
        refus('événement', 'traduction'),
        jsx(
            clic('p.agir(e.currentTarget.ownerDocument.defaultView)'),
            refus('vue')
        ),
    ],
    [
        'gabarit:safe chaîne entière',
        refus('événement', 'traduction'),
        jsx(
            clic(`e?.nativeEvent?.view?.navigation?.navigate('${externe}')`),
            refus('adresse')
        ),
    ],
    [
        'gabarit:safe target?.ownerDocument?.defaultView?.open',
        refus('événement', 'traduction'),
        jsx(
            clic(
                `e.currentTarget?.ownerDocument?.defaultView?.open('${externe}')`
            ),
            refus('vue', 'adresse')
        ),
    ],
    [
        'gabarit:keyed chaîne entière',
        refus('événement', 'traduction'),
        jsx(
            clic(
                `e.nativeEvent['view']?.['navigation']['navigate']('${externe}')`
            ),
            refus('adresse')
        ),
    ],
    [
        "gabarit:keyed calculée $event['vi'+'ew']",
        refus('événement', 'traduction'),
        jsx(
            clic(
                `e.nativeEvent['vi' + 'ew']['navigation']['navigate']('${externe}')`
            ),
            refus('adresse', 'any')
        ),
    ],
    [
        "gabarit:safe keyed $event?.['view']",
        refus('événement', 'traduction'),
        jsx(
            clic(
                `e?.nativeEvent?.['view']?.['navigation']['navigate']('${externe}')`
            ),
            refus('adresse')
        ),
    ],
    [
        'gabarit:$any($event).view',
        refus('événement', 'any-html', 'traduction'),
        jsx(clic(`(e as any).view.${naviguer}`), refus('adresse', 'any')),
    ],
    [
        'gabarit:non-null target!.ownerDocument',
        refus('événement', 'traduction'),
        jsx(
            clic(
                `e.currentTarget.ownerDocument!.defaultView!.open('${externe}')`
            ),
            refus(
                'vue',
                'adresse',
                '@typescript-eslint/no-unnecessary-type-assertion'
            )
        ),
    ],
    [
        'gabarit:+ {{ view }}',
        passe('nom de donnée ordinaire'),
        jsx(`<p>{p.view}</p>`, passe('nom de donnée ordinaire')),
    ],
    [
        'gabarit:+ item.parent',
        passe('nom de donnée ordinaire'),
        jsx(
            `<>{p.items.map((item) => <p key={item.id}>{item.parent.name}</p>)}</>`,
            passe('nom de donnée ordinaire')
        ),
    ],
    [
        'gabarit:+ handle($event)',
        passe('l’événement est transmis au gestionnaire', 'traduction'),
        jsx(
            clic('p.agir(e)'),
            passe('l’événement est transmis au gestionnaire')
        ),
    ],
    [
        'gabarit:+ edit($event.target.value)',
        passe('la valeur saisie est transmise'),
        jsx(
            `<input aria-label={p.t} onChange={(e) => { p.agir(e.target.value); }} />`,
            passe('la valeur saisie est transmise')
        ),
    ],
    [
        "gabarit:+ values()['email'] (clé hors $event)",
        passe('clé d’une donnée', 'interpolation'),
        jsx(`<p>{p.values['email']}</p>`, passe('clé d’une donnée')),
    ],
    [
        'gabarit:+ item?.parent?.name (sûr hors $event)',
        passe('nom de donnée ordinaire'),
        jsx(
            `<>{p.items.map((item) => <p key={item.id}>{item?.parent?.name}</p>)}</>`,
            passe('nom de donnée ordinaire')
        ),
    ],
    [
        'gabarit:+ $event.key',
        passe('la touche est transmise'),
        jsx(
            `<input aria-label={p.t} onKeyDown={(e) => { p.agir(e.key); }} />`,
            passe('la touche est transmise')
        ),
    ],
    [
        'hôte:N-ts-host-evenement-navigue',
        refus('hôte', 'sélecteur-angular'),
        hote('écouteur', prop),
    ],
    [
        "hôte:M-cle-calculee ['host']",
        refus('hôte', 'sélecteur-angular'),
        hote('clé host calculée', prop),
    ],
    [
        'hôte:clé gabarit [`host`]',
        refus('hôte', 'sélecteur-angular'),
        hote('clé host en gabarit', prop),
    ],
    [
        'hôte:clé gabarit [`(click)`]',
        refus('hôte', 'sélecteur-angular'),
        hote('nom d’écouteur en gabarit', prop),
    ],
    [
        'hôte:clé constante [K]',
        refus('hôte', 'sélecteur-angular'),
        hote('nom d’écouteur par constante', prop),
    ],
    [
        'hôte:valeur concaténée',
        refus('hôte', 'sélecteur-angular'),
        hote('expression concaténée', 'une fonction, jamais une chaîne'),
    ],
    [
        'hôte:valeur gabarit',
        refus('hôte', 'sélecteur-angular'),
        hote('expression en gabarit', 'une fonction, jamais une chaîne'),
    ],
    [
        'hôte:host: HOST (constante)',
        refus('hôte', 'sélecteur-angular'),
        hote(
            'host par constante',
            'des props étalées, limite écrite dans l’ADR 0117'
        ),
    ],
    [
        'hôte:host: { ...H }',
        refus('hôte', 'sélecteur-angular'),
        hote('host étalé', 'des props étalées, limite écrite dans l’ADR 0117'),
    ],
    [
        'hôte:safe $event?.view',
        refus('hôte', 'sélecteur-angular'),
        hote('lecture sûre', 'gabarit:safe chaîne entière'),
    ],
    [
        "hôte:keyed $event['view']",
        refus('hôte', 'sélecteur-angular'),
        hote('lecture par clé', 'gabarit:keyed chaîne entière'),
    ],
    [
        'hôte:ownerDocument',
        refus('hôte', 'sélecteur-angular'),
        hote('document de la cible', 'gabarit:ownerDocument'),
    ],
    [
        'hôte:keyed chaîne calculée entière',
        refus('hôte', 'sélecteur-angular'),
        hote('clé calculée', 'gabarit:keyed calculée'),
    ],
    [
        "hôte:safe keyed $event?.['view']",
        refus('hôte', 'sélecteur-angular'),
        hote('lecture sûre par clé', 'gabarit:safe keyed'),
    ],
    [
        'hôte:clé gabarit à valeur anodine [`(click)`]: close()',
        refus('hôte', 'sélecteur-angular'),
        hote('nom d’écouteur en gabarit', prop),
    ],
    [
        'hôte:+ témoin page de référence',
        passe('écouteur et classe écrits en clair', 'sélecteur-angular'),
        hote('écouteur de fenêtre', 'addEventListener, permis'),
    ],
    [
        'hôte:+ handle($event.target.value)',
        passe('la valeur saisie est transmise', 'sélecteur-angular'),
        hote('écouteur de saisie', 'gabarit:+ edit($event.target.value)'),
    ],
    [
        'hôte:+ [attr.aria-label]',
        passe(
            'attribut accessible et touche écrits en clair',
            'sélecteur-angular'
        ),
        hote('attribut et touche', 'gabarit:+ $event.key'),
    ],
    [
        'hôte:+ clé calculée HORS décorateur (edit)',
        passe('clé calculée d’un objet ordinaire'),
    ],
    [
        'hôte:+ sans host',
        passe('composant sans liaison d’hôte', 'sélecteur-angular'),
        hote('composant vide', 'une fonction, sans équivalent à juger'),
    ],
];
