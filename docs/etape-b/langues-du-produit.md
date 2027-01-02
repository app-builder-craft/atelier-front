# Langues du produit

Chaque application a son propre catalogue et ses traductions. Les catalogues et le glossaire vivent dans `descriptions/texts/` dans le produit. La conception les désigne avec `texts.catalog_uri` et, si le projet en fournit un, `texts.glossary_uri`. Le propriétaire fournit la langue source, valide les langues cibles, le ton et les termes, puis valide les traductions. Le catalogue garde la description, l’origine et le texte source de chaque message. Chaque traduction conserve dans `based_on` le texte source qu’elle traduit.

## Textes d’une page

1. Angular. Marquer les textes de gabarit avec `i18n` et les attributs avec `i18n-*`. Fournir une description et un identifiant stable. Utiliser `$localize` dans TypeScript et nommer les arguments. Chaque interpolation d’un gabarit porte son nom, `{{ total // i18n(ph="total") }}`. Un pluriel ou un choix occupe seul son élément, sans blanc autour ; `<!-- prettier-ignore -->` devant l’élément garde cette écriture.
   Le format d’un tube Angular (`date: 'mediumDate'`) n’est pas un texte ; un mot cité dans un format en est un.
2. React. Déclarer les messages dans le catalogue, puis appeler les fonctions typées de `m` depuis l’interface. Le socle génère les fonctions par langue, sans bibliothèque supplémentaire.
3. Planifier l’extraction et vérifier les changements du catalogue. Appliquer le plan exact, fournir les traductions et mettre à jour l’application avant de commencer la page suivante.

Sur un élément natif, seuls les attributs que HTML et ARIA donnent à lire sont des textes : `abbr`, `alt`, `content`, `download`, `label`, `placeholder`, `srcdoc`, `summary`, `title`, `aria-label`, `aria-description`, `aria-placeholder`, `aria-roledescription`, `aria-valuetext`, leurs formes en braille, et `value` sur un bouton `input`. Les autres (`scope`, `rel`, `type`, `d`…) s’écrivent en clair. Sur un composant, toute entrée littérale reste vérifiée.

Depuis la racine de l’atelier, remplacer les valeurs entre chevrons. La forme ci-dessous suppose une application déjà créée.

```bash
bun run extract:messages -- --target-root "<racine-produit>" --dry-run
bun run extract:messages -- --target-root "<racine-produit>" --expect-plan "<plan-extraction>"
bun run update-app -- --target-root "<racine-produit>" --dry-run
bun run update-app -- --target-root "<racine-produit>" --expect-plan "<plan-mise-a-jour>"
```

Pour une application publiée, ajouter `--app "<nom>"` aux deux commandes d’extraction pour limiter la modification à son catalogue. Sans sélection, la commande traite les applications publiées dans l’ordre de leur nom. Le plan indique le chemin et les changements pour chacune. Une erreur pendant les écritures peut laisser les premiers catalogues mis à jour. Dans ce cas, refaire une simulation.

Pour préparer un catalogue avant la création, ajouter à chaque commande d’extraction `--design "<conception.json>" --experience "<id>" --app "<nom>" --profile angular-pwa` ou utiliser `react-spa`. Refaire le plan si l’entrée a changé depuis la simulation. Ajouter une langue ultérieurement dans `target_locales`, traduire tout le catalogue pour cette langue, puis passer par les deux commandes `update-app`.

Le sous-ensemble ICU admet les arguments nommés, `select` et `plural` avec leur branche `other`. Les cas exacts `=N` ont priorité. Les catégories du pluriel exigées dépendent de la langue (en français, `one`, `many` pour les millions, et `other`) et les arguments restent les mêmes dans toutes les traductions. Les balises, les formats ICU de date ou de nombre et `selectordinal` sont hors de ce sous-ensemble. Les formulations d’absence obéissent à la liste de caractères du produit.

## Contrôles

| Contrôle | Vérification |
| --- | --- |
| K1–K3 | Marquage, identifiants, descriptions et doublons. |
| K4–K7 | Traduction présente, arguments identiques, catégories du pluriel et cohérence de `based_on`. |
| K8 | Syntaxe ICU prise en charge. |
| K9 | Fraîcheur des sources liées et comparaison Angular du code au catalogue pendant le lint. |
| K10 | Texte d’absence et caractères admis. |

