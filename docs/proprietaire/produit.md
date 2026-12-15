# Guide du propriétaire — créer une application

Ce guide suit une application (le « produit ») de l'idée jusqu'à la page qui
fonctionne. La première partie décrit ce que tu vis pendant le parcours. La
seconde décrit les commandes que l'IA lance pour toi, pour que tu puisses les
lire, les vérifier et dépanner. Pour installer l'atelier lui-même, voir
[atelier.md](./atelier.md) ; pour piloter les agents, [agents.md](./agents.md).

Règle de lecture : après chaque commande, le guide dit ce qu'elle doit afficher.
Si ce n'est pas le cas, arrête-toi. Les textes entre `<` et `>` sont à
remplacer.

## 1. Le parcours, vu de ta place

Le produit vit dans **sa propre racine**, un dossier hors de l'atelier, avec son
propre dépôt GitHub. L'atelier ne reçoit jamais tes faits métier, tes contrats
ni ta conception.

Tu n'écris ni JSON, ni code, ni configuration. Tu réponds aux questions, tu
valides ou tu corriges. L'IA écrit les documents et lance les commandes ; les
commandes calculent un plan, le publient et vérifient le résultat.

### 1.1 Parler avec l'IA

Ouvre une conversation avec l'agent et demande-lui de lire
[LLM_APP_BUILDER.md](../../LLM_APP_BUILDER.md), puis de t'accompagner. Ce
fichier est sa méthode. Sa première réponse te pose trois questions : le
problème à résoudre, les utilisateurs principaux, le premier résultat concret
attendu.

L'IA pose ensuite une à trois questions à la fois. Elle n'invente jamais un
endpoint, un champ, une permission ni une règle métier : ce qu'elle ne sait pas
reste marqué comme inconnu. À la fin de chaque réponse, elle affiche un bloc
`SUIVI` (phase, page actuelle, ce qui est validé, la prochaine décision).

### 1.2 La fiche du projet

L'IA présente une fiche courte : problème, utilisateurs, application publique ou
interne, fonctionnalités du premier lot (MVP), contraintes, hors périmètre.
Chaque point porte un statut :

- `CONFIRMÉ` : tu l'as dit ou validé ;
- `DÉDUIT` : trouvé dans le dépôt ou conséquence d'une convention ;
- `INCONNU` : décision ou donnée qui manque.

Corrige ou valide. Après ta validation, l'IA l'enregistre dans
`<racine du produit>/descriptions/project-brief.md`.

### 1.3 La carte des pages

L'IA propose la plus petite carte de pages qui livre le MVP : pour chaque page,
son objectif, ses utilisateurs, son action principale, sa priorité, et comment
on y entre. Elle vérifie aussi les cas transversaux : page introuvable, accès
interdit, session expirée, erreur, absence de données, chargement, mobile.
Valide la carte et l'ordre de construction ; elle est enregistrée dans
`descriptions/page-map.md`.

### 1.4 Le contrat de page, que tu valides

On construit **une page à la fois**. Pour la page en cours, l'IA décrit son
objectif, son contenu, ses états (chargement, succès, vide, erreurs, accès
interdit), ses actions et les contrats techniques dont elle dépend. Elle termine
par : « Valides-tu ce contrat de page avant son implémentation ? »

- Réponds clairement oui ou non. Une réponse ambiguë n'est pas une validation.
- Si le backend n'existe pas encore, l'IA te propose d'attendre le contrat, de
  définir un contrat à faire valider par l'équipe backend, ou d'utiliser un
  bouchon clairement isolé. C'est ta décision.
- Valider une page n'autorise pas les suivantes.

### 1.5 La génération

L'IA traduit le contrat validé en documents, puis lance les commandes du § 3 :
préparation de la racine, contrats backend, conception, coque de l'application,
lectures et actions, plan et composition de la page. Chaque commande montre
d'abord un plan (`--dry-run`), puis publie exactement ce plan.

### 1.6 L'interface de la page

L'atelier ne réalise plus l'interface d'une page : le bon de travail et la
grammaire fermée sont retirés
([ADR 0104](../adr/0104-retrait-de-la-grammaire-heritee.md), « Retrait de la
grammaire héritée »). Jusqu'à l'arrivée de l'interface libre et de ses
contrôles, la génération s'arrête au plan et à la composition de la page.

### 1.7 La vérification

Chaque publication est compilée, construite, lintée et testée par les outils du
produit. L'IA présente un bloc `PAGE TERMINÉE` et te demande : corriger, ajouter
un cas, valider et passer à la page suivante, ou arrêter.

