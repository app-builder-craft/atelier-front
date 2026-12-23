# Generator Platform — moteur de l'étape B

Ce répertoire contient le moteur déterministe qui produit des **produits Angular
extérieurs**. Chaque commande lit les entrées d'un produit préparé hors de
l'atelier, calcule un plan relu (`--dry-run`), puis publie seulement ce plan
(`--apply <plan_id>`). Aucune commande n'écrit dans `apps/` ou `libs/` de
l'atelier pour un produit.

La chaîne est décrite pour les humains dans
[`docs/proprietaire/produit.md`](../../docs/proprietaire/produit.md) et en
détail dans
[`docs/etape-b/external-application-creation.md`](../../docs/etape-b/external-application-creation.md).

## Contrat backend canonique

`schemas/backend-contract.schema.json` définit le contrat fermé, indépendant de
la source, consommé par les conceptions et les pages. OpenAPI, Postman et les
déclarations structurées sont des entrées d'adaptateurs ; aucune n'obtient
d'échappatoire propre dans le modèle canonique. Chaque service, schéma de
sécurité, modèle, champ, paramètre, corps, réponse et opération porte une preuve
qui pointe vers un instantané immuable.

`core/backend-contract.mjs` ajoute les invariants que JSON Schema ne prouve pas
seul : identités uniques, références résolues, formes de types exactes,
cohérence accès/sécurité, au moins une réponse de succès, enveloppes fermées et
provenance SHA-256 exacte.

Le cycle de vie est monotone et fondé sur des preuves : un analogue reste
`reference` ; le contrat cible commence `planned`, devient `implemented`
seulement avec une preuve d'implémentation, et `verified-live` seulement avec la
preuve correspondante.

### Compiler un contrat ou une conception

```bash
bun run compile:backend-contract -- --target-root <racine> \
  --adapter structured --definition <source.json> --out <contrat.json> --dry-run
bun run compile:backend-contract -- --target-root <racine> \
  --adapter openapi --definition <openapi.yaml> --out <contrat.json> --dry-run
bun run compile:backend-contract -- --target-root <racine> \
  --adapter postman --definition <collection.json> --out <reference.json> --dry-run
bun run compile:application-design -- --target-root <racine> \
  --source <conception.yaml> --out <conception.json> --dry-run
```

Après revue, remplacer `--dry-run` par `--apply <plan_id>`. Une collection
Postman reste toujours une observation `reference`.

## Chaîne extérieure

| Étape             | Commande                                  | Module principal                         |
| ----------------- | ----------------------------------------- | ---------------------------------------- |
| Racine du produit | `prepare:application-workspace`           | `core/application-workspace.mjs`         |
| Coque             | `create-app --target-root`                | `core/application-shell-publication.mjs` |
| Lecture           | `generate:list-query --target-root`       | `core/external-list-query.mjs`           |
| Action            | `generate:action-request --target-root`   | `core/external-action-request.mjs`       |
| Plan de page      | `compile:page-execution-plan`             | `core/external-page-plan.mjs`            |
| Composition       | `generate:page-composition --target-root` | `core/external-page-composition.mjs`     |
| Reprise           | `recover:application-publication`         | `core/application-publication.mjs`       |

Les profils pris en charge pour la racine et la coque sont `angular-pwa` et
`react-spa`. Les lectures, actions et compositions de page sont Angular avec
session.

La coque Angular fournit la session, le relais nginx de même origine et la
politique de sécurité de contenu. Sept sources génériques de
`libs/core/src/lib/interceptors/` et `libs/shared/domain/src/lib/errors/` sont
recopiées octet pour octet dans chaque produit
(`renderers/angular-application-session-renderer.mjs`).

## Interface d'une page

L'atelier ne réalise plus l'interface d'une page : le bon de travail, la
grammaire fermée et les preuves de réalisation sont retirés
([ADR 0104](../../docs/adr/0104-retrait-de-la-grammaire-heritee.md), « Retrait
de la grammaire héritée »). Le corpus des refus de l'atelier 1 reste, comme
données (`test-support/page-probes*.mjs`,
`test-support/page-probe-classes.mjs`).

## Validation

```bash
bun run test:external-application-shells
bun run check:generator-platform
```

- `test:external-application-shells` exécute les tests de chemins, plans,
  propriété, reprise, lectures, actions et compositions de l'étape B.
- `check:generator-platform:core` exécute tous les tests `node:test` de ce
  répertoire.
- `check:generator-platform:core:shard-1`, `:shard-2` et `:shard-3` répartissent
  les mêmes fichiers avec `node --test --test-shard=k/3`. La première tranche
  tourne dans `Garde-fous socle`, les deux autres dans les jobs parallèles
  `Moteur de l'étape B (tranche 2/3)` et `Moteur de l'étape B (tranche 3/3)`.
  `check:ci-wiring` exige les trois appels.
- `check:generator-platform:angular` prépare les deux produits de session
  fictifs (`observatory`, `equipment-hire`), type-check leurs sources et leurs
  specs, puis lance le test natif Angular du produit `observatory`.

Le job CI requis **External application shells** ajoute la preuve native
complète : installation réelle des produits, outils confinés, puis navigateur
derrière le relais nginx. Le job parallèle, requis lui aussi, **External
application shells (paths, plans and relay config)** lance
`test:external-application-shells`, la forme de l'image nginx et le relais.
`check:ci-wiring` exige ces cinq appels, chacun une fois dans son job.

Le validateur JSON Schema (`validate-ir.mjs`) n'a pas de dépendance. Il
n'implémente que les mots-clés utilisés par ces contrats ; tout nouveau mot-clé
exige ses tests.
