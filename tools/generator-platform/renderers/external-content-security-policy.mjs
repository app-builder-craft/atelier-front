// X4-sécurité : politique de sécurité de contenu de la coque extérieure, PAR
// PROFIL (lot 2, étape D, commit 13 ; conception v1 § 12.5). Elle ne dépend
// pas de la page : une réalisation, même hostile, ne peut ni joindre une
// autre origine, ni exécuter un script en ligne, ni encadrer ou être
// encadrée. La coque la porte dans son `index.html` (balise meta) et dans un
// gabarit d'en-tête pour le serveur ; les deux sont générés ici, possédés et
// scellés (ADR-0103).
import { SERVICE_WORKER_POLICY } from '../core/socle-names.mjs';
import { productForms } from '../core/product-identity.mjs';

// Ce qui diffère d'un profil à l'autre ; tout le reste est commun.
// - Angular insère les styles de composant en éléments <style> ; un nonce n'a
//   pas de sens en service statique. Un style ne sort pas du navigateur et
//   ses url() restent soumises à img-src et font-src. Trusted Types : Angular
//   les prend en charge avec ses deux politiques ; `socle-sw` est la
//   politique de main.ts pour l'URL exacte du service worker, puits
//   TrustedScriptURL. Pas de 'allow-duplicates' : une seconde création est
//   refusée par le navigateur.
// - React : ses styles sont des fichiers construits par Vite, et le DOM
//   applique la prop `style` par le CSSOM, que la CSP ne restreint pas :
//   `style-src 'self'`, PLUS strict qu'Angular. Aucune politique Trusted
//   Types (`'none'`) : React DOM, React Router en mode déclaratif et le code
//   de Vite n'écrivent dans aucun puits (mesure de la v1 § 12.5, preuve en
//   navigateur derrière le relais) ; `react-spa` n'a pas de service worker.
// `index` : chemin de la page d'entrée de la coque, cité par le gabarit.
const PROFILE_DIRECTIVES = Object.freeze({
    'angular-pwa': (prefix) => {
        productForms(prefix);
        return {
            index: 'src/index.html',
            style: "'self' 'unsafe-inline'",
            trustedTypes: `angular angular#bundler ${SERVICE_WORKER_POLICY}`,
        };
    },
    'react-spa': () => ({
        index: 'index.html',
        style: "'self'",
        trustedTypes: "'none'",
    }),
});

// Profils qui portent une politique : ceux de la table, rien d'autre.
export const EXTERNAL_CSP_PROFILES = Object.freeze(
    Object.keys(PROFILE_DIRECTIVES)
);

// Le profil est OBLIGATOIRE : absent ou inconnu, il est refusé, jamais
// remplacé par celui d'un autre.
function profileDirectives(prefix, profile) {
    if (!Object.hasOwn(PROFILE_DIRECTIVES, profile ?? ''))
        throw new Error(
            `application shell: no content security policy for profile ${profile}`
        );
    return PROFILE_DIRECTIVES[profile](prefix);
}

// Topologie A (décision du propriétaire) : l'application et ses services sont
// joints depuis une seule origine, le serveur relaie `/api/<service>/`.
// `connect-src 'self'` est donc définitif.
export const externalCspDirectives = (prefix, profile) => {
    const { style, trustedTypes } = profileDirectives(prefix, profile);
    return Object.freeze([
        ['default-src', "'self'"],
        ['script-src', "'self'"],
        ['style-src', style],
        ['img-src', "'self' data:"],
        ['font-src', "'self'"],
        ['connect-src', "'self'"],
        ['worker-src', "'self'"],
        ['manifest-src', "'self'"],
        ['frame-src', "'none'"],
        ['object-src', "'none'"],
        // Aucune soumission native d'un formulaire, même vers l'application
        // (décision L10-2 = B ; en React dès la naissance de sa politique,
        // entrée du lot 10 v3, V3.5) : les commandes passent par le socle. Un
        // formulaire `method="dialog"` ne navigue pas et reste permis.
        ['form-action', "'none'"],
        // 'none' refuserait <base href="/"> et casserait le routeur.
        ['base-uri', "'self'"],
        // Trusted Types : ferme innerHTML, insertAdjacentHTML et les scripts
        // par chaîne.
        ['require-trusted-types-for', "'script'"],
        ['trusted-types', trustedTypes],
    ]);
};

// Ignorées dans une balise meta : en-tête seulement.
export const EXTERNAL_CSP_HEADER_ONLY = Object.freeze([
    ['frame-ancestors', "'none'"],
]);

const serialize = (directives) =>
    directives.map(([name, value]) => `${name} ${value}`).join('; ');

export const externalCspMeta = (prefix, profile) =>
    serialize(externalCspDirectives(prefix, profile));
export const externalCspHeader = (prefix, profile) =>
    serialize([
        ...externalCspDirectives(prefix, profile),
        ...EXTERNAL_CSP_HEADER_ONLY,
    ]);
export const EXTERNAL_CSP_HEADER_PATH = 'deploy/content-security-policy.conf';

export function cspMetaElement(prefix, profile) {
    return `<meta http-equiv="Content-Security-Policy" content="${externalCspMeta(prefix, profile)}" />`;
}

// La balise doit précéder toute ressource : elle ne gouverne que ce qui est
// chargé après elle. Elle suit immédiatement la déclaration de jeu de
// caractères, qui ne charge rien.
export function withCspMeta(indexHtml, prefix, profile) {
    const element = cspMetaElement(prefix, profile);
    const charset = '<meta charset="utf-8" />';
    if (indexHtml.split(charset).length !== 2)
        throw new Error('application shell: index.html charset is not unique');
    if (indexHtml.includes('Content-Security-Policy'))
        throw new Error('application shell: index.html already has a policy');
    const indentation = /\n([ \t]*)<meta charset="utf-8" \/>/.exec(
        indexHtml
    )?.[1];
    if (indentation === undefined)
        throw new Error('application shell: index.html charset is not a line');
    return indexHtml.replace(charset, `${charset}\n${indentation}${element}`);
}

export function renderCspHeaderTemplate(prefix, profile) {
    const { index } = profileDirectives(prefix, profile);
    return `# Généré par la coque extérieure, possédé et scellé (ADR-0103).
# Même politique que la balise meta de ${index}, plus frame-ancestors,
# ignorée dans une balise meta. Directive nginx à placer dans le bloc server
# qui sert l'application ; ne pas l'affaiblir : la coque ne se republie pas,
# une politique modifiée à la main est un écart du registre.
add_header Content-Security-Policy "${externalCspHeader(prefix, profile)}" always;
# Une fenêtre ouverte par une autre origine ne garde aucune référence à
# l'application (X4-sécurité 2).
add_header Cross-Origin-Opener-Policy "same-origin" always;
`;
}