### 1.8 Le déploiement

L'atelier ne déploie pas. La coque contient sa configuration de serveur (relais
nginx de même origine, politique de sécurité de contenu), mais les contrôles de
production ne sont pas encore qualifiés par l'atelier. Le déploiement se décide
et se fait depuis le dépôt du produit. Aucun agent ne déploie, ne publie ni
n'appelle un backend réel sans ton autorisation explicite.

**La session.** F5 garde l'utilisateur connecté ; fermer l'onglet l'efface du
navigateur, pas du serveur. Un onglet dupliqué (L1), rouvert (L2), ou l'appli
ouverte par un autre site dans cet onglet (L3, vu sous Chromium et WebKit) peut
revenir connecté jusqu'à l'expiration du jeton, vue au premier refus 401. Un
déploiement qui change la session déconnecte tout le monde
([ADR 0106](../adr/0106-session-gardee-dans-l-onglet.md)).

## 2. Le réflexe `--explain` (et `--help`)

Avant une première utilisation, ou après une évolution de l'atelier, demande à
la commande ce qu'elle fait :

```sh
bun run prepare:application-workspace --explain
bun run create-app --explain
bun run add-library --explain
```

La sortie JSON indique les fichiers que la commande possède, ses phases, ses
contrôles, ses fichiers temporaires et sa reprise (rubrique `transaction`). Elle
n'écrit rien et ne demande aucun autre argument : `--explain` s'utilise seul.

Les autres commandes de la chaîne n'ont pas `--explain`, mais affichent leur
mode d'emploi avec `--help` : `generate:list-query`, `generate:action-request`,
`compile:page-execution-plan`, `generate:page-composition`.
`compile:backend-contract` et `compile:application-design` n'ont ni l'un ni
l'autre : leurs options sont décrites ci-dessous.

Pour lire un échec : repère la dernière phase affichée, ne regarde que les
fichiers que la commande possède, puis suis sa rubrique `transaction`.

## 3. Les commandes, dans l'ordre

Toutes se lancent depuis l'atelier (`~/atelier-front`) et visent le produit par
`--target-root`, un chemin **absolu**, réel (sans lien symbolique), hors de
l'atelier. Les autres chemins sont relatifs à la racine du produit (par
convention sous `descriptions/`).

**Principe commun.** Chaque commande se lance deux fois :

1. avec `--dry-run` : elle affiche un plan en JSON, avec un champ `plan_id` (64
   caractères hexadécimaux), et n'écrit rien ;
2. après relecture, avec `--apply <plan_id>` (`--expect-plan <plan_id>` pour
   `create-app`, `rename-product-prefix` et `update-app`) : elle publie
   exactement ce plan, ou refuse si quelque chose a changé depuis.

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
  que par `rename-product-prefix` (§ 3.8).
- Le dossier parent de la racine doit exister. La racine ne doit être ni dans
  l'atelier, ni dans un dépôt Git. L'outil ne crée ni Git ni dépôt distant : le
  `git init` du produit se fait après.
- Le second appel doit afficher un JSON avec `"status": "prepared"`. Cela ne
  veut dire ni installé ni compilé.
- L'installation se fait ensuite dans la racine du produit, avant `create-app` :
  `bun install --frozen-lockfile --ignore-scripts`. `create-app` compile et
  teste avec les outils installés dans le produit.

### 3.2 Compiler le contrat backend : `compile:backend-contract`

Choisir exactement un adaptateur selon la source fournie :

```sh
bun run compile:backend-contract --target-root <racine absolue> --adapter structured --definition descriptions/<source>.json --out descriptions/<contrat>.json --dry-run
bun run compile:backend-contract --target-root <racine absolue> --adapter openapi --definition descriptions/<openapi>.json --out descriptions/<contrat>.json --dry-run
bun run compile:backend-contract --target-root <racine absolue> --adapter postman --definition descriptions/<collection>.json --out descriptions/<contrat-reference>.json --dry-run
```

Puis la même ligne avec `--apply <plan_id>` à la place de `--dry-run`. Elle doit
afficher `Publié : <sortie> (sha256 …)` (ou `Déjà publié : …` si rien n'a
changé).

Une collection Postman donne toujours un contrat `reference` : il inspire, il ne
pilote jamais une page. Les options avancées (`--adopt-reference`, l'adaptateur
`runtime-observation`) sont décrites dans le
[protocole extérieur](../etape-b/external-application-creation.md).

