# 0117 — Règles de l’interface

## Décision

Avant de concevoir une page, consulter le [guide des règles](../agents/regles-interface.md) par mission et par profil, `angular-pwa` ou `react-spa`. Après réalisation, vérifier la page et les parcours voisins. Chaque application garde son contrat métier. Le constructeur choisit toute solution conforme.

Le [catalogue](../../tools/generator-platform/core/interface-rules.mjs) alimente les contrôles et le guide. Comme pour la [référence REST de GitHub issue d’OpenAPI](https://docs.github.com/en/rest/about-the-rest-api/about-the-openapi-description-for-the-rest-api), on produit la documentation depuis la définition utilisée par les outils. Ici la portée varie selon la pile. Le [générateur du guide](../../tools/generator-platform/interface-docs.mjs) expose cette portée dans le Markdown versionné. Une règle ajoutée sans régénération doit faire échouer la comparaison avec le guide.

Les instructions permanentes fixent les responsabilités. Le guide spécialisé donne les règles et les exemples. Un skill peut aider à mettre en œuvre une solution. Les adaptations à un fournisseur restent séparées des références communes. Un avis de revue conserve le contexte de son application.

## Qui tranche en cas de doute

**Obligation vérifiable.** Sur les deux piles, `console.info(compteur)` dans une page enfreint la règle [journal](../agents/regles-interface.md#journal). Le lint bloquant doit refuser cet appel. Utiliser le journal de développement du socle, sans donnée sensible. Ce journal ne stocke ni ne transmet les messages et doit rester silencieux en production. Q4=A interdit le stockage du navigateur dans l’interface. Seul le socle gère la session. La vérification de la sortie en production demande un essai distinct du lint.

**Conseil.** Un [lien interne simple](../agents/regles-interface.md#a-href-internal) peut recharger la page. La cible `lint-advice` en rend compte séparément. Garder le rapport complet. Sur une page de lecture, un rechargement voulu peut convenir. Sur un formulaire, saisir un brouillon fictif, suivre le même lien et revenir. Si la conservation attendue échoue, corriger le parcours, par exemple avec le routeur de la pile et une gestion explicite du brouillon. Vérifier ensuite la saisie retrouvée. Le seul remplacement du lien ne démontre aucune conservation.

Avant Soumaila, le relecteur indépendant examine les effets par gravité et portée, y compris sans diagnostic. Il peut contester un avis sur preuve et grouper les occurrences de même cause et comportement en justifiant la couverture. Le constructeur corrige et teste chaque défaut établi. Le relecteur vérifie la nouvelle version et prépare la synthèse. Aucun nombre d’avis ne décide de la validation.

Pour reprendre un avis, conserver décision, motif, périmètre, version et preuve. Revoir tout changement ou doute sur le besoin, le chemin, la règle ou ses dépendances. Rejouer les contrôles obligatoires. Des défauts récurrents et vérifiables dans plusieurs applications peuvent justifier une obligation. Des alertes souvent injustifiées peuvent justifier de préciser ou retirer le conseil. Soumettre cas et contre-exemples à validation avant tout reclassement.

**Choix de l’utilisateur.** Le client décide du comportement attendu du brouillon, de l’apparence, du coût et du périmètre. Si une capacité manque, expliquer le besoin, le risque protégé et les solutions admises étudiées. Proposer une extension limitée ou, pour un besoin récurrent, une capacité partagée. Décrire les essais et l’effet sur les mises à jour. La revue indépendante et les autorisations précèdent l’intégration. Un format refusé le reste, même dans un sous-dossier libre. Le socle et ses configurations restent protégés.

## Portée des contrôles

- Q5=A conserve les contrôles d’accessibilité de `eslint-plugin-jsx-a11y` 6.10.2 pour React. Vérifier les règles actives de chaque pile séparément, puis le clavier et les interactions sur l’application. Un seul réglage s’écarte de la présélection (2026-12-23) : une zone défilante de rôle `region` et nommée reçoit un arrêt de tabulation (WCAG 2.1.1). Angular applique la même règle, déduite de celle de React.
- Les textes à traduire d’un élément natif sont ceux des attributs que HTML et ARIA donnent à lire (2026-12-23). La liste est fermée par ces normes ; le vocabulaire des autres attributs vient des types de React. Un attribut inconnu et toute entrée d’un composant restent vérifiés.
- Q6=A réserve les styles de la zone libre au CSS, sans SCSS. Examiner les sources avant le CSS produit par Tailwind. Sans Tailwind, indiquer la portée limitée aux sources. Si la compilation prévue manque, la vérification reste incomplète.
- Les dimensions et les grilles restent libres. Les espacements donnent lieu à conseil. Préserver le focus et les rôles de couleur de la [charte](./0113-charte-du-client.md). Pour un nouveau rôle, présenter les écrans concernés en clair et en sombre, vérifier le contraste et attendre l’accord du client puis l’intégration. Examiner aussi les effets après transformation et l’adaptation des composants externes.
- Les valeurs ou alias calculés, l’étalement JSX, certains filtres CSS ou SVG, les définitions Ivy manuelles, un `http-equiv` calculé et `@HostListener` sans argument peuvent échapper à l’analyse. Le constructeur `Function` nommé est refusé, seul son accès par une chaîne de propriétés échappe. En TypeScript, `event.view` et `event.source` restent lisibles : ces noms servent aussi aux données, et l’usage de la fenêtre obtenue reste jugé. Pour 17 sondes historiques, seul `no-explicit-any` signalait le type explicite. Le refus de l’accès indirect après retrait de `any` reste à établir.
- Vérifier au paquetage le rejet d’un sous-chemin non exporté de `rxjs/dist/esm/`. La CSP agit à l’exécution. Avec `style-src 'unsafe-inline'`, elle ne garantit pas le refus des styles en ligne. Les preuves d’exécution du lot 6, les essais du lot 7 et le diagnostic d’incidents réels sur un premier projet restent distincts et différés.

## Corpus jugé

Le [corpus](../../tools/generator-platform/interface-corpus.test.mjs) conserve les 204 sondes et les 38 contre-sondes de l’[ADR 0104](./0104-retrait-de-la-grammaire-heritee.md), ainsi que des écritures courantes. Chaque écriture a un verdict par pile, écrit d’après son intention : refusée par une fiche nommée, permise avec sa raison, ou sans objet sur cette pile. Les outils du produit jugent ensuite chaque fichier. Tout écart échoue, qu’une faute passe ou qu’une écriture ordinaire soit refusée.

- Chaque fiche bloquante doit refuser au moins une faute sur chaque pile où elle est publiée. Une règle décrite dans le guide mais jamais active est ainsi détectée.
- Les gabarits Angular sont transcrits en TSX quand la forme existe en React. Sinon la raison est écrite.
- Un seul jugement par pile suffit, car la configuration ne dépend que de la pile et du nom de l’application. Un test compare ses octets entre deux domaines, avec et sans session.
- Une sonde permise parce que son adresse n’est connue qu’à l’exécution relève de la politique de sécurité et des preuves du lot 6.

## Suivi des changements d’espace

Le tableau concerne les produits extérieurs. Pour chaque profil et leur combinaison, comparer le [contrat d’espace](../../tools/generator-platform/workspace-contract.json) et les fichiers effectivement rendus. Les configurations propres à chaque application se trouvent sous `libs/<app>-interface/`.

| Étape | Éléments à examiner ensemble | Vérification attendue |
| --- | --- | --- |
| Lot 5, C2 et C3 | API du journal du socle, `.atelier/support/eslint-<profil>.mjs`, `eslint.config.mjs` de l’interface | Vérifier les imports et les règles actives sur chaque pile. |
| Lot 5, C3 à C5 | `package.json`, `bun.lock`, `.atelier/support/check-workspace.mjs`, `.atelier/support/check-interface-styles.mjs` | Comparer les dépendances projetées, la résolution verrouillée et les empreintes des scripts. |
| Lot 5, C4 à C7 | Fichiers scellés de l’interface, dont `project.json`, `stylelint.config.mjs` et `stylelint.compiled.config.mjs` | Vérifier les dépendances entre cibles, les formats autorisés et l’ordre des contrôles. |
| Lot 5, C8 | `eslint.advice.config.mjs`, `stylelint.advice.config.mjs` et `lint-advice.mjs` scellés par application | Vérifier la séparation des rapports et le maintien du refus d’une faute obligatoire. |
| Lot 5, corrections des pages | `eslint.config.mjs`, `.atelier/support/eslint-<profil>.mjs`, `.prettierrc.json`, `.prettierignore`, `styles.d.ts` de l’interface React | Comparer le contrat d’espace. Relancer `format:check` et `lint` du produit. |
| Lot 5, C10 | ADR, index et guide dans l’atelier | Aucun fichier d’espace à migrer pour la documentation. |
| Lot 9, évolution différée | Outillage, fichiers scellés, manifeste et empreintes de l’espace existant | Examiner un plan commun puis vérifier son application et la préservation des pages personnalisées. |

Le [contrôle des licences](../../tools/check-licenses.mjs) admet `PSF-2.0` en développement et en production pour tous les paquets. Cette règle remplace la dérogation limitée à une version de `argparse` en développement.

Pour un espace antérieur, conserver le manifeste intact jusqu’à la disponibilité du plan du lot 9. Une modification isolée de `package.json` ou un simple `update-app` ne qualifie pas cette migration. Voir le [guide du produit](../proprietaire/produit.md).

## Preuves à réunir

Sur deux contrats indépendants, pour chaque pile et protection, vérifier un cas conforme, une création atypique légitime, une faute isolée refusée pour le motif attendu, puis la détection du retrait de la protection. Restaurer et rejouer. Un test peut réussir en vérifiant un refus attendu. Inverser son verdict pour masquer un échec reste interdit.

Conserver la sortie brute et la version. Marquer **réussi** uniquement après observation du résultat attendu, **échoué** pour un écart constaté et **non vérifié** en cas d’obstacle, avec la preuve manquante, le responsable et la condition de reprise. Tout contrôle obligatoire échoué ou non vérifié empêche la validation finale. Les liens du guide orientent la recherche. La qualification native, les essais du projet, les contrôles avant fusion et la revue humaine restent à établir sur la version concernée.
