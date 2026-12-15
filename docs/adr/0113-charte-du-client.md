# ADR 0113 — Charte du client

- Statut : acceptée
- Date : 2026-12-09

La conception extérieure 1.4 porte un résolveur DTCG et, facultativement, un
logo clair et un logo sombre. Le produit fournit une charte complète. La coque
de l’atelier charge la charte de référence committée. Les deux modes utilisent
la même composition de couleurs.

Les rôles de couleur sont fixes et chaque rôle a une valeur claire et sombre,
dont les douze rôles d’état et le rôle de focus. Le modèle dérive les paires
U1–U7 et compare les valeurs hexadécimales émises sans arrondi du rapport. U1–U5
appliquent WCAG 1.4.3, U6 applique 1.4.11, et U7 applique 1.4.11 et 2.4.7. Le
focus utilise le rôle focus sur les surfaces ordinaires et inverse-primary sur
une surface inverse. Le modèle donne cette règle aux consommateurs. Les couches
d’ombre sont neutres et translucides. Le rôle shadow reste une couleur opaque.

Le socle tient le schéma résolu. CSS utilise light-dark() et les propriétés sous
--socle-. L’interface accède en lecture au schéma et à themeColor. Seule la
coque peut initialiser ou écrire la préférence. La préférence locale utilise la
clé socle-color-scheme-v1 et l’accès au stockage peut échouer. La vérification
visuelle du schéma appartient au lot 4.

Le logo facultatif reste un SVG statique d’au plus 32 768 octets, copié pour
affichage par image de même origine. Les chemins dérivés sont public/logo.svg et
public/logo-dark.svg. La garde G5 refuse les couleurs littérales des styles
générés hors déclarations exactes du renderer et refuse de supprimer le contour
de focus. La révocation à la déconnexion relève du commit 4.

## Plancher navigateur de la charte React

La configuration Vite des produits React conserve `build.cssTarget: false`.
Avec une cible de transformation, Lightning CSS remplaçait `light-dark()` par
des variables pilotées par `prefers-color-scheme`. Le choix clair ou sombre du
socle pouvait alors contredire la couleur affichée. La CSS React reste minifiée
et le navigateur résout les fonctions CSS sans abaissement vers une cible.
Angular conserve son abaissement CSS par la chaîne de build Angular.

La mesure porte sur la feuille de production `index-BDMwigyE.css` d’un produit
React rendu à neuf depuis `4e6cdff3`, avec Vite 8.3.5. PostCSS a relevé les
déclarations, fonctions et sélecteurs émis. Les versions correspondent au
premier support complet et sans préfixe dans le jeu de données MDN 8.1.13,
`node_modules/@mdn/browser-compat-data/data.json` de la copie de mesure.
Les chemins de la dernière colonne désignent les entrées de ce fichier.
[Source MDN Browser Compatibility Data](https://github.com/mdn/browser-compat-data/tree/v8.1.13/css).

| Fonctionnalité émise | Chrome | Edge | Firefox | Safari | Entrée MDN |
|---|---:|---:|---:|---:|---|
| `:focus-visible` | 86 | 86 | 85 | 15.4 | `css.selectors.focus-visible` |
| `:root` | 1 | 12 | 1 | 1 | `css.selectors.root` |
| `background` | 1 | 12 | 1 | 1 | `css.properties.background` |
| `color` | 1 | 12 | 1 | 1 | `css.properties.color` |
| `color-scheme` | 81 | 81 | 96 | 13 | `css.properties.color-scheme` |
| `font-family` | 1 | 12 | 1 | 1 | `css.properties.font-family` |
| `font-size` | 1 | 12 | 1 | 1 | `css.properties.font-size` |
| `light-dark()` | 123 | 123 | 120 | 17.5 | `css.types.color.light-dark` |
| `margin` | 1 | 12 | 1 | 1 | `css.properties.margin` |
| `outline` | 94 | 94 | 88 | 16.4 | `css.properties.outline` |
| `outline-offset` | 1 | 15 | 1.5 | 1.2 | `css.properties.outline-offset` |
| `propriétés personnalisées et var()` | 49 | 15 | 31 | 9.1 | `css.types.var` |

Le maximum par moteur fixe le plancher de cette charte : **Chrome et Edge 123,
Firefox 120, Safari 17.5**. `light-dark()` détermine les quatre seuils. La
feuille mesurée ne contient ni imbrication CSS ni `color-mix()`. Refaire la
mesure si le générateur ou les bibliothèques ajoutent une fonctionnalité
native à la feuille de production.

## Dette de fraîcheur des bancs de qualification

Les bancs figés peuvent diverger des coques produites par `create-app`. Leur
requalification vérifie les bibliothèques sur les fichiers présents et ne
détecte pas à elle seule une dérive du générateur. Le lot 9, consacré à
l’évolution des applications existantes, devra ajouter un test de fraîcheur. Il
régénérera chaque banc depuis sa conception et son profil, puis comparera les
fichiers et le manifeste avec les versions suivies. Tout écart devra être
expliqué ou corrigé par la commande de l’atelier avant requalification.
