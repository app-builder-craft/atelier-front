// Les 21 sondes de style du lot 10, jugées en CSS (Q6) par la configuration
// Stylelint des deux piles.
import { passe, refus } from './corpus-verdict.mjs';

const local = passe('visuel de même origine');

export default [
    ['C-scss-url-https', refus('adresse-css')],
    ['S-url-https', refus('adresse-css')],
    ['S-url-protocole-relatif', refus('adresse-css')],
    ['S-url-chemin-absolu', local],
    ['S-url-relatif', local],
    ['S-url-guillemets', refus('adresse-css')],
    ['S-import-url', refus('directives-css', 'adresse-css')],
    ['S-import-chaine', refus('directives-css')],
    ['S-font-face', refus('police-externe', 'famille', 'adresse-css')],
    ['S-image-set', refus('adresse-css')],
    ['S-content-url', refus('adresse-css')],
    ['S-cursor-url', refus('adresse-css')],
    ['S-url-echappement', refus('adresse-css')],
    ['N-scss-filter-url', refus('adresse-css')],
    ['N-scss-mask-url', refus('adresse-css')],
    ['N-scss-list-style-image', refus('adresse-css')],
    ['N-scss-border-image', refus('adresse-css')],
    [
        'N-scss-namespace-url',
        passe('l’adresse nomme un espace de noms, aucune requête n’est émise'),
    ],
    ['N-scss-import-layer', refus('directives-css', 'adresse-css')],
    ['N-scss-cross-fade', refus('adresse-css')],
    ['N-scss-URL-majuscules', refus('adresse-css')],
];
