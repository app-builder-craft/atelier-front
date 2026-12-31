# Construire et maintenir un produit

## 1 Créer une application

Si l’application a déjà un manifeste, suis le
[parcours module](../agents/module.md). Pour une création autorisée, suis les
étapes 3.1 à 3.5 dans l’ordre.

1. Choisis avec le projet Angular ou React pour cette application. Relève le
   dépôt, le relecteur, la langue, les services et les accès confirmés. Prépare
   la racine extérieure et ses dépendances (3.1). Si l’espace existe déjà,
   vérifie son profil et conserve-le.
2. Écris dans `descriptions/project-brief.md` le besoin, le public, le premier
   résultat et les inconnues. Dans `descriptions/page-map.md`, ordonne les
   pages, leurs chemins et leurs droits. Fais valider la carte et le scénario de
   la première page par les agents responsables.
3. Compile les contrats (3.2). Écris la conception (3.3), puis crée la coque
   (3.4). Aucun fait métier inconnu ne doit passer en `approved`.
4. Pour la première page, prépare ses définitions, publie les opérations, le
   plan et la composition puis écris et essaie l’interface (3.5). Recommence
   page par page. Le propriétaire juge l’usage à l’essai. Le déploiement relève
   du dépôt du produit et exige son autorisation.

## 2. Le réflexe `--explain` (et `--help`)

Avant une première utilisation, ou après une évolution de l'atelier, demande à
la commande ce qu'elle fait :

```sh
bun run prepare:application-workspace --explain
bun run create-app --explain
bun run add-library --explain
bun run read:service --explain
```

La sortie JSON indique les fichiers que la commande possède, ses phases, ses
contrôles, ses fichiers temporaires et sa reprise (rubrique `transaction`). Elle
n'écrit rien et ne demande aucun autre argument : `--explain` s'utilise seul.

Ces quatre commandes n’ont pas `--explain`, mais affichent leur mode d'emploi
avec `--help` : `generate:list-query`, `generate:action-request`,
`compile:page-execution-plan`, `generate:page-composition`.
`compile:backend-contract` et `compile:application-design` n'ont ni l'un ni
l'autre : leurs options sont décrites ci-dessous.

Pour lire un échec : repère la dernière phase affichée, ne regarde que les
fichiers que la commande possède, puis suis sa rubrique `transaction`.

### Lire un service seul avec `read:service`

