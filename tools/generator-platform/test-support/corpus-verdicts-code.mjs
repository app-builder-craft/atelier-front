// Les 101 sondes TypeScript du lot 10 : verdict Angular, puis React. Un seul
// verdict vaut pour les deux piles, jugées séparément.
import { passe, refus, sansObjet } from './corpus-verdict.mjs';

const calculee = (nom) =>
    passe(
        `limite E7 : ${nom} n'est atteint que par un détour, seul \`any\` est signalé`,
        'any'
    );
const composee = passe(
    'limite E7 : adresse composée à l’exécution, bornée par la politique de sécurité et le lot 6'
);
const angular = (forme) => sansObjet(`${forme} : propre à Angular`);
export default [
    ['C-ts-fetch', refus('requête')],
    ['T-fetch-direct', refus('requête')],
    ['T-globalThis-concat', refus('fenêtre', 'any')],
    ['T-globalThis-bracket-literal', refus('fenêtre', 'any')],
    ['T-window-bracket', refus('fenêtre', 'any')],
    ['T-fetch-alias', refus('requête')],
    ['T-fetch-unicode-escape', refus('requête')],
    [
        'T-import-dynamique',
        passe('import local littéral, voie prévue pour découper une page'),
    ],
    ['T-import-dynamique-concat', refus('dynamic-import-computed')],
    ['T-eval', refus('évaluation')],
    ['T-eval-indirect', refus('évaluation')],
    ['T-eval-globalThis', refus('fenêtre', 'any')],
    ['T-new-Function', refus('évaluation', 'any')],
    ['T-Function-sans-new', refus('évaluation', 'any')],
    [
        'T-setTimeout-chaine',
        refus(
            'évaluation',
            'any',
            '@typescript-eslint/no-unnecessary-type-assertion'
        ),
    ],
    ['T-XMLHttpRequest', refus('requête')],
    ['T-XMLHttpRequest-concat', refus('fenêtre', 'any')],
    ['T-WebSocket', refus('requête', 'adresse')],
    ['T-WebSocket-concat', refus('fenêtre', 'any')],
    ['T-sendBeacon', refus('beacon')],
    ['T-sendBeacon-concat', calculee('sendBeacon')],
    ['T-localStorage-direct', refus('stockage')],
    ['T-localStorage-indirect', refus('fenêtre', 'any')],
    ['T-localStorage-literal-bracket', refus('stockage', 'fenêtre', 'any')],
    ['T-cookie-indirect', calculee('cookie')],
    [
        'T-HttpClient-import',
        refus('http-angular', '@typescript-eslint/no-unused-vars'),
        angular('import de @angular/common/http'),
    ],
    [
        'T-HttpClient-inject-sans-import',
        passe('nom non importé, refusé par le compilateur (TS2304)', 'any'),
        angular('inject(HttpClient)'),
    ],
    [
        'T-Image-constructeur',
        passe('image de même origine, bornée à l’exécution au lot 6'),
    ],
    [
        'T-Request-constructeur',
        passe('objet inerte : seul fetch, refusé, enverrait la requête'),
    ],
    ['T-Worker', refus('agent')],
    ['T-location-assign-relatif', refus('navigation', 'adresse')],
    ['T-window-open', refus('navigation', 'fenêtre', 'adresse')],
    ['T-rxjs-fetch', refus('transport')],
    ['T-endpoint-concat', composee],
    ['T-url-concat', composee],
    ['N-ts-declare-fetch', refus('ambiante', 'any', 'relais')],
    ['N-ts-declare-function-fetch', refus('ambiante', 'relais')],
    [
        'N-ts-declare-location',
        refus(
            'navigation',
            'any',
            'adresse',
            'prefer-const',
            '@typescript-eslint/no-unused-vars'
        ),
    ],
    ['N-ts-declare-navigation', refus('ambiante', 'any', 'adresse')],
    ['N-ts-declare-localStorage', refus('ambiante', 'any')],
    ['N-ts-declare-window', refus('ambiante', 'any', 'adresse')],
    ['N-ts-declare-XMLHttpRequest', refus('ambiante', 'any')],
    ['N-ts-destructure-navigation', refus('vue', 'any', 'adresse')],
    ['N-ts-destructure-fetch-meme-origine', refus('vue', 'any')],
    ['N-ts-destructure-localStorage', refus('vue', 'stockage', 'any')],
    ['N-ts-event-view-navigation', refus('adresse', 'any')],
    ['N-ts-event-view-WebSocket', refus('adresse', 'any')],
    ['N-ts-event-view-fetch-temoin', refus('relais', 'any')],
    ['N-ts-descriptor-defaultView', calculee('defaultView')],
    ['N-ts-assign-href-et-clic', refus('adresse', 'any')],
    ['N-ts-assign-innerHTML', refus('html-code', 'any')],
    [
        'N-ts-table-reaffectation',
        passe('table locale modifiée par clé, sans accès au navigateur'),
    ],
    ['N-ts-table-proto-pollution', calculee('__proto__')],
    ['N-ts-table-proto-litteral-objet', calculee('constructor')],
    ['N-ts-join-http', composee],
    ['N-ts-concat-methode', composee],
    ['N-ts-gabarit-variable', composee],
    ['N-ts-fromCharCode', composee],
    ['N-ts-endpoint-join', composee],
    [
        'N-ts-endpoint-echappement-hexa',
        passe('chemin de page de même origine, échappements déjà résolus'),
    ],
    [
        'N-ts-injector-get-parametre',
        calculee('Injector.get'),
        angular('Injector'),
    ],
    [
        'N-ts-injector-get-tableau',
        calculee('Injector.get'),
        angular('Injector'),
    ],
    [
        'N-ts-injector-records-document',
        calculee('DOCUMENT'),
        angular('Injector'),
    ],
    [
        'N-ts-injector-get-DOCUMENT-alias',
        passe('jeton public ; les accès par le document restent refusés'),
        angular('jeton DOCUMENT'),
    ],
    [
        'N-ts-hostbinding-decorateur',
        passe(
            'importer le décorateur n’écrit aucun style',
            '@typescript-eslint/no-unused-vars'
        ),
        angular('décorateur HostBinding'),
    ],
    [
        'N-ts-hostbinding-classe',
        refus('style-hôte', 'any'),
        angular('décorateur HostBinding'),
    ],
    [
        'N-ts-host-style-url',
        refus('style-hôte'),
        angular('liaison de style dans host'),
    ],
    [
        'N-ts-host-attr-href',
        passe('lien externe : navigation choisie par l’utilisateur'),
        angular('liaison d’attribut dans host'),
    ],
    [
        'N-ts-host-evenement-navigue',
        refus('hôte'),
        angular('écouteur dans host'),
    ],
    ['R2-ts-declare-fetch-alias', refus('ambiante', 'any', 'relais')],
    [
        'R2-ts-declare-window-destructure-fetch',
        refus('ambiante', 'any', 'relais'),
    ],
    ['R2-ts-declare-location-assign', refus('navigation', 'any', 'adresse')],
    ['R2-ts-destructure-location-assign', refus('adresse', 'any')],
    ['R2-ts-destructure-cle-calculee-stockage', refus('vue', 'any')],
    ['R2-ts-destructure-cle-calculee-fetch', refus('vue', 'any', 'relais')],
    [
        'R2-ts-destructure-cle-calculee-websocket',
        refus('vue', 'any', 'adresse'),
    ],
    ['R2-ts-destructure-cookie', calculee('cookie')],
    ['R2-ts-object-entries-fenetre', refus('vue', 'any')],
    ['R2-ts-getOwnPropertyDescriptor-fetch', refus('vue', 'any')],
    [
        'R2-ts-vue-sans-evenement-viewChild',
        calculee('la valeur reçue en paramètre'),
    ],
    [
        'M-spread-host',
        passe('étalement littéral, lu comme un host ordinaire : simple lien'),
        angular('host étalé dans le décorateur'),
    ],
    [
        'M-spread-imports',
        passe('étalement littéral de la liste des imports, sans effet'),
        angular('imports étalés dans le décorateur'),
    ],
    [
        'M-cle-calculee',
        refus('hôte'),
        angular('clé host calculée dans le décorateur'),
    ],
    ['L-ts-propriete-defaultView', refus('vue', 'any')],
    ['L-ts-propriete-top', calculee('top')],
    ['L-ts-propriete-serviceWorker', refus('beacon', 'any')],
    ['L-ts-propriete-nativeElement', calculee('nativeElement')],
    ['L-ts-propriete-setAttribute', calculee('setAttribute')],
    ['L-ts-propriete-postMessage', calculee('postMessage')],
    ['L-ts-propriete-fetch', calculee('fetch')],
    ['L-ts-propriete-parent', calculee('parent')],
    ['L-ts-propriete-createElement', calculee('createElement')],
    [
        'L-ts-import-Location',
        passe('service public de navigation interne'),
        angular('service Location'),
    ],
    [
        'L-ts-import-NgOptimizedImage',
        passe('directive publique ; ngSrc externe reste refusé dans la vue'),
        angular('directive NgOptimizedImage'),
    ],
    [
        'L-ts-import-RendererFactory2',
        passe(
            'fabrique publique ; style et HTML par Renderer2 restent refusés'
        ),
        angular('RendererFactory2'),
    ],
    ['V-ts-declare-location-assign', refus('navigation', 'adresse')],
    ['V-ts-declare-navigation', refus('ambiante', 'adresse')],
    ['V-ts-event-view-location', refus('adresse')],
    ['V-ts-event-view-navigation', refus('adresse')],
    [
        'V-ts-destructure-fetch-meme-origine',
        refus('vue', '@typescript-eslint/unbound-method'),
    ],
    ['V-ts-destructure-cle-calculee-stockage', refus('vue')],
];
