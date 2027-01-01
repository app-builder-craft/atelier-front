# Charte de l'atelier

> Point d'entrée obligatoire de toute personne ou de tout agent qui découvre le
> dépôt. Cette charte est la seule source de direction. Elle ne remplace pas la
> lecture du code, des contrats et des tests concernés par une tâche.

`AGENTS.md` est chargé automatiquement. Il impose la lecture de cette charte et
route vers un rôle borné décrit sous [`docs/agents/`](./docs/agents/README.md).

## 1. Ordre d'autorité

En cas de contradiction, appliquer cet ordre :

1. la demande explicite actuelle du propriétaire ;
2. les contrats, schémas et gardes exécutables présents sur la base Git de
   travail ;
3. cette charte ;
4. les guides sous `docs/` et les conventions sous `conventions/`.

Un statut GitHub, une PR ou un résultat CI est une donnée vivante : la vérifier.
Une note « fait localement » ne prouve ni un commit, ni une fusion, ni une CI
verte.

## 2. Un atelier générique

Ce dépôt est un **atelier générique**. Il sert à générer **plusieurs
applications différentes**. Il n'est lié à aucune application particulière.

- L'atelier ne contient aucune donnée d'application : ni contrat backend réel,
  ni règle métier, ni identifiant, ni domaine réel, ni capture d'un produit.
- Ses tests et ses preuves utilisent uniquement des fixtures fictives, déclarées
  comme telles.
- Les faits d'un produit réel (brief, contrats, conception, données) vivent dans
  le dépôt de ce produit, jamais dans l'atelier.

## 3. Étape B : des produits extérieurs

L'atelier génère des **produits extérieurs**. Chaque produit vit dans sa propre
racine physique, hors de l'atelier, avec ses propres outils installés. Pour
chaque application, le projet choisit **Angular** (`angular-pwa`) ou **React**
(`react-spa`). Une même racine peut accueillir des applications de piles
différentes. Les options disponibles dépendent du profil choisi.

Le projet doit fournir un **contrat serveur (OpenAPI ou équivalent)**. Il décrit
les opérations, les données et les réponses du serveur. La conception de
l'application précise comment les utiliser. Si le contrat est incomplet, faire
valider les éléments manquants avant de générer les fonctions concernées.

### De la conception à la page

1. `prepare:application-workspace` prépare la racine du produit.
2. `compile:backend-contract` compile le contrat serveur et
   `compile:application-design` compile la conception de l'application.
3. `create-app --target-root <racine>` crée la coque. Indiquer la conception
   (`--design`), l'expérience (`--experience`), l'application (`--app`) et le
   profil choisi (`--profile`). Demander le plan avec `--dry-run`. Après
   relecture, remplacer cette option par `--expect-plan <plan_id>` en conservant
   les autres arguments. La coque fournit le relais nginx et la politique de
   sécurité.
4. `generate:list-query` et `generate:action-request` génèrent les lectures et
   les actions prévues par les contrats.
5. `compile:page-execution-plan` établit le plan d'exécution de la page.
   `generate:page-composition` génère dans le socle la logique qui coordonne les
   lectures et les actions de ce plan et expose leur état à l'interface.

Les commandes doivent lire les entrées du produit et refuser toute sortie hors
de sa racine. Publier après relecture du plan. Pour la compilation des contrats
et la génération de la composition, remplacer `--dry-run` par
`--apply <plan_id>`. Le protocole détaillé est dans
[`docs/etape-b/external-application-creation.md`](./docs/etape-b/external-application-creation.md).
Le runbook des commandes est
[`docs/proprietaire/produit.md`](./docs/proprietaire/produit.md).

Le job CI requis **External application shells** exerce notamment la création
des coques Angular et React sur deux produits fictifs indépendants
(`observatory` et `equipment-hire`). Chaque preuve ne couvre que les capacités
exercées sur son profil.

## 4. Une interface libre, dans un cadre fourni

L'IA écrit l'interface de la page dans `libs/<app>-interface`. Elle choisit la
présentation et les interactions selon la conception validée. Elle utilise le
**cadre d'éléments fourni** par l'atelier :

- les lectures, actions et compositions générées dans le socle ;
- la session, les jetons de service et les erreurs fournis par la coque ;
- les primitives officielles de la pile choisie et les dépendances ajoutées au
  produit sous le contrôle de `verify`.

La composition ne définit pas la présentation de la page. Le bon de travail et
la grammaire fermée ont été retirés
([ADR 0104](./docs/adr/0104-retrait-de-la-grammaire-heritee.md)).

L'IA n'invente jamais une règle métier, une permission, un endpoint ou une
donnée. Une inconnue reste visible et bloque seulement ce qu'elle concerne.

## 5. Protections minimales

Toute contribution à l'atelier et tout produit généré passent les protections
ci-dessous. Vérifier séparément chaque pile concernée.

- **Angular** : compiler le socle et l'interface avec `ngc` et `strictTemplates`
  activé dans la configuration TypeScript.
- **React** : exécuter les cibles Nx `<app>-socle:typecheck` et
  `<app>-interface:typecheck` pour vérifier les types avec TypeScript.

Pour chaque application, vérifier le lint des trois projets, la construction de
la coque avec `<app>:build:production` et les tests des projets qui portent la
cible `test`. Le test React
[`react-socle-native.test.mjs`](./tools/generator-platform/react-socle-native.test.mjs)
exécute notamment `<app>-socle:test` pour une application avec session.

| Protection       | Preuve minimale                                          |
| ---------------- | -------------------------------------------------------- |
| build            | compilation et contrôles de types de la pile sans erreur |
| lint             | ESLint sans avertissement                                |
| tests            | tests unitaires et tests de l'étape B verts              |
| licences         | dépendances de production permissives (`check:licenses`) |
| smoke navigateur | coque servie et ouverte dans un vrai navigateur          |
| aucun secret     | `check:secrets` (gitleaks) vert ; aucun secret dans Git  |
| aucune donnée    | aucune donnée d'application dans l'atelier (§ 2)         |

Une gate, un hook ou une revue ne se contourne jamais (`--no-verify`, fusion
forcée, baisse silencieuse d'exigence). Un test vert ne prouve que ce qu'il
exerce.

## 6. Agents

Tout agent choisit un seul rôle parmi `steward`, `step-executor`,
`task-specialist` et `orchestrator`. Les permissions, gates et handoffs sont
définis dans
[`docs/agents/operating-model.md`](./docs/agents/operating-model.md) et bornés
par
[`conventions/agents/operating-model.json`](./conventions/agents/operating-model.json).
Le propriétaire dispose du
[guide simple d'orchestration](./docs/proprietaire/agents.md).

## 7. Git, revue et fusion

- branche dédiée et PR ciblée ;
- historique linéaire et `main` protégé ;
- approbation indépendante : le dernier pousseur n'approuve pas son propre
  changement ;
- aucune fusion tant qu'une gate est rouge ou en cours ;
- après fusion, vérifier le run de `main`.

Rapporter séparément : commit, push, revue, approbation, fusion et CI
post-fusion.