### 3.3 Compiler la conception : `compile:application-design`

```sh
bun run compile:application-design --target-root <racine absolue> --source descriptions/<conception-source>.json --out descriptions/<conception>.json --dry-run
bun run compile:application-design --target-root <racine absolue> --source descriptions/<conception-source>.json --out descriptions/<conception>.json --apply <plan_id>
```

La source peut être en JSON ou en YAML. Le second appel doit afficher
`Publiée : <sortie> (sha256 …)`. Une conception `approved` est refusée s'il
reste une inconnue, une page inaccessible, ou un champ ou endpoint absent du
contrat cible.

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

### 3.5 Ajouter une bibliothèque : `add-library`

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

### 3.6 Lectures et actions : `generate:list-query`, `generate:action-request`

```sh
bun run generate:list-query --target-root <racine absolue> --app <nom-app> --definition descriptions/<lecture>.json --dry-run
bun run generate:list-query --target-root <racine absolue> --app <nom-app> --definition descriptions/<lecture>.json --apply <plan_id>
bun run generate:action-request --target-root <racine absolue> --app <nom-app> --definition descriptions/<action>.json --dry-run
bun run generate:action-request --target-root <racine absolue> --app <nom-app> --definition descriptions/<action>.json --apply <plan_id>
```

Une lecture affiche des données ; une action envoie un formulaire ou déclenche
une opération. Ces deux commandes visent une application avec session, Angular
ou React. Le second appel doit afficher un JSON avec `"status": "published"` (ou
`"already-published"`).

Si une page utilise déjà cette lecture ou cette action, un avertissement
`⚠ Pages qui consomment …` nomme les commandes à relancer pour elle : suis-le.

### 3.7 Plan et composition d'une page : `compile:page-execution-plan`, `generate:page-composition`

```sh
bun run compile:page-execution-plan --target-root <racine absolue> --app <nom-app> --page <page_id> --dry-run
bun run compile:page-execution-plan --target-root <racine absolue> --app <nom-app> --page <page_id> --apply <plan_id>
bun run generate:page-composition --target-root <racine absolue> --app <nom-app> --page <page_id> --dry-run
bun run generate:page-composition --target-root <racine absolue> --app <nom-app> --page <page_id> --apply <plan_id>
```

Toujours dans cet ordre : le plan d'exécution, puis la composition. Une page
peut combiner plusieurs lectures et actions indépendantes ; un enchaînement
ordonné entre elles n'est pas pris en charge.

### 3.8 Renommer le préfixe : `rename-product-prefix`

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

### 3.9 Après un changement de source : `update-app`

```sh
bun run update-app --target-root <racine absolue> --dry-run
bun run update-app --target-root <racine absolue> --expect-plan <plan_id>
```

Tout le produit, sans `--app`. Le second appel donne `RAPPORT_INTERFACE: VERT`
ou `ROUGE <couche> <chemin>` : `interface`, l'IA corrige ses pages ; `coque` ou
`socle`, faute de l'atelier, à rapporter. Seuls `create-app` et `update-app`
rendent le client ([ADR 0107](../adr/0107-evolution-d-une-appli-sous-plan.md)).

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
| `PRODUCT_PREFIX_SEALED: change it with rename-product-prefix`                                                                                                                                                                                             | Le préfixe est scellé dans l'espace ; la commande ou la conception en déclare un autre                                      | Retirer l'autre préfixe ; pour le changer, passer par `rename-product-prefix` (§ 3.8)                                                  |
| `--to refused: …`, `rename without change` ou `reviewed rename plan is stale`                                                                                                                                                                             | Préfixe invalide, réservé ou inchangé ; ou le produit a changé depuis le `--dry-run`                                        | Corriger `--to` (règle de `--prefix`, § 3.1) ou refaire le `--dry-run`                                                                 |
| `interrupted prefix rename pending; …` ou `ambiguous interrupted prefix rename: …`                                                                                                                                                                        | Un renommage du préfixe a été interrompu                                                                                    | `recover:product-prefix` (§ 4)                                                                                                         |
| `APP_SOURCES_STALE <app> <genre> <chemin> ; lancer update-app --target-root <racine> --dry-run` (ou `SOURCES_A_LIER: …`)                                                                                                                                  | Une source liée a changé (contrat, conception) ; refuse aussi `create-app` d'une autre appli                                | `update-app` (§ 3.9), puis relancer la commande                                                                                        |
| `UPDATE_REQUIRES_WORKSPACE_CHANGE <fichier>`                                                                                                                                                                                                              | L'atelier a changé un fichier d'espace depuis la création du produit                                                        | Le produit ne suit pas ; voir [atelier.md](./atelier.md), § 4.7                                                                        |
| `UPDATE_GENERATOR_BROKEN <couche> <fichier> (app <app>)` ou `RAPPORT_INTERFACE: ROUGE coque …` (ou `socle`)                                                                                                                                               | Faute du générateur ; rien n'est adopté                                                                                     | Signaler à l'atelier, sans rien toucher                                                                                                |
| `interrupted application update pending; …` ou `ambiguous interrupted application update: …`                                                                                                                                                              | Une mise à jour a été interrompue                                                                                           | `recover:application-update` (§ 4)                                                                                                     |
| `PRODUCT_SHELL_NOT_REPRODUCIBLE: …` ou `PRODUCT_COMPOSITION_NOT_REPRODUCIBLE: …`                                                                                                                                                                          | La coque ou la composition vient d'une autre version du générateur                                                          | Régénérer le socle, ou republier la composition (§ 3.7)                                                                                |
| `PRODUCT_PREFIX_IN_PUBLICATION: …` ou `PRODUCT_PREFIX_REMAINS: …`                                                                                                                                                                                         | Une autre publication porte une forme du préfixe                                                                            | Republier ce fichier sans forme du préfixe                                                                                             |
| `dépôt entièrement propre requis`, `… piste verified compatible`, `… a changé depuis la qualification`                                                                                                                                                    | Préconditions d'`add-library`                                                                                               | Voir le dépannage de [atelier.md](./atelier.md), § 8                                                                                   |