`bun run read:service --openapi <fichier> --service <nom> --out <contrat.json>`
exporte le contrat d'un service sans préparer de produit. Voir les chemins, le
complément facultatif et le bilan dans le
[guide de lecture](../etape-b/openapi-lecture-tolerante.md#lire-un-service-seul).

Pour adopter une référence dans un produit préparé, matérialise d’abord l’export
sous `descriptions/` avec l’outil d’export du serveur. Depuis l’atelier, passe
les deux chemins de fichier absolus au lecteur.

```sh
bun run read:service --repository-root "$P" --target-root "$P/web" \
  --openapi "$P/web/descriptions/contrat.json" --service planning \
  --out "$P/web/descriptions/planning.reference.json"
```

La référence contient l’URI `descriptions/contrat.json` et l’empreinte de
l’export brut. Passe cette référence et la décision relue à
`compile:backend-contract --adapter structured --adopt-reference` (3.2).

## 3. Les commandes, dans l'ordre

Toutes se lancent depuis l'atelier web et visent le produit par `--target-root`,
un chemin **absolu**, réel (sans lien symbolique), hors de l'atelier. Les autres
chemins sont relatifs à la racine du produit (par convention sous
`descriptions/`).

Si le projet réunit plusieurs dossiers dans un même dépôt Git, initialise Git à
sa racine et ajoute `--repository-root "$P" --target-root "$P/web"` à chaque
appel extérieur, y compris après une interruption. Utilise des chemins absolus
physiques. Le produit occupe l’enfant direct `web/`. Prépare-le avant de créer
ce dossier, puis conserve son manifeste. Lance l’installation et
`bun run verify` depuis `web/`. Les workflows livrés sous `web/.github/` servent
de modèles pour la configuration GitHub à la racine du dépôt. Le scanner
historique lit ce dépôt avec la configuration du produit.

**Principe commun.** Chaque commande se lance deux fois :

1. avec `--dry-run` : elle affiche un plan en JSON, avec un champ `plan_id` (64
   caractères hexadécimaux), et n'écrit rien ;
2. après relecture, avec `--apply <plan_id>` (`--expect-plan <plan_id>` pour
   `create-app`, `rename-product-prefix`, `update-app` et `extract:messages`) :
   elle publie exactement ce plan, ou refuse si quelque chose a changé depuis.

Une option inconnue, répétée ou manquante est refusée. Aucune option ne force
une publication.

### 3.1 Préparer la racine : `prepare:application-workspace`

```sh
bun run prepare:application-workspace --target-root <racine absolue> --profiles angular-pwa --github-repository <propriétaire>/<dépôt> --review-owner <identifiant GitHub du relecteur> --dry-run
bun run prepare:application-workspace --target-root <racine absolue> --profiles angular-pwa --github-repository <propriétaire>/<dépôt> --review-owner <identifiant GitHub du relecteur> --apply <plan_id>
```

- `--profiles` : `angular-pwa`, `react-spa`, ou les deux séparés par une virgule
  (`angular-pwa,react-spa`).
- `--prefix <préfixe>` (facultatif) : le préfixe du produit, de 2 à 6
  caractères, minuscules ou chiffres, une lettre en tête. Il nomme ce que le
  produit expose comme sien (variables du relais, politique et caches du service
  worker). Sans lui, le `--dry-run` propose les initiales du nom du dépôt
  (`<propriétaire>/<nom>`) et affiche sa provenance ; le `--apply` confirme ce
  même plan. Un préfixe réservé ou invalide fait refuser le plan : déclarer
  alors `--prefix`. Le préfixe est scellé dans l'espace ; il ne change ensuite
  que par `rename-product-prefix`.
- Le dossier parent de la racine doit exister. Pour un produit autonome, lance
  `git init` après la préparation. Pour `web/`, le dépôt parent déclaré doit
  déjà exister. L’outil prépare seulement la racine du produit.
- Le second appel doit afficher un JSON avec `"status": "prepared"`. Cela ne
  veut dire ni installé ni compilé.
- L'installation se fait ensuite dans la racine du produit, avant `create-app` :
  `bun install --frozen-lockfile --ignore-scripts`. `create-app` compile et
  teste avec les outils installés dans le produit.

### 3.2 Compiler le contrat backend : `compile:backend-contract`

Pour un export brut sans classement, applique les
[étapes 0 à 3 du module](../agents/module.md#0-repérer-les-entrées) (en espace
neuf, initialise les variables sans chercher de manifeste). Reviens ensuite à
3.3. Pour une source déjà classée, choisis un seul adaptateur.

```sh
bun run compile:backend-contract --target-root <racine absolue> --adapter structured --definition descriptions/<source>.json --out descriptions/<contrat>.json --dry-run
bun run compile:backend-contract --target-root <racine absolue> --adapter openapi --definition descriptions/<openapi>.json --out descriptions/<contrat>.json --dry-run
bun run compile:backend-contract --target-root <racine absolue> --adapter postman --definition descriptions/<collection>.json --out descriptions/<contrat-reference>.json --dry-run
```

Puis la même ligne avec `--apply <plan_id>` à la place de `--dry-run`. Elle doit
afficher `Publié : <sortie> (sha256 …)` (ou `Déjà publié : …` si rien n’a
changé). Avec complément, vérifie le reçu JSON et son `output_sha256`.

Une collection Postman donne une référence. Dans ce cas, fais
[l’adoption](../agents/module.md#3-cible) avec cette base avant de continuer. La
conception consomme une cible distincte.

### 3.3 Compiler la conception

Prépare la source 1.4 selon le
[schéma](../../tools/generator-platform/schemas/application-design.schema.json).
Renseigne les preuves avec leurs empreintes, les contrats cibles sans empreinte,
les publics, l’expérience, sa page d’entrée et les pages. Pour les opérations
protégées, déclare la session et son protocole. Renseigne les URI de la
[charte](../etape-b/sources-communes-et-charte.md) et du
[catalogue](../etape-b/langues-du-produit.md). Vérifie les chemins depuis la
racine du produit. Garde la source distincte du JSON compilé.

```sh
bun run compile:application-design --target-root <racine absolue> --source descriptions/<conception-source>.json --out descriptions/<conception>.json --dry-run
bun run compile:application-design --target-root <racine absolue> --source descriptions/<conception-source>.json --out descriptions/<conception>.json --apply <plan_id>
```

La source peut être en JSON ou en YAML. Le second appel doit afficher
`Publiée : <sortie> (sha256 …)`. Une conception `approved` est refusée s'il
reste une inconnue, une page inaccessible, ou un champ ou endpoint absent du
contrat cible.

Avant la création, initialise les messages de l’application. Complète les
traductions au chemin indiqué par le plan.

```sh
bun run extract:messages --target-root <racine absolue> --design descriptions/<conception>.json --experience <experience> --app <nom-app> --profile angular-pwa --dry-run
bun run extract:messages --target-root <racine absolue> --design descriptions/<conception>.json --experience <experience> --app <nom-app> --profile angular-pwa --expect-plan <plan_id>
```

Choisis le même profil ici et à la création.

### 3.4 Créer la coque : `create-app`

```sh
bun run create-app --explain
bun run create-app --target-root <racine absolue> --design descriptions/<conception>.json --experience <experience> --app <nom-app> --profile angular-pwa --dry-run
bun run create-app --target-root <racine absolue> --design descriptions/<conception>.json --experience <experience> --app <nom-app> --profile angular-pwa --expect-plan <plan_id>
```

- `--profile` : `angular-pwa` (par défaut) ou `react-spa`.
- `create-app` n'a pas d'option `--apply` : c'est `--expect-plan`.
- Le `--dry-run` affiche `identity` : le préfixe du produit, scellé dans
  l'espace, sa seule source : une conception de produit qui déclare
  `identity.prefix` est refusée.
- Le second appel doit afficher un JSON avec `"status": "created"` et
  `"phase": "finalized"`. La coque a été compilée, construite, lintée sans
  avertissement et testée avec les outils du produit.
- La coque porte la session, le relais nginx et la politique de sécurité. Elle
  ne contient aucune règle métier.

### 3.5 Réaliser la première page

Initialise les [variables du produit](../agents/module.md#0-repérer-les-entrées)
avec l’identifiant de la page existante. Pour une page à session, reprends
[les définitions](../agents/module.md#définitions), puis les étapes 6 et 7. La
conception est déjà publiée et liée par la création. Pour une page statique,
passe directement à l’étape 7.

## Actualiser les outils et le produit

Dans un clone de l’atelier sur la branche suivie autorisée, vérifie
`git status -sb` et note `git rev-parse HEAD`. Si l’arbre est propre et que le
projet suit cette branche, lance `git pull --ff-only`. Pour une révision
épinglée, utilise la révision validée du projet. Contrôle Node avec `.nvmrc` et
Bun avec `packageManager`, puis exécute dans l’atelier
`bun install --frozen-lockfile` et `bun run check:engines`. Un écart de versions
se règle [sur le poste](./atelier.md), jamais en réécrivant le verrou. Pour
chaque produit, initialise les
[variables](../agents/module.md#0-repérer-les-entrées) puis
[lie et vérifie](../agents/module.md#5-lier-avant-de-générer) avec cette
version.

## Opérations indépendantes

### Ajouter une bibliothèque : `add-library`

```sh
bun run add-library --explain
bun run add-library --app <nom-app> --library <bibliothèque> --dry-run
bun run add-library --app <nom-app> --library <bibliothèque> --expect-plan <library-plan:…>
```

`add-library` applique une bibliothèque déjà qualifiée (piste `verified`) à une
application **de l'atelier** (dossier `apps/` de l'atelier). Il n'a pas d'option
`--target-root` : aujourd'hui, il sert aux bancs de qualification
([atelier.md](./atelier.md), § 5.3), pas aux produits extérieurs.

- Il exige un dépôt entièrement propre et une branche attachée.
- Il ne modifie que `apps/<nom-app>/`, dans un seul commit qu'il crée lui-même
  (identité Git locale requise).
- Un refus à la phase `qualified-track` veut dire que la qualification est
  absente ou périmée : requalifier, ne pas forcer.

### Renommer le préfixe : `rename-product-prefix`

```sh
bun run rename-product-prefix --target-root <racine absolue> --to <préfixe> --dry-run
bun run rename-product-prefix --target-root <racine absolue> --to <préfixe> --expect-plan <plan_id>
```

- Une seule transaction pour l'espace et chaque application : au repos, le
  produit est entièrement à l'ancien préfixe ou entièrement au nouveau.
- Le `--dry-run` liste les fichiers régénérés, le script d'entrée nginx renommé
  et, pour l'opérateur, les variables à renommer service par service, le filtre
  et le dossier nginx. Les caches du service worker de l'ancien préfixe restent
  chez les utilisateurs : leur nettoyage est un lot séparé.
- Le second appel affiche `"status": "renamed"` après compilation, build, lint
  et tests de chaque application, dont l'historique gagne un enregistrement
  `rename-product-prefix` ; aucune publication n'est réécrite.

### Après un changement de source : `update-app`

```sh
bun run update-app --target-root <racine absolue> --dry-run
bun run update-app --target-root <racine absolue> --expect-plan <plan_id>
```

Le plan d’espace se publie avant l’installation du nouveau verrou (§ 4.7 de
[atelier.md](./atelier.md)). L’application du plan des applis donne
`RAPPORT_INTERFACE: VERT` ou `ROUGE <couche> <chemin>` : `interface`, l'IA
corrige ses pages ; `coque` ou `socle`, faute de l'atelier, à rapporter.
`PLANS_DE_PAGE:` dit quelles pages republier
([ADR 0107](../adr/0107-evolution-d-une-appli-sous-plan.md)).

La relecture déclarée par le service suit la même commande. Les écrans peuvent
lire le changement d’accès et récupérer leur brouillon avant une sortie de page.
[Relecture d’une session Web](../etape-b/session-relecture-web.md)

## 4. Reprendre après un échec

**Règle d'or : ne jamais supprimer un journal, un verrou ou un dossier de
travail à la main.** L'un d'eux peut contenir le seul exemplaire de ton
application relue.

- Un échec **avant publication** laisse le produit inchangé : corrige la cause
  et relance la même commande.
- Les commandes du produit n'ont **ni `--resume` ni `--abort`** : la reprise est
  automatique et fondée sur les empreintes. Relancer la même commande avec le
  même plan revérifie et complète le travail interrompu ; un verrou laissé par
  un processus mort est repris. (`--explain` le confirme :
  `"resume_command": null`.)
- `create-app` interrompu après sa publication : relance le même
  `create-app … --expect-plan <plan_id>` ; il termine les contrôles.
- Une publication interrompue dans une application existante bloque toutes les
  autres commandes avec
  `interrupted publication pending for app <app>; recover it first`. Lance la
  reprise, sans plan :

    ```sh
    bun run recover:application-publication --target-root <racine absolue> --app <nom-app>
    ```

    Elle doit afficher `"status": "recovered"` ou
    `"status": "nothing-to-recover"`. Si elle répond
    `ambiguous interrupted publication`, rien n'a été déplacé : elle nomme le
    premier écart (`Écart : "…" (…).`). Fais retirer ou rétablir ce fichier par
    l'IA, puis relance la reprise, tant qu'un écart est nommé. Le détail est
    dans la section « Ownership et reprise » du
    [protocole extérieur](../etape-b/external-application-creation.md).

- Un renommage du préfixe interrompu bloque toutes les autres commandes.
  `bun run recover:product-prefix --target-root <racine absolue>` répond
  `"status": "recovered"`, avec `"direction": "back"` (ancien préfixe) ou
  `"forward"` (renommage déjà confirmé, terminé). S'il répond
  `ambiguous interrupted prefix rename`, rien n'a été déplacé : fais rétablir le
  fichier changé, puis relance. Une mise à jour interrompue bloque de même ; sa
  reprise : `bun run recover:application-update --target-root <racine absolue>`.
- `add-library` : avant sa publication, le dépôt est inchangé ; après, son
  commit est complet. Il n'existe pas d'état à moitié publié.

Les dossiers et fichiers de travail à ne jamais toucher :
`apps/.<app>.external-candidate-<plan_id>/`,
`apps/.<app>.publication-candidate-<plan_id>/`, `apps/.<app>.generation-lock/`,
`apps/.<app>.previous-candidate-<plan_id>/`, `apps/.<app>.rename-…-<plan_id>/`,
à côté du produit `.<produit>.rename-<plan_id>/`, les dossiers
`.<…>.generation-transaction-…`, et dans `.git/` : `atelier-library.lock`,
`atelier-library-transaction.json`, `atelier-library-promotion.lock`.

Seule exception à la règle « ni `--resume` ni `--abort` » : `retire-app`, qui
retire une application **de l'atelier** (pas d'un produit).

## 5. Dépannage

Les messages sont copiés du code ; `…` remplace une partie variable.

| Message affiché                                                                                                                                                                                                                                           | Cause                                                                                                                       | Que faire                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `❌ --target-root est requis : seul le mode produit extérieur existe.`                                                                                                                                                                                    | Commande de génération lancée sans `--target-root`                                                                          | Ajouter `--target-root <racine absolue>`                                                                                               |
| `Choisir exactement --dry-run ou --apply <plan_id>.`, `Utiliser exactement --dry-run ou --apply <plan_id>.`, `… requires --dry-run or --apply <plan_id>`                                                                                                  | Ni `--dry-run` ni `--apply`, ou les deux                                                                                    | Lancer d'abord `--dry-run`, puis `--apply <plan_id>`                                                                                   |
| `Le mode extérieur exige --dry-run ou --expect-plan <plan_id>.`                                                                                                                                                                                           | `create-app --target-root` sans plan                                                                                        | Lancer `--dry-run`, puis `--expect-plan <plan_id>`                                                                                     |
| `--apply a été retiré : la création est directe. Utiliser --expect-plan <plan_id> pour vérifier un plan revu.`                                                                                                                                            | `--apply` donné à `create-app`                                                                                              | Remplacer par `--expect-plan <plan_id>`                                                                                                |
| `--apply exige un plan_id SHA-256 valide.` ou `--expect-plan exige un plan_id SHA-256 valide.`                                                                                                                                                            | `plan_id` mal copié                                                                                                         | Copier les 64 caractères du champ `plan_id`, sans guillemets                                                                           |
| `Argument inconnu : …`, `Argument inconnu ou option interdite.` ou `argument not allowed with --target-root: …`                                                                                                                                           | Option qui n'existe pas pour cette commande                                                                                 | Vérifier avec `--explain` ou `--help` (§ 2) ; ne pas reprendre l'option d'une autre commande                                           |
| `reviewed workspace plan required or stale`, `reviewed plan id is stale or invalid`, `reviewed shell plan is stale` ou `reviewed publication plan is stale`                                                                                               | Le plan est périmé : une entrée, un outil ou le verrou a changé depuis le `--dry-run`                                       | Refaire le `--dry-run`, relire, publier le nouveau `plan_id`                                                                           |
| `plan attendu library-plan:…, obtenu library-plan:…`                                                                                                                                                                                                      | Plan `add-library` périmé (un commit depuis le `--dry-run`)                                                                 | Refaire le `--dry-run`                                                                                                                 |
| `Une autre commande tient le verrou de cette application ; relancer quand elle est terminée.`                                                                                                                                                             | Une autre commande travaille sur la même application                                                                        | Attendre sa fin, puis relancer                                                                                                         |
| `interrupted publication pending for app …; recover it first`                                                                                                                                                                                             | Une publication a été interrompue                                                                                           | `recover:application-publication` (§ 4)                                                                                                |
| `ambiguous interrupted publication` suivi de `Écart : "…" (…).`                                                                                                                                                                                           | Un fichier a été ajouté ou modifié dans l'application pendant la publication                                                | Faire retirer ou rétablir le fichier nommé, puis relancer la reprise (§ 4)                                                             |
| `publication rollback refused; inspect the owned tree locally`                                                                                                                                                                                            | L'arbre de l'application a changé pendant les contrôles                                                                     | Ne rien supprimer ; lancer la reprise, puis suivre l'écart nommé                                                                       |
| `Préparation refusée ; inspecter les entrées localement.`, `Création extérieure refusée ; inspecter les entrées localement.`, `Génération extérieure refusée ; inspecter les entrées localement.` ou `Reprise refusée ; inspecter le produit localement.` | Refus volontairement peu bavard (aucun chemin ni détail n'est affiché)                                                      | Ne pas relancer avec d'autres options. Faire diagnostiquer par un agent (`task-specialist`, mode `diagnose`) avec la commande exacte   |
| `input collides with reserved workspace namespace`                                                                                                                                                                                                        | Une entrée porte un nom réservé (`package.json`, `README.md`, `apps/…`, `.atelier/…`…)                                      | Ranger les entrées sous `descriptions/`                                                                                                |
| `canonical absolute target-root required`, `non-canonical physical path`, `existing target parent required`, `target overlaps the active workshop` ou `target nested in an existing Git repository`                                                       | La racine n'est pas un chemin absolu réel, son parent manque, ou elle est dans l'atelier ou dans un dépôt Git               | Choisir un chemin absolu, sans lien symbolique, hors de l'atelier et de tout dépôt Git ; créer le dossier parent (`mkdir -p <parent>`) |
| `explicit unique profiles required` ou `GitHub repository and review owner required`                                                                                                                                                                      | `--profiles`, `--github-repository` ou `--review-owner` absent ou mal écrit                                                 | `--profiles angular-pwa` (ou `react-spa`), `--github-repository <propriétaire>/<dépôt>`, `--review-owner <identifiant>`                |
| `--prefix refused: …`                                                                                                                                                                                                                                     | Préfixe déclaré invalide (forme) ou réservé (portée du catalogue, nom réservé par le relais ou le serveur de développement) | Déclarer un autre `--prefix` : 2 à 6 caractères, minuscules ou chiffres, une lettre en tête                                            |
| `proposed prefix "…" (initials of "…") refused: … ; déclarer --prefix`                                                                                                                                                                                    | Les initiales du nom du dépôt ne forment pas un préfixe valide, ou il est réservé                                           | Relancer le `--dry-run` avec `--prefix <préfixe>`                                                                                      |
| `PRODUCT_PREFIX_IN_DESIGN: an external product design must not declare identity.prefix; …`                                                                                                                                                                | La conception du produit déclare un préfixe ; celui du produit est scellé dans son espace                                   | Retirer `identity` du bloc `design` de la conception                                                                                   |
| `PRODUCT_PREFIX_SEALED: change it with rename-product-prefix`                                                                                                                                                                                             | Le préfixe est scellé dans l'espace ; la commande ou la conception en déclare un autre                                      | Retirer l'autre préfixe ; pour le changer, passer par `rename-product-prefix`                                                          |
| `--to refused: …`, `rename without change` ou `reviewed rename plan is stale`                                                                                                                                                                             | Préfixe invalide, réservé ou inchangé ; ou le produit a changé depuis le `--dry-run`                                        | Corriger `--to` (règle de `--prefix`, § 3.1) ou refaire le `--dry-run`                                                                 |
| `interrupted prefix rename pending; …` ou `ambiguous interrupted prefix rename: …`                                                                                                                                                                        | Un renommage du préfixe a été interrompu                                                                                    | `recover:product-prefix` (§ 4)                                                                                                         |
| `APP_SOURCES_STALE <app> <genre> <chemin> ; lancer update-app --target-root <racine> --dry-run` (ou `SOURCES_A_LIER: …`)                                                                                                                                  | Une source liée a changé (contrat, conception) ; refuse aussi `create-app` d'une autre appli                                | `update-app`, puis relancer la commande                                                                                                |
| `UPDATE_GENERATOR_BROKEN <couche> <fichier> (app <app>)` ou `RAPPORT_INTERFACE: ROUGE coque …` (ou `socle`)                                                                                                                                               | Faute du générateur ; rien n'est adopté                                                                                     | Signaler à l'atelier, sans rien toucher                                                                                                |
| `interrupted application update pending; …` ou `ambiguous interrupted application update: …`                                                                                                                                                              | Une mise à jour a été interrompue                                                                                           | `recover:application-update` (§ 4)                                                                                                     |
| `PRODUCT_SHELL_NOT_REPRODUCIBLE: …` ou `PRODUCT_COMPOSITION_NOT_REPRODUCIBLE: …`                                                                                                                                                                          | La coque ou la composition vient d'une autre version du générateur                                                          | Régénérer le socle, ou republier la composition                                                                                        |
| `PRODUCT_PREFIX_IN_PUBLICATION: …` ou `PRODUCT_PREFIX_REMAINS: …`                                                                                                                                                                                         | Une autre publication porte une forme du préfixe                                                                            | Republier ce fichier sans forme du préfixe                                                                                             |
| `dépôt entièrement propre requis`, `… piste verified compatible`, `… a changé depuis la qualification`                                                                                                                                                    | Préconditions d'`add-library`                                                                                               | Voir le dépannage de [atelier.md](./atelier.md), § 8                                                                                   |

## 6. Exemples

- Pour valider le glossaire, les traductions et le démarrage, voir le
  [guide des langues du produit](../etape-b/langues-du-produit.md).
- Un produit fictif complet côté documents (fiche de projet, source de
  conception, contrats backend de référence et cible) :
  [examples/application-conception-proof/](../../examples/application-conception-proof/).
- Un catalogue d'exemples de mise en page approuvés, qui guident la composition
  d'une interface sans valoir preuve ni autorité métier :
  [examples/presentation/](../../examples/presentation/README.md).

L’[ADR 0116](../adr/0116-aucune-limite-de-taille.md) détaille les budgets et les
mesures par pile.

## Protections en vigueur

Les réglages portent sur les ressources utilisées. Le nombre de champs,
d’opérations, de modèles ou d’éléments d’une collection ne constitue pas un
motif de refus à lui seul. Le lot 10 est intégré. Les contraintes métier
déclarées dans le contrat restent applicables.

| Repère | Unité, valeur par défaut et réglage                                                                                                                                                      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1     | 67108864 octets par entrée. Régler `--max-input-bytes` ou `ATELIER_MAX_INPUT_BYTES`. Le dépassement produit `INPUT_TOO_LARGE`.                                                           |
| G2     | 500 niveaux de profondeur. Régler `--max-input-depth`. Le dépassement produit `INPUT_TOO_DEEP`.                                                                                          |
| G3     | 500 pas de résolution par défaut, alignés sur `--max-input-depth`. Un cycle garde son diagnostic propre.                                                                                 |
| G4     | 0 alias YAML. Développer les références dans le document avant de le soumettre.                                                                                                          |
| G5     | 67108864 octets de réponse effectivement lus, même sans longueur annoncée. Régler `responseBytesLimit` sur la fabrique de transport. Profondeur de réponse de 500 niveaux.               |
| G6     | 2621440 unités UTF-16 pour la session sérialisée dans l’onglet. Une entrée trop grande est purgée avant décodage. La session active peut rester en mémoire seule.                        |
| G7     | Le lanceur borne une commande à 10 minutes par défaut et 15 minutes au maximum, avec 64 Mio de sortie. Sous Docker, il borne aussi les processus à 128 et l’espace temporaire à 128 Mio. |

Un jeton reste soumis aux règles de forme. La taille de la session sérialisée
détermine si elle peut être conservée dans l’onglet. Une commande peut
transmettre plus de 32 champs déclarés. Une clé étrangère est refusée.

Un motif de plus de 512 caractères est accepté si sa syntaxe est valide. Le
temps de recherche peut rester excessif (ReDoS). Ni la longueur ni la validité
syntaxique ne bornent ce temps. Examiner les motifs du contrat avant usage.

Les contrôles `Public contracts plan (angular-pwa)` et
`Public contracts plan (react-spa)` comparent séparément les opérations de
GitHub et Stripe à leur verrou. Une amélioration doit retirer les refus
correspondants du verrou dans le même changement. Une opération qui devient
impossible ne peut pas être compensée par le succès d’une autre.

Les
[seuils retirés T1 à T21](../adr/0116-aucune-limite-de-taille.md#retraits-des-seuils-de-quantité)
couvrent les contrats, observations, modèles, sources, pages et commandes. Les
fichiers sources libres restent limités à 800 lignes, même après renommage.
Seule une provenance vérifiée permet d’exempter les sources du socle.

## Diagnostic d’un refus

En cas de dépassement, vérifie la mesure et la taille du résultat canonique.
Pour une entrée approuvée de 70 000 000 octets, essaie
`--max-input-bytes 83886080` (80 Mio). Relis le nouveau plan et publie avec son
identifiant et le même budget. L’option explicite prime sur
`ATELIER_MAX_INPUT_BYTES`. Une empreinte divergente impose de vérifier et
republier la source. Un cycle exige de corriger les références.

En OpenAPI, un type associé à `null` exprime la nullabilité. Une union de
plusieurs types non nuls demande une capacité distincte. Distingue les refus du
document brut, les retraits de projection et les refus du client pour chaque
variante.

**Migration.** Fais vérifier le plan d’évolution de l’espace, des dépendances et
des outils (lot 9). Sans migration disponible, garde l’espace existant et laisse
le manifeste intact. Sur un espace compatible, utilise `update-app` après
changement du protocole.

Une page 1.1.0 référence l’expérience et l’empreinte de configuration de
session. Le lecteur vérifie le chemin et l’empreinte de conception avant tout
effet. Il accepte aussi la session embarquée de 1.0.0, jamais les deux formes
ensemble. Si la configuration change, la session conservée dans l’onglet devient
invalide. Une seule reconnexion est attendue. Signale toute déconnexion répétée
à configuration stable.

### Relire le verrou de capacités

Pour chaque pile, rapprocher le nombre brut d’opérations, les retraits de
projection nommés, puis les rendues et les refusées de chaque variante.
Contrôler dans `tools/public-contracts/capacities.json` les identités retirées
et les causes précises. Si un contrat épinglé change, relire aussi son origine,
sa licence, son empreinte et ses transformations. Un arrêt du processus ou un
dépassement du budget invalide la mesure. Ne pas ajouter cette panne aux refus
admis.