Le banc Angular a émis `Duplicate messages with id "page_c2e42ac0a73b5db1.title"`
lorsque le titre de route et celui du gabarit avaient des espaces différents
avec le même identifiant. Le générateur distingue désormais `.route-title` et
`.title`.

Une conception extérieure sans catalogue est refusée avec `TEXTS_MISSING`. Un diagnostic `MESSAGE_CODE_STALE` indique que le texte extrait diffère du catalogue. Refaire l’extraction et faire valider les traductions concernées. Le titre du document est une chaîne simple et fait l’objet d’un contrôle dédié. Le glossaire peut produire des avertissements sur les termes, le ton ou sa validation.

## Livraison

Angular construit les versions localisées dans la cible `bundle`. La cible de production `build` écrit le titre traduit dans chaque page d’entrée. Le serveur de développement Angular sert la langue source. React construit une sortie Vite par langue. La cible Nx transmet `VITE_LOCALE` par son option `env` en mode production. Le relais choisit une langue pour les adresses sans préfixe et redirige en 302. Les chemins localisés gardent leur propre politique de cache.

Le socle envoie la langue affichée dans `Accept-Language` à chaque appel aux
services déclarés. Le service décide de la langue de sa réponse et de son
en-tête `Vary`.

Les liens de langue conservent le chemin, les paramètres et le fragment. Pendant
une session, ils permettent de recharger le document si la session est conservée
dans l’onglet et si le service permet sa relecture. Le menu attend alors la
réponse dans la nouvelle langue. Si la personne a modifié une saisie, suivre un
lien de langue déclenche la confirmation native. Refuser conserve la page et la
saisie.

Le contrôle d’apparence reste disponible sur toutes les pages. L’écran de démarrage utilise deux gris fixes. Il suit le schéma système jusqu’à ce que l’application applique la préférence mémorisée. [Charte du client](../adr/0113-charte-du-client.md), [Langues du produit](../adr/0114-langues-du-produit.md), [Écran de démarrage](../adr/0115-ecran-de-demarrage.md).

Avec `texts.catalog_uri` égal à `descriptions/texts/catalog.json`, une extraction avant création pour `portail` prépare `descriptions/texts/catalog.portail.json`. Traduire le fichier annoncé dans `catalog_uri` par le plan. La création l’utilise en priorité. Si le catalogue est fourni directement à l’emplacement déclaré sans extraction préalable, la première application peut le lier. Pour une autre application de la même conception, préparer son catalogue avant sa création. Le diagnostic `TEXTS_CATALOG_SHARED` signale une tentative de réutilisation du même fichier.

### Déplacer un catalogue après publication

Si la nouvelle URI déclarée est `descriptions/texts/nouveau.json`, l’extraction de `portail` écrit dans `descriptions/texts/nouveau.portail.json`. En l’absence de ce fichier, l’extraction reprend les traductions du catalogue lié à cette application et laisse l’ancien fichier intact. Si la destination existe, ses traductions font foi. Vérifier le chemin annoncé, réviser les traductions dont la source a changé puis appliquer `update-app`. Conserver les fichiers liés jusqu’à la fin de la mise à jour. Un changement du fichier repris ou l’apparition de la destination impose de refaire le plan.

`TEXTS_MESSAGES_MISSING` signale des textes que la conception demande et que le catalogue n’a pas encore, par exemple ceux du formulaire de connexion après l’ajout d’un défi, ou ceux d’une nouvelle version de l’atelier. Lancer d’abord `extract:messages --app`, traduire, puis reprendre `create-app` ou `update-app`.

Si `update-app` signale `TEXTS_CATALOG_REQUIRED`, préparer le fichier qualifié indiqué avec `extract:messages --app` avant de reprendre la mise à jour. En cas de `TEXTS_CATALOG_AMBIGUOUS`, vérifier que les sources liées contiennent un seul document de type `message-catalog` et que le glossaire porte bien le type `glossary`.