## 6. Exemples

- Pour valider le glossaire, les traductions et le démarrage, voir le [guide des langues du produit](../etape-b/langues-du-produit.md).
- Un produit fictif complet côté documents (fiche de projet, source de
  conception, contrats backend de référence et cible) :
  [examples/application-conception-proof/](../../examples/application-conception-proof/).
- Un catalogue d'exemples de mise en page approuvés, qui guident la composition
  d'une interface sans valoir preuve ni autorité métier :
  [examples/presentation/](../../examples/presentation/README.md).

Voir la [décision sur la taille des contrats](../adr/0116-aucune-limite-de-taille.md).

## Protections en vigueur

Les réglages portent sur les ressources utilisées. Le nombre de champs, d’opérations, de modèles ou d’éléments d’une collection ne constitue pas un motif de refus à lui seul. Le lot 10 est intégré. Les contraintes métier déclarées dans le contrat restent applicables.

| Repère | Unité, valeur par défaut et réglage |
| --- | --- |
| G1 | 67108864 octets par entrée. Régler `--max-input-bytes` ou `ATELIER_MAX_INPUT_BYTES`. Le dépassement produit `INPUT_TOO_LARGE`. |
| G2 | 500 niveaux de profondeur. Régler `--max-input-depth`. Le dépassement produit `INPUT_TOO_DEEP`. |
| G3 | 500 pas de résolution par défaut, alignés sur `--max-input-depth`. Un cycle garde son diagnostic propre. |
| G4 | 0 alias YAML. Développer les références dans le document avant de le soumettre. |
| G5 | 67108864 octets de réponse effectivement lus, même sans longueur annoncée. Régler `responseBytesLimit` sur la fabrique de transport. Profondeur de réponse de 500 niveaux. |
| G6 | 2621440 unités UTF-16 pour la session sérialisée dans l’onglet. Une entrée trop grande est purgée avant décodage. La session active peut rester en mémoire seule. |
| G7 | Le lanceur borne une commande à 10 minutes par défaut et 15 minutes au maximum, avec 64 Mio de sortie. Sous Docker, il borne aussi les processus à 128 et l’espace temporaire à 128 Mio. |

Un jeton reste soumis aux règles de forme. La taille de la session sérialisée détermine si elle peut être conservée dans l’onglet. Une commande peut transmettre plus de 32 champs déclarés. Une clé étrangère est refusée.

Un motif de plus de 512 caractères est accepté si sa syntaxe est valide. Le temps de recherche peut rester excessif (ReDoS). Ni la longueur ni la validité syntaxique ne bornent ce temps. Examiner les motifs du contrat avant usage.

Les contrôles `Public contracts plan (angular-pwa)` et `Public contracts plan (react-spa)` comparent séparément les opérations de GitHub et Stripe à leur verrou. Une amélioration doit retirer les refus correspondants du verrou dans le même changement. Une opération qui devient impossible ne peut pas être compensée par le succès d’une autre.
## Retraits des seuils de quantité

Les identifiants ci-dessous permettent de retrouver les essais de frontière. Un contrat peut imposer ses propres contraintes métier.

| Repères | Ce qui est accepté | Ce qui reste vérifié |
| --- | --- | --- |
| T1, T12, T19 | Contrats, définitions et artefacts de page au-delà des anciennes tailles propres à chaque lecteur | Même budget d’entrée sur disque et en mémoire, empreinte et racine autorisée |
| T2 à T5 | Observations avec de nombreux jetons ou nœuds, tableaux et objets larges, chaînes longues | Octets, profondeur, forme et provenance des observations |
| T6, T18 | Sources nombreuses ou volumineuses à la lecture et à l’adoption | Intégrité de chaque source et budget de l’opération |
| T7, T8 | Modèles nombreux dans le contrat ou atteints par résolution | Références connues et détection des cycles |
| T9, T10 | Champs et énumérations de grande taille | Types, noms distincts et appartenance aux valeurs permises |
| T11, T13 | Échecs typés, présentations et opérations en nombre variable | Correspondance entre statut, corps et présentation |
| T14, T15 | Pages, routes, étapes et opérations protégées nombreuses | Transitions cohérentes et opérations déclarées dans le protocole de session |
| T16 | Sources du socle générées dont la provenance est vérifiée | La zone libre conserve un plafond de 800 lignes par fichier source, y compris après renommage |
| T17, T20 | Chemins, identifiants, noms de champ et pointeurs longs | Grammaire, unicité et absence de collision dans les chemins rendus |
| T21 | Commandes comportant de nombreux champs déclarés et des clés longues | Refus avant envoi des clés étrangères et des symboles |

## Diagnostic d’un refus

Pour un dépassement, comparer la mesure à la valeur annoncée et ajuster uniquement le réglage concerné. Refaire la prévisualisation avec le nouveau budget et publier avec le nouvel identifiant de plan. Pour une source modifiée, relire le contrat et republier la source correcte. Augmenter le budget ne répare ni une empreinte divergente ni une référence cyclique.

Pour OpenAPI, une paire composée d’un type et de `null` exprime la nullabilité. Une union de plusieurs types non nuls exige une capacité distincte. Le rapport sépare les refus du document brut, les retraits explicites de projection et les refus du client. Une variante enrichie mesure les seules opérations de cette variante.

Une page avec session en version 1.1.0 référence l’expérience et l’empreinte de sa configuration. Le lecteur vérifie aussi le chemin et l’empreinte de la conception avant de lier les effets. Il peut encore lire une page 1.0.0 avec session embarquée. Les deux représentations ensemble sont ambiguës. Après un changement de protocole, utiliser `update-app` pour régénérer les références liées. Une configuration devenue incompatible invalide la session conservée dans l’onglet et demande une reconnexion.

### Relever un budget et reprendre la publication

Si `INPUT_TOO_LARGE` indique 70 000 000 octets pour une source approuvée, une limite de 80 Mio laisse de la place pour la compilation. Contrôler aussi le poids du résultat canonique, qui peut être supérieur à celui de la source. Pour une prévisualisation ponctuelle, reprendre les arguments de la commande d’origine et y joindre `--max-input-bytes 83886080`. Relire le plan, puis conserver le même budget à la publication. Avec plusieurs commandes dans le même environnement, `ATELIER_MAX_INPUT_BYTES` permet de partager le réglage. Une option explicite prend le dessus.

La migration de l’espace d’un produit antérieur relève du lot 9. Faire relire le plan d’évolution de l’espace, de ses dépendances et de ses outils avant son application. Si cette migration manque dans la version installée, conserver l’espace existant. Ne pas réécrire le manifeste à la main. Une fois l’espace compatible, suivre la procédure `update-app` du § 3.9 pour rétablir les liens aux sources. Après une modification effective de la configuration, une seule reconnexion est attendue. Une reconnexion à chaque rechargement avec une configuration stable mérite un signalement.

### Relire le verrou de capacités

Pour chaque pile, rapprocher le nombre brut d’opérations, les retraits de projection nommés, puis les rendues et les refusées de chaque variante. Contrôler dans `tools/public-contracts/capacities.json` les identités retirées et les causes précises. Si un contrat épinglé change, relire aussi son origine, sa licence, son empreinte et ses transformations. Un arrêt du processus ou un dépassement du budget invalide la mesure. Ne pas ajouter cette panne aux refus admis.
