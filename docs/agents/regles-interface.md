# Règles de l’interface

Avant de concevoir une page, choisissez la mission puis le profil du produit.
Depuis la racine de l’atelier, cette commande lit uniquement les fiches publiées
de la mission demandée et affiche les chemins des contrôles correspondants.

```sh
node tools/generator-platform/interface-docs.mjs vues angular-pwa
node tools/generator-platform/interface-docs.mjs services react-spa
```

Lisez le risque, comparez l’exemple à votre cas et choisissez une solution
conforme au contrat de l’application. Après la modification, vérifiez la page
et son voisin sain. Les solutions proposées laissent place à d’autres choix
conformes. Un lien de preuve indique le fichier à examiner. Seul le résultat
sur la version et la pile concernées peut attester une vérification.

## Choisir une mission

- [pages](#mission-pages) — Créer une page, choisir ses imports et vérifier ses types.
- [vues](#mission-vues) — Écrire des textes traduits et des contrôles accessibles.
- [services](#mission-services) — Lire des données ou lancer une commande du socle.
- [charte](#mission-charte) — Choisir les rôles de présentation et composer la mise en page.
- [fichiers](#mission-fichiers) — Ajouter une source ou préparer une mise à jour.
- [journal](#mission-journal) — Observer un événement en développement.
- [essais](#mission-essais) — Écrire un test unitaire ou un parcours.
- [conseils](#mission-conseils) — Examiner un avis dans le contexte de la page.

## Lire une fiche

- **E** désigne une obligation. Un écart peut être refusé par le contrôle
  d’arbre, le lint ou un autre contrôle indiqué par le mécanisme.
- **W** désigne un conseil. La cible séparée `lint-advice` conserve les
  occurrences. Le lint obligatoire garde ses propres exigences, y compris
  lorsqu’une règle d’un préréglage officiel émet un avertissement.
- **N** décrit une configuration à préserver. Son absence doit être examinée
  même si aucune ligne de la page ne produit de diagnostic.

Le profil détermine la portée. Dans les groupes de vue, Angular utilise
le gabarit HTML et React le TSX. Les groupes S, U et P concernent respectivement
les styles, les essais unitaires et les parcours. Les repères de décision et
les libellés sont repris du [catalogue](../../tools/generator-platform/core/interface-rules.mjs).
Les exemples montrent une forme à examiner, les solutions un cas de comparaison.

## Avant de conclure

Une page de lecture peut accepter un rechargement qui ferait perdre le brouillon
d’un formulaire. L’agent neutre examine les effets du conseil, regroupe seulement
les cas de même cause et de même comportement et recherche aussi les risques
sans avertissement. Il demande au constructeur de corriger un défaut démontré,
puis vérifie la nouvelle version avant sa synthèse à Soumaila. Les décisions
d’usage, de coût ou de périmètre reviennent au propriétaire.

Conservez la décision, sa raison, son périmètre, la version et la preuve.
Réutilisez un avis seulement si le besoin, le chemin, la règle et les dépendances
pertinentes restent identiques. En cas de doute, réexaminez le cas. Chaque
contrôle obligatoire reste dû. Le nombre de conseils ne mesure pas la qualité.
Documentez les défauts récurrents et leurs contre-exemples avant de proposer
une évolution du catalogue à la revue.

## Portée et limites des contrôles

Pour les applications extérieures, le socle gère la session et l’interface
n’écrit rien dans le stockage du navigateur (Q4). React emploie
`eslint-plugin-jsx-a11y-x` 0.2.1 (Q5). Les styles libres sont en CSS seul
sur les deux piles (Q6). Vérifiez les versions réellement installées, les
contrôles résolus et le rapport du parcours sur le produit concerné.

Les valeurs calculées et les alias, l’étalement JSX, les définitions Ivy
écrites à la main et certains filtres CSS ou SVG peuvent échapper à l’analyse.
Examinez aussi le constructeur `Function` atteint par une chaîne de propriétés
et une clé `http-equiv` calculée. En TypeScript, `event.view` et
`event.source` restent lisibles, car ces noms servent aussi aux données. Le
contrôle juge alors l’usage de la fenêtre obtenue, par exemple son stockage.

Dans un gabarit Angular, `$event.location` et `$event.parent` sont refusés même
si l’événement porte une donnée métier. Transmettez `$event` au composant, qui lit
le champ.

Dans le corpus historique, 17 sondes ne rencontraient que
`@typescript-eslint/no-explicit-any`. Ce diagnostic porte sur la forme
explicite de `any`. Il ne prouve rien sur l’accès indirect une fois le type
retiré. Le refus d’un sous-chemin non exporté de `rxjs/dist/esm/` dépend
du respect des exports par le paquetage et reste à vérifier.

La politique de sécurité du contenu (CSP) intervient à l’exécution. Une
directive `style-src 'unsafe-inline'` ne garantit pas le refus des styles
en ligne. Vérifiez séparément le comportement, le rendu et l’usage au clavier.

Pour un format absent, décrivez le besoin, les solutions admises envisagées,
les contraintes et les vérifications de mise à jour. Soumettez la proposition
à une revue indépendante. Le refus reste applicable dans l’intervalle.
Pour une application existante, examinez le plan de mise à jour du lot 9
avant de modifier l’espace. Comparez ensemble `package.json`, `bun.lock`,
les scripts de support `check-interface-styles.mjs` et `check-workspace.mjs`,
les fichiers scellés de l’interface et leurs empreintes. Le guide ne réalise
aucune migration.

## Entretenir le guide

Après une modification du catalogue, générez le document depuis la racine
de l’atelier et examinez le diff. La seconde commande compare le document
publié au rendu complet.

```sh
node tools/generator-platform/interface-docs.mjs --print > docs/agents/regles-interface.md
node tools/generator-platform/interface-docs.mjs --check
```

## Mission pages

### angular-inline-template

- Mission `pages`
- Groupe `A ts`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:85-89`
- Mécanisme `angularInterface[2]`
- Risque `le contrôle HTML ne visite pas la vue`
- Message `Utiliser un fichier HTML voisin pour le gabarit Angular.`
- Exemple `template: ''`
- Solution `templateUrl: './vue.html'`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### angular-template-url

- Mission `pages`
- Groupe `A ts`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:89-93`
- Mécanisme `angularInterface[3]`
- Risque `un sous-arbre ignoré masque la vue`
- Message `Indiquer un chemin HTML littéral à la racine du composant.`
- Exemple `templateUrl: './dist/vue.html'`
- Solution `templateUrl: './vue.html'`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### compilateur-dynamique

- Mission `pages`
- Groupe `A ts`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:78-85`
- Mécanisme `angularInterface[0,1] via no-restricted-syntax`
- Risque `un gabarit est compilé à l’exécution`
- Message `Retirer le chargement dynamique du compilateur Angular.`
- Exemple `import('@angular/platform-browser-dynamic')`
- Solution `charger le composant précompilé`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### compilateur-statique

- Mission `pages`
- Groupe `A ts`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:29-35`
- Mécanisme `angularCompilerImports[*] via no-restricted-imports`
- Risque `compilation hors du parcours de vérification`
- Message `Retirer l’import statique du compilateur Angular.`
- Exemple `import '@angular/compiler'`
- Solution `composant précompilé avec fichier HTML`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### référence

- Mission `pages`
- Groupe `AR TS`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 renderers/external-product-layout.mjs:348-350`
- Mécanisme `@typescript-eslint/triple-slash-reference`
- Risque `le programme inclut un fichier non importé`
- Message `Déclarer les types par les imports autorisés.`
- Exemple `/// <reference path="./x.ts" />`
- Solution `import type {X} from './x'`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### frontière

- Mission `pages`
- Groupe `AR code`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 core/socle-names.mjs:102-125`
- Mécanisme `LAYER_CONSTRAINTS + appConstraint et @nx/enforce-module-boundaries`
- Risque `une page dépend du contexte d’une autre application`
- Message `Respecter la couche et le périmètre de cette application.`
- Exemple `import depuis une autre interface`
- Solution `import local de composant`
- Preuves [external-library-boundaries.test.mjs](../../tools/generator-platform/external-library-boundaries.test.mjs), [interface-imports.test.mjs](../../tools/generator-platform/interface-imports.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### vite-glob

- Mission `pages`
- Groupe `AR code`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 renderers/application-workspace-renderer.mjs:47-66`
- Mécanisme `INTERFACE_RESTRICTED_SYNTAX[0]`
- Risque `des fichiers hors interface entrent dans le paquet`
- Message `Remplacer la collecte Vite par une API publique.`
- Exemple `import.meta.glob('./*.ts')`
- Solution `import local nommé`
- Preuves [session-source-boundary.test.mjs](../../tools/generator-platform/session-source-boundary.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### vite-worker

- Mission `pages`
- Groupe `AR code`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 renderers/application-workspace-renderer.mjs:47-66`
- Mécanisme `INTERFACE_RESTRICTED_SYNTAX[1]`
- Risque `un script échappe aux frontières du graphe`
- Message `Utiliser une capacité publiée pour le travail déporté.`
- Exemple `new Worker(new URL('./w.ts',import.meta.url))`
- Solution `traitement local autorisé ou §34`
- Preuves [external-library-boundaries.test.mjs](../../tools/generator-platform/external-library-boundaries.test.mjs), [interface-imports.test.mjs](../../tools/generator-platform/interface-imports.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### privée

- Mission `pages`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `V533 L10-7`
- Mécanisme `imports ɵ ou _ et namespace Angular, accès ɵ`
- Risque `une mise à jour casse un appel interne`
- Message `Importer une API publique Angular.`
- Exemple `import * as ng from '@angular/core'`
- Solution `import {Component} from '@angular/core'`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### sélecteur-angular

- Mission `pages`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L2 external-product-layout:368-380`
- Mécanisme `component-selector et directive-selector`
- Risque `un élément est mal identifié à l’intégration`
- Message `Respecter la convention du sélecteur Angular.`
- Exemple `composant nommé mauvaisNom`
- Solution `app-ma-page et directive appOuverture`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### hooks

- Mission `pages`
- Groupe `RT`
- Profils `react-spa`
- Niveau `N`
- Effet `configuration`
- Décision `L2 external-product-layout:405-410`
- Mécanisme `reactHooks.configs.flat.recommended`
- Risque `l’ordre des hooks change entre deux états`
- Message `Préserver l’ordre des appels React.`
- Exemple `useState dans une branche`
- Solution `appel au sommet du composant`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs)

<!-- fin-fiche -->

### any

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `U305 D12`
- Mécanisme `no-explicit-any et no-unsafe-*`
- Risque `un défaut de type disparaît`
- Message `Réduire le type avant lecture.`
- Exemple `valeur: any`
- Solution `unknown avec garde`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### évaluation

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.A U245 U246 U247`
- Mécanisme `no-eval, no-new-func, no-implied-eval et import data: ou blob:`
- Risque `une donnée reçue devient du code exécuté`
- Message `Écrire le code dans un module du projet.`
- Exemple `eval(expression)`
- Solution `fonction nommée, choisie dans une table écrite`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### deprecated

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `P282`
- Mécanisme `@typescript-eslint/no-deprecated`
- Risque `une mise à jour retire une API utilisée`
- Message `Migrer vers le substitut publié.`
- Exemple `appel d’une fonction déclarée @deprecated`
- Solution `appel de son remplacement`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### destructuration

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `P282`
- Mécanisme `@typescript-eslint/no-unused-destructure-type-properties`
- Risque `une annotation locale fait croire qu’une propriété est nécessaire`
- Message `Retirer du type local les membres que la destructuration ne lit pas.`
- Exemple `{ titre }: { titre: string; texte?: string }`
- Solution `{ titre }: { titre: string }`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### directives

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `P282`
- Mécanisme `ban-ts-comment complet`
- Risque `le compilateur ignore une faute`
- Message `Corriger la signature au lieu de masquer le diagnostic.`
- Exemple `// @ts-nocheck`
- Solution `signature conforme sans directive`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### dynamic-import-computed

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 product-import-policy:14-25 P283`
- Mécanisme `importRestrictions dynamic`
- Risque `la destination échappe au graphe`
- Message `Nommer le module à charger.`
- Exemple `import(nom)`
- Solution `import('./detail')`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### meta

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 product-import-policy:3-13`
- Mécanisme `importRestrictions interface meta`
- Risque `un module découvre des chemins privés`
- Message `Retirer import.meta de la page.`
- Exemple `import.meta.url`
- Solution `import local autorisé`
- Preuves [session-source-boundary.test.mjs](../../tools/generator-platform/session-source-boundary.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### silence

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `N`
- Effet `configuration`
- Décision `P282`
- Mécanisme `noInlineConfig et aucun avertissement`
- Risque `le même fichier tente de supprimer le contrôle`
- Message `Retirer la désactivation locale.`
- Exemple `/* eslint-disable */`
- Solution `aucune désactivation`
- Preuves [external-library-frontiers.test.mjs](../../tools/generator-platform/external-library-frontiers.test.mjs)

<!-- fin-fiche -->

### strict

- Mission `pages`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `N`
- Effet `configuration`
- Décision `D12 P282`
- Mécanisme `recommended-type-checked, projectService, options strictes de coque`
- Risque `une valeur absente provoque une erreur tardive`
- Message `Conserver les types du projet et réduire les types inconnus.`
- Exemple `const n: number = null`
- Solution `const n: number = 1`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-rules.test.mjs](../../tools/generator-platform/interface-rules.test.mjs)

<!-- fin-fiche -->

## Mission vues

### attribut

- Mission `vues`
- Groupe `A html`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:63-66`
- Mécanisme `angularHtml[4,5], valeur liée, libellé d’un bouton input, entrée d’un composant`
- Risque `le titre lié ne suit pas la langue`
- Message `Traduire le libellé littéral lié.`
- Exemple `[title]="'Bonjour'"`
- Solution `[title]="titre"`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### bloc

- Mission `vues`
- Groupe `A html`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:46-50`
- Mécanisme `angularHtml[0]`
- Risque `une branche affiche une valeur non traduite`
- Message `Traduire le texte littéral du bloc.`
- Exemple `@if (nom ?? 'Ami'; as x) {}`
- Solution `valeur de repli traduite`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### déclaration

- Mission `vues`
- Groupe `A html`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:51-54`
- Mécanisme `angularHtml[1]`
- Risque `un libellé local échappe au catalogue`
- Message `Traduire le texte littéral déclaré.`
- Exemple `@let x = 'Bonjour';`
- Solution `@let x = titre;`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### gabarit

- Mission `vues`
- Groupe `A html`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:55-58`
- Mécanisme `angularHtml[2]`
- Risque `une interpolation ne traduit que sa partie variable`
- Message `Traduire le texte du littéral de gabarit.`
- Exemple `` {{ `Bonjour ${nom}` }} ``
- Solution `{{ accueilTraduit }}`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### interpolation

- Mission `vues`
- Groupe `A html`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:59-62`
- Mécanisme `angularHtml[3]`
- Risque `une branche de texte reste fixe`
- Message `Traduire le texte littéral interpolé.`
- Exemple `{{ ok ? 'Oui' : nom }}`
- Solution `{{ ok ? ouiTraduit : nom }}`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### traduction

- Mission `vues`
- Groupe `A html`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:36-45`
- Mécanisme `angularTemplate via @angular-eslint/template/i18n`
- Risque `un titre reste dans la langue initiale`
- Message `Identifier et décrire le message.`
- Exemple `<p>Bonjour</p>`
- Solution `<p i18n="Accueil@@hello">Bonjour</p>`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### icu

- Mission `vues`
- Groupe `A ts`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/text-lint-rules.mjs:68-73`
- Mécanisme `angularCode[0]`
- Risque `les formes plurielles sont mal extraites`
- Message `Écrire les ICU dans le gabarit Angular.`
- Exemple `` $localize`{n, plural, other {objets}}` ``
- Solution `ICU dans un bloc HTML traduit`
- Preuves [text-lint-rules.test.mjs](../../tools/generator-platform/text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### any-html

- Mission `vues`
- Groupe `AH`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `U304`
- Mécanisme `template/no-any`
- Risque `un accès invalide est accepté`
- Message `Typer le modèle du gabarit.`
- Exemple `$any(item).nom`
- Solution `item.nom typé`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### html-extérieur

- Mission `vues`
- Groupe `AH`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.8.A U251`
- Mécanisme `@angular-eslint/template/no-outerhtml`
- Risque `le conteneur est remplacé`
- Message `Composer les éléments dans le gabarit.`
- Exemple `[outerHTML]="valeur"`
- Solution `élément avec texte lié`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### html-vue

- Mission `vues`
- Groupe `AH`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.8.A U250 V534`
- Mécanisme `BoundAttribute et lectures de propriété ou clé`
- Risque `le gabarit injecte une structure imprévue`
- Message `Utiliser une interpolation Angular.`
- Exemple `[innerHTML]="valeur"`
- Solution `{{ valeur }}`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### événement

- Mission `vues`
- Groupe `AH`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.8.E V528`
- Mécanisme `noms propres au DOM partout, noms ordinaires et accès par clé sur $event seulement`
- Risque `le clic donne accès à la fenêtre`
- Message `Transmettre la donnée du clic.`
- Exemple `(click)="agir($event.view)"`
- Solution `(click)="agir($event.type)", $event transmis entier ou donnée nommée view`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### confiance

- Mission `vues`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.8.A U252`
- Mécanisme `bypassSecurityTrust*`
- Risque `le nettoyage est court-circuité`
- Message `Employer la liaison sûre du framework.`
- Exemple `sanitizer.bypassSecurityTrustHtml(valeur)`
- Solution `texte interpolé`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### hôte

- Mission `vues`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.8.E V529`
- Mécanisme `host H1 à H7, propriétés calculées, propagation, accès à la fenêtre depuis $event, argument calculé de HostBinding`
- Risque `une liaison cachée contourne la restriction`
- Message `Écrire les liaisons vérifiables explicitement.`
- Exemple `host: {...liaisons}`
- Solution `'(keydown)': 'agir($event)', liaison explicite du gabarit`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### écouteur

- Mission `vues`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.8.E V530`
- Mécanisme `HostListener arguments calculés ou accès à la fenêtre depuis $event`
- Risque `la chaîne demande une vue interdite`
- Message `Limiter les arguments à des données locales.`
- Exemple `@HostListener('click',['$event.view'])`
- Solution `@HostListener('click',['$event']), gestionnaire du bouton dans le HTML`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### alternative

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.5.A U364`
- Mécanisme `template/alt-text et jsx-a11y-x/alt-text`
- Risque `l’image informative perd son sens`
- Message `Fournir une alternative traduite.`
- Exemple `image sans alt`
- Solution `A [alt]="titre", R alt={titre}, alt vide seulement si décorative`
- Preuves [interface-c6-accessibility.test.mjs](../../tools/generator-platform/interface-c6-accessibility.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### base

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `U256 L2`
- Mécanisme `élément base`
- Risque `les liens relatifs changent de destination`
- Message `Conserver la base définie par la coque.`
- Exemple `<base href="/ailleurs/">`
- Solution `route interne`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### cadre

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.B V537 P283`
- Mécanisme `srcdoc lié, littéral ou écrit par code, srcDoc JSX`
- Risque `un document intégré ne passe pas par une URL`
- Message `Composer le contenu dans la vue.`
- Exemple `iframe srcdoc ou srcDoc`
- Solution `section locale, besoin de cadre §34`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### focus-zone

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `WCAG2.1.1`
- Mécanisme `jsx-a11y-x/no-noninteractive-tabindex, et la même règle en Angular`
- Risque `le clavier s’arrête sur un élément sans rôle ni nom`
- Message `Donner un rôle de zone et un nom à l’arrêt de tabulation.`
- Exemple `A div tabindex="0", R div tabIndex={0} seuls`
- Solution `A tabindex="0" role="region" aria-labelledby="titre", R tabIndex={0} avec le même rôle`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### clavier

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.5.A U364`
- Mécanisme `click-events-have-key-events dans chaque pile`
- Risque `la souris est indispensable`
- Message `Préférer un bouton nommé.`
- Exemple `A div (click), R div onClick seuls`
- Solution `bouton natif avec nom traduit`
- Preuves [interface-c6-accessibility.test.mjs](../../tools/generator-platform/interface-c6-accessibility.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### opener

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 U255`
- Mécanisme `a area form rel contient le mot opener`
- Risque `un onglet agit sur la page d’origine`
- Message `Isoler l’onglet ouvert.`
- Exemple `rel="opener"`
- Solution `rel="noopener"`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### redirection

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.E V192-198`
- Mécanisme `meta http-equiv, httpEquiv JSX`
- Risque `le navigateur redirige sans l’action prévue`
- Message `Décrire la transition au routeur.`
- Exemple `A meta http-equiv="refresh", R meta httpEquiv="refresh"`
- Solution `lien de route avec libellé traduit`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### script-url

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.A U254`
- Mécanisme `no-script-url et attributs HTML porteurs`
- Risque `le lien exécute du code`
- Message `Associer l’action à un bouton.`
- Exemple `href="javascript:void(0)"`
- Solution `A (click), R onClick sur bouton nommé`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### fragment-seul

- Mission `vues`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `ADR-0118`
- Mécanisme `a et area href commençant par #, statique, lié ou gabarit`
- Risque `le document porte une base : le lien recharge l’application, mène à l’accueil et perd la saisie`
- Message `Écrire l’adresse avec anchor('section') du cadre.`
- Exemple `<a href="#section">`
- Solution `A [href]="frame.anchor('section')", R href={frame.anchor('section')}`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### texte-jsx

- Mission `vues`
- Groupe `R tsx`
- Profils `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L4 D4 renderers/react-text-lint-rules.mjs:15-85`
- Mécanisme `reactTextRules() → TEXT_RULES.react[*], texte, expression, attribut, propagation, slots, chemins et jetons du routeur`
- Risque `le nom accessible ou affiché ne suit pas la langue`
- Message `Utiliser un message du catalogue pour le texte visible.`
- Exemple `<button title="Fermer">Fermer</button>`
- Solution `<button title={titre}>{titre}</button>`
- Preuves [react-text-lint-rules.test.mjs](../../tools/generator-platform/react-text-lint-rules.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### html-jsx

- Mission `vues`
- Groupe `RH`
- Profils `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.A U253`
- Mécanisme `dangerouslySetInnerHTML attribut ou propriété`
- Risque `un contenu remplace le sous-arbre React`
- Message `Rendre un enfant JSX.`
- Exemple `dangerouslySetInnerHTML={bloc}`
- Solution `<p>{valeur}</p>`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### clé-meta

- Mission `vues`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.E V532`
- Mécanisme `Property httpEquiv ou http-equiv`
- Risque `une redirection est ajoutée par code`
- Message `Laisser les métadonnées de navigation à la coque.`
- Exemple `{httpEquiv: mode}`
- Solution `titre traduit via la capacité publiée`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### html-code

- Mission `vues`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.A U249 V204 V535`
- Mécanisme `innerHTML outerHTML insertAdjacentHTML setHTMLUnsafe parseHTMLUnsafe createContextualFragment, propriétés, clés et chaînes`
- Risque `du contenu est interprété comme balisage`
- Message `Rendre le contenu comme texte.`
- Exemple `Object.assign(el,{innerHTML})`
- Solution `liaison de texte`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### navigation

- Mission `vues`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.E U258 V192-198`
- Mécanisme `history navigation open, affectation et appels de navigation location, y compris par le document injecté`
- Risque `la sortie perd l’état de la page`
- Message `Naviguer avec le routeur de la pile.`
- Exemple `history.back()`
- Solution `A Router, R navigation du routeur, lecture location seule à distinguer`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

## Mission services

### client

- Mission `services`
- Groupe `AR code`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2+D3 renderers/client-bundle-config.mjs:61-91`
- Mécanisme `importSyntax(interface,appName) et importRestrictions, variantes statiques, dynamiques et types`
- Risque `un changement de contrat tiers casse la page`
- Message `Importer le module public autorisé pour ce projet.`
- Exemple `import '@socle-client/autre/a'`
- Solution `module publié @socle-client/demo/a si présent`
- Preuves [interface-m7-client.test.mjs](../../tools/generator-platform/interface-m7-client.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### coque

- Mission `services`
- Groupe `AR code`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 renderers/external-product-layout.mjs:343-350`
- Mécanisme `SOCLE_COQUE_RESTRICTION via no-restricted-imports`
- Risque `la page pilote une initialisation réservée`
- Message `Réserver cet alias à la coque.`
- Exemple `import '@socle-coque/demo'`
- Solution `API publique @socle/demo`
- Preuves [client-import-boundary.test.mjs](../../tools/generator-platform/client-import-boundary.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### http-angular

- Mission `services`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U184 V531`
- Mécanisme `no-restricted-imports @angular/common/http et XhrFactory, import() compris`
- Risque `un transport parallèle ignore le client prévu`
- Message `Passer par la commande du socle.`
- Exemple `import {XhrFactory} from '@angular/common'`
- Solution `import public de lecture`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### adresse-vue

- Mission `services`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A V538`
- Mécanisme `src srcset action formaction poster data ping background ngSrc ngSrcset et SVG use image feImage href xlink:href`
- Risque `un rendu déclenche une requête externe`
- Message `Utiliser une ressource admise de l’application.`
- Exemple `A ngSrc="//example.test/x", R poster="//example.test/x"`
- Solution `ressource locale autorisée, distinguer lien de navigation externe`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### relais-lien

- Mission `services`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U187 D11`
- Mécanisme `href et attributs de requête avec préfixe`
- Risque `un lien envoie directement au relais`
- Message `Distinguer navigation et accès aux données.`
- Exemple `href="/api"`
- Solution `lien de navigation externe autorisé par le projet`
- Preuves [interface-relay.test.mjs](../../tools/generator-platform/interface-relay.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### adresse

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U187`
- Mécanisme `no-restricted-syntax littéraux et gabarits réseau`
- Risque `la page fige le serveur d’un environnement`
- Message `Décrire le service dans le contrat.`
- Exemple `const url = 'https://example.test/x'`
- Solution `identifiant de service via le socle`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### agent

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U183`
- Mécanisme `Worker SharedWorker`
- Risque `un processus parallèle contacte un serveur`
- Message `Déléguer la communication au socle.`
- Exemple `new Worker(url)`
- Solution `traitement en mémoire ou §34`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### ambiante

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `27.Q4 V536`
- Mécanisme `VariableDeclaration declare des noms interdits`
- Risque `une déclaration ambiante masque une primitive`
- Message `Retirer la redéclaration du global.`
- Exemple `declare const window: Window`
- Solution `paramètre local typé`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### beacon

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U182`
- Mécanisme `no-restricted-properties sendBeacon serviceWorker`
- Risque `une émission continue hors du parcours`
- Message `Laisser les tâches réseau et le worker à la coque.`
- Exemple `navigator.sendBeacon(url)`
- Solution `commande déclarée ou §34`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### cookie

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `27.Q4=A U186`
- Mécanisme `no-restricted-properties cookie`
- Risque `la page lit ou modifie des données de session`
- Message `Passer par la session publique.`
- Exemple `document.cookie`
- Solution `état public de session si disponible, sinon §34`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### fenêtre

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A+15.8.E V419-428 P1317`
- Mécanisme `no-restricted-globals globals.browser checkGlobalObject window self globalThis Window top parent frames opener frameElement`
- Risque `la page atteint un autre contexte`
- Message `Limiter la lecture au contexte local.`
- Exemple `return parent`
- Solution `paramètre local parent au même endroit`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### relais

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U187 D11`
- Mécanisme `littéraux et gabarits, chemin exact ou descendant`
- Risque `la page contourne le client contractuel`
- Message `Passer par le service publié.`
- Exemple `const chemin = '/api/objets'`
- Solution `chemin local /apiary hors préfixe`
- Preuves [interface-relay.test.mjs](../../tools/generator-platform/interface-relay.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### requête

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U181 P283`
- Mécanisme `no-restricted-globals fetch XMLHttpRequest WebSocket EventSource WebTransport RTCPeerConnection`
- Risque `un appel contourne le contrat`
- Message `Utiliser une lecture ou commande publiée.`
- Exemple `fetch(chemin)`
- Solution `lecture du socle pour cette page ou §34`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### stockage

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `27.Q4=A U186`
- Mécanisme `localStorage sessionStorage indexedDB caches cookieStore, globaux et propriétés de toute fenêtre`
- Risque `un brouillon privé persiste après déconnexion`
- Message `Garder la saisie en mémoire ou demander une capacité.`
- Exemple `localStorage.getItem(cle)`
- Solution `état local éphémère, reprise hors connexion §34`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### transport

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A P283 V527`
- Mécanisme `imports statiques et dynamiques axios et rxjs ajax fetch webSocket internal`
- Risque `un second client contourne le relais`
- Message `Retirer le transport de la page.`
- Exemple `import('rxjs/ajax')`
- Solution `opérateur local RxJS si admis ou API du socle`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### vue

- Mission `services`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A V169 V429-434 U182`
- Mécanisme `no-restricted-properties defaultView contentWindow contentDocument, destructuration comprise`
- Risque `la fenêtre est retrouvée par le document`
- Message `Lire uniquement la donnée utile de l’événement.`
- Exemple `document.defaultView`
- Solution `event.type`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

## Mission charte

### template-style-text

- Mission `charte`
- Groupe `AH`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1 V127-130 V445`
- Mécanisme `Program[value] avant disparition du nœud`
- Risque `une feuille incorporée échappe au parseur`
- Message `Retirer les balises style et link du fichier HTML.`
- Exemple `<style></style>`
- Solution `styleUrl voisin`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### angular-inline-styles

- Mission `charte`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1 V69-112`
- Mécanisme `propriété styles du décorateur, chaîne ou raccourci`
- Risque `le CSS échappe au contrôle source`
- Message `Placer le CSS dans un fichier voisin.`
- Exemple `styles: [css]`
- Solution `styleUrl: './vue.css'`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### angular-style-url

- Mission `charte`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1 V449-454`
- Mécanisme `styleUrl et styleUrls littéraux voisins`
- Risque `une feuille ignorée devient active`
- Message `Nommer chaque feuille CSS du dossier.`
- Exemple `styleUrls: [...liste]`
- Solution `styleUrls: ['./vue.css']`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### style-hôte

- Mission `charte`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1 U223`
- Mécanisme `host style et HostBinding de style`
- Risque `le composant réécrit sa charte`
- Message `Basculer une classe autorisée.`
- Exemple `@HostBinding('style.color')`
- Solution `liaison de classe`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### héritage-html

- Mission `charte`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `V464`
- Mécanisme `couples HTML Rendering et élément font`
- Risque `une ancienne couleur contourne le thème`
- Message `Remplacer la présentation historique par une classe.`
- Exemple `<td bgcolor="red">`
- Solution `text sur un composant maison hors paire, respecter L4`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### ombre-svg

- Mission `charte`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `V462-463`
- Mécanisme `feDropShadow et fonction drop-shadow`
- Risque `une ombre non définie masque les détails`
- Message `Choisir une élévation publiée.`
- Exemple `<feDropShadow dx="1" dy="1"/>`
- Solution `géométrie sans ombre`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### police-présentation

- Mission `charte`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `V139-153`
- Mécanisme `FONT_PROPERTIES et noms JSX`
- Risque `un libellé SVG échappe à l’échelle du texte`
- Message `Définir la police via la charte.`
- Exemple `A font-family="Arial", R fontFamily="Arial"`
- Solution `texte avec classe typographique`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### presentation-css-value

- Mission `charte`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `V460-469`
- Mécanisme `COLOR_PROPERTIES via types et propriétés, fonctions interdites`
- Risque `la carte reste illisible en sombre`
- Message `Relier le dessin au rôle de données approuvé.`
- Exemple `<rect fill="#c00"/>`
- Solution `<rect fill="currentColor"/> si couleur héritée conforme`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### style-ligne

- Mission `charte`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1.C U221`
- Mécanisme `A template/no-inline-styles, R JSXAttribute style`
- Risque `une couleur locale ignore le mode`
- Message `Appliquer une classe contrôlée.`
- Exemple `A [ngStyle]="s", R style={s}`
- Solution `A class, R className`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### template-style-element

- Mission `charte`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1 V128 P284`
- Mécanisme `Element dont SVG et JSXOpeningElement style ou link`
- Risque `du CSS indirect modifie la page`
- Message `Retirer la feuille du sous-arbre rendu.`
- Exemple `<svg><style/></svg>`
- Solution `classe sur svg`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### adresse-css

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.2.A U209 D11`
- Mécanisme `function-url-scheme-allowed-list, chaînes de image-set, échappement et préfixe relais dérivé`
- Risque `une feuille appelle un service`
- Message `Référencer un visuel local admis.`
- Exemple `background:url(/api/v1)`
- Solution `ressource locale autorisée hors relais`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### arrondi

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U205`
- Mécanisme `radius`
- Risque `des composants semblables divergent visuellement`
- Message `Choisir un angle du thème.`
- Exemple `border-radius:3px`
- Solution `border-radius:var(--socle-shape-corner-medium)`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### directives-css

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1.B U208 V539`
- Mécanisme `at-rule-disallowed-list theme custom-variant variant utility plugin config source apply reference import`
- Risque `une feuille charge un traitement non prévu`
- Message `Conserver les directives de construction dans le support scellé.`
- Exemple `@import "./suite.css"`
- Solution `classe CSS locale`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### famille

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U203`
- Mécanisme `font-family jetons de famille`
- Risque `une police change les retours à la ligne`
- Message `Choisir une famille publiée.`
- Exemple `font-family:Arial`
- Solution `font-family:var(--socle-font-family-plain)`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### focus-reserved

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `charte:A-2026-12-07 D1`
- Mécanisme `declaration-property-value-disallowed-list /^outline/i et property-no-unknown`
- Risque `la position du clavier disparaît`
- Message `Laisser le contour au thème.`
- Exemple `.btn{outline:none}`
- Solution `.btn{border-color:var(--socle-color-outline)}`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### fonction

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U200`
- Mécanisme `function-disallowed-list dérivée et drop-shadow`
- Risque `une couleur calculée modifie le contraste`
- Message `Supprimer le mélange hors charte.`
- Exemple `color:rgb(1 2 3)`
- Solution `couleur du rôle seule`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### hex

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U198`
- Mécanisme `color-no-hex`
- Risque `la couleur reste fixe en mode sombre`
- Message `Remplacer le code hexadécimal par son rôle.`
- Exemple `color:#f00`
- Solution `color:var(--socle-color-primary)`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### mode-css

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.5 U207`
- Mécanisme `media-feature-name-disallowed-list, property-disallowed-list, light-dark`
- Risque `le mode système supplante le choix de la personne`
- Message `Laisser le socle piloter le mode.`
- Exemple `color-scheme:dark`
- Solution `variable du thème actif`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### neutralisation-css

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `P386-390`
- Mécanisme `désactivations et fichiers de suppression`
- Risque `une faute devient silencieuse`
- Message `Retirer les instructions qui neutralisent Stylelint.`
- Exemple `/* stylelint-disable */`
- Solution `feuille sans désactivation`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### nom

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U199`
- Mécanisme `color-named`
- Risque `un nom de palette court-circuite le thème`
- Message `Utiliser le rôle de texte adapté.`
- Exemple `color:red`
- Solution `color:var(--socle-color-primary)`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### police-externe

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `V210 U203`
- Mécanisme `at-rule-disallowed-list font-face`
- Risque `la page charge une police non prévue`
- Message `Employer une famille livrée par le thème.`
- Exemple `@font-face dans la feuille locale`
- Solution `famille de charte`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### rôle

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.4 U202 D13`
- Mécanisme `declaration-property-custom-property-allowed-list par usage`
- Risque `un jeton inexistant perd son effet`
- Message `Employer le nom exact du rôle autorisé pour cet usage.`
- Exemple `color:var(--socle-color-primay)`
- Solution `color:var(--socle-color-primary)`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### système

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U201`
- Mécanisme `declaration-property-value-disallowed-list couleurs système et dépréciées`
- Risque `une autre palette prend le dessus`
- Message `Sélectionner un rôle de la charte active.`
- Exemple `color:CanvasText`
- Solution `couleur de texte du thème`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### échelle

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U204`
- Mécanisme `font font-size line-height letter-spacing font-weight`
- Risque `le même niveau de texte varie selon l’écran`
- Message `Utiliser l’échelle typographique.`
- Exemple `font-size:13px`
- Solution `font-size:var(--socle-typography-body-medium-size)`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### élévation

- Mission `charte`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.2 U206`
- Mécanisme `box-shadow text-shadow`
- Risque `une profondeur locale brouille la hiérarchie`
- Message `Appliquer une élévation définie.`
- Exemple `box-shadow:0 1px 2px`
- Solution `box-shadow:var(--socle-elevation-level1)`
- Preuves [interface-m7-style.test.mjs](../../tools/generator-platform/interface-m7-style.test.mjs), [interface-compiled-styles.test.mjs](../../tools/generator-platform/interface-compiled-styles.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### couleur-code

- Mission `charte`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1.C U213 V150`
- Mécanisme `code ou fonction partout, nom à une place de couleur, exclusions techniques L4`
- Risque `un graphique ne suit plus la palette`
- Message `Lire le rôle dans le mode courant.`
- Exemple `const encre = '#c00'`
- Solution `themeColor('primary') si ce rôle convient`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### création

- Mission `charte`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1 V203`
- Mécanisme `createElement et createElementNS pour style link base meta font`
- Risque `le code introduit une balise proscrite`
- Message `Composer la structure dans la vue.`
- Exemple `document.createElement('style')`
- Solution `élément ordinaire dans la vue`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### cssom

- Mission `charte`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1 V199-206`
- Mécanisme `CSSStyleSheet adoptedStyleSheets insertRule replaceSync styleSheets attributeStyleMap`
- Risque `une règle est ajoutée après lint`
- Message `Changer une classe plutôt que la feuille.`
- Exemple `document.adoptedStyleSheets = []`
- Solution `état de classe, String.replace reste légitime`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### mode-code

- Mission `charte`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.5 U213`
- Mécanisme `littéral prefers-color-scheme`
- Risque `la page contredit le choix du thème`
- Message `Lire le mode public du socle.`
- Exemple `matchMedia('(prefers-color-scheme: dark)')`
- Solution `A colorScheme, R useColorScheme`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### style-dom

- Mission `charte`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.4.1.C U224`
- Mécanisme `no-restricted-syntax style, setProperty, setAttribute, Renderer2`
- Risque `une valeur est appliquée sans contrôle CSS`
- Message `Activer une classe au lieu de modifier le style.`
- Exemple `el.style.color = valeur`
- Solution `classe liée à un booléen`
- Preuves [interface-m7-code.test.mjs](../../tools/generator-platform/interface-m7-code.test.mjs), [interface-eslint.test.mjs](../../tools/generator-platform/interface-eslint.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

## Mission fichiers

### configuration

- Mission `fichiers`
- Groupe `AR arbre`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `D8 U301`
- Mécanisme `exactApplication avant lint`
- Risque `une configuration locale désactive le contrôle`
- Message `Conserver la configuration scellée.`
- Exemple `src/x/eslint.config.mjs`
- Solution `composant sans configuration additionnelle`
- Preuves [interface-file-types.test.mjs](../../tools/generator-platform/interface-file-types.test.mjs)

<!-- fin-fiche -->

### dossier

- Mission `fichiers`
- Groupe `AR arbre`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `D8 V449`
- Mécanisme `segments ignorés ou cachés`
- Risque `un sous-dossier masque du code`
- Message `Déplacer la source sous un dossier ordinaire.`
- Exemple `src/.cache/vue.css, src/dist/vue.css, src/node_modules/vue.css`
- Solution `src/pages/aide/vue.css`
- Preuves [interface-file-types.test.mjs](../../tools/generator-platform/interface-file-types.test.mjs)

<!-- fin-fiche -->

### fichier

- Mission `fichiers`
- Groupe `AR arbre`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `D8 P651`
- Mécanisme `INTERFACE_FILE_TYPE et chemin`
- Risque `un fichier échappe aux outils`
- Message `Employer un format admis ou suivre §38.`
- Exemple `src/pages/carte/fond.mbtiles`
- Solution `page ts ou tsx selon pile dans un dossier ordinaire`
- Preuves [interface-file-types.test.mjs](../../tools/generator-platform/interface-file-types.test.mjs)

<!-- fin-fiche -->

### sceau

- Mission `fichiers`
- Groupe `AR arbre`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 D8`
- Mécanisme `empreintes generated_files et ownership`
- Risque `une mise à jour écrase une modification du socle`
- Message `Modifier la page libre ou demander une évolution.`
- Exemple `retouche de src/index.ts possédé`
- Solution `src/pages/aide/vue.ts ou vue.tsx`
- Preuves [interface-file-types.test.mjs](../../tools/generator-platform/interface-file-types.test.mjs)

<!-- fin-fiche -->

### suppression

- Mission `fichiers`
- Groupe `AR racine`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `D8 U302`
- Mécanisme `inventaire exact`
- Risque `des diagnostics sont filtrés silencieusement`
- Message `Retirer le fichier de suppressions.`
- Exemple `eslint-suppressions.json, stylelint-suppressions.json, .stylelintignore`
- Solution `racine générée intacte`
- Preuves [interface-file-types.test.mjs](../../tools/generator-platform/interface-file-types.test.mjs)

<!-- fin-fiche -->

## Mission journal

### débogueur

- Mission `journal`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `L2 application-workspace-renderer:523`
- Mécanisme `no-debugger`
- Risque `le débogueur interrompt la tâche`
- Message `Retirer le point d’arrêt source.`
- Exemple `debugger`
- Solution `point d’arrêt local des outils du navigateur`
- Preuves [journal-socle.test.mjs](../../tools/generator-platform/journal-socle.test.mjs), [journal-build-native.test.mjs](../../tools/generator-platform/journal-build-native.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

### journal

- Mission `journal`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `15.8.E U257 P182`
- Mécanisme `no-console et globals`
- Risque `des informations restent visibles en production`
- Message `Employer le journal de développement du socle.`
- Exemple `console.info(compteur)`
- Solution `journal.info(message) depuis @socle/demo après C2`
- Preuves [journal-socle.test.mjs](../../tools/generator-platform/journal-socle.test.mjs), [journal-build-native.test.mjs](../../tools/generator-platform/journal-build-native.test.mjs), [interface-corpus.test.mjs](../../tools/generator-platform/interface-corpus.test.mjs)

<!-- fin-fiche -->

## Mission essais

### parcours-inversé

- Mission `essais`
- Groupe `P`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 P571`
- Mécanisme `no-restricted-properties test.fail`
- Risque `le verdict du parcours est inversé`
- Message `Vérifier le contenu du refus affiché.`
- Exemple `test.fail()`
- Solution `assertion sur le message prévu`
- Preuves [interface-c6-journey-rules.test.mjs](../../tools/generator-platform/interface-c6-journey-rules.test.mjs)

<!-- fin-fiche -->

### parcours-suspendu

- Mission `essais`
- Groupe `P`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 U269`
- Mécanisme `no-restricted-properties sur test`
- Risque `un parcours critique est omis`
- Message `Exécuter les parcours prévus.`
- Exemple `test.skip, test.only, test.fixme`
- Solution `test avec assertion attendue`
- Preuves [interface-c6-journey-rules.test.mjs](../../tools/generator-platform/interface-c6-journey-rules.test.mjs)

<!-- fin-fiche -->

### parcours-groupe-suspendu

- Mission `essais`
- Groupe `P`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 U269`
- Mécanisme `no-restricted-syntax sur test.describe`
- Risque `des parcours sont omis par sélection ou suspension du groupe`
- Message `Exécuter tous les parcours prévus du groupe.`
- Exemple `test.describe.only, test.describe.skip, test.describe.fixme`
- Solution `test.describe avec parcours et assertion attendue`
- Preuves [interface-c6-journey-rules.test.mjs](../../tools/generator-platform/interface-c6-journey-rules.test.mjs)

<!-- fin-fiche -->

### parcours-vide

- Mission `essais`
- Groupe `P`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `U269`
- Mécanisme `no-restricted-syntax corps vide`
- Risque `le parcours ne fait rien`
- Message `Exécuter et vérifier le geste.`
- Exemple `async () => {} comme corps de test`
- Solution `clic puis assertion visible`
- Preuves [interface-c6-journey-rules.test.mjs](../../tools/generator-platform/interface-c6-journey-rules.test.mjs)

<!-- fin-fiche -->

### promesse

- Mission `essais`
- Groupe `P`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `U269`
- Mécanisme `no-floating-promises`
- Risque `le test se termine avant le geste`
- Message `Attendre la fin du clic.`
- Exemple `bouton.click() sans attente`
- Solution `await bouton.click()`
- Preuves [interface-c6-journey-promises.test.mjs](../../tools/generator-platform/interface-c6-journey-promises.test.mjs)

<!-- fin-fiche -->

### assertion

- Mission `essais`
- Groupe `U`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 P571`
- Mécanisme `Vitest expect-expect`
- Risque `une sortie fausse n’est pas détectée`
- Message `Vérifier le résultat observé.`
- Exemple `test sans assertion`
- Solution `expect(resultat).toBe(attendu)`
- Preuves [interface-m7-vitest.test.mjs](../../tools/generator-platform/interface-m7-vitest.test.mjs)

<!-- fin-fiche -->

### inversion

- Mission `essais`
- Groupe `U`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 V378`
- Mécanisme `no-restricted-syntax sur it.fails et test.fails`
- Risque `une régression fait réussir le test`
- Message `Vérifier directement le refus métier.`
- Exemple `it.fails, test.fails`
- Solution `expect(reponse.ok).toBe(false)`
- Preuves [interface-m7-vitest.test.mjs](../../tools/generator-platform/interface-m7-vitest.test.mjs)

<!-- fin-fiche -->

### tests-isolés

- Mission `essais`
- Groupe `U`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 P571`
- Mécanisme `Vitest no-focused-tests`
- Risque `les autres cas ne sont plus exécutés`
- Message `Restaurer le groupe entier.`
- Exemple `it.only, describe.only`
- Solution `describe et it ordinaires`
- Preuves [interface-m7-vitest.test.mjs](../../tools/generator-platform/interface-m7-vitest.test.mjs)

<!-- fin-fiche -->

### tests-suspendus

- Mission `essais`
- Groupe `U`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 P571`
- Mécanisme `Vitest no-disabled-tests et compléments syntaxiques`
- Risque `le scénario n’est jamais joué`
- Message `Réactiver le scénario attendu.`
- Exemple `it.skip, xit, xdescribe, test.skip.each`
- Solution `it exécuté avec assertion`
- Preuves [interface-m7-vitest.test.mjs](../../tools/generator-platform/interface-m7-vitest.test.mjs)

<!-- fin-fiche -->

### tests-à-faire

- Mission `essais`
- Groupe `U`
- Profils `angular-pwa`, `react-spa`
- Niveau `E`
- Effet `error`
- Décision `§26 P571`
- Mécanisme `vitest/warn-todo pour todo et chaînes`
- Risque `le test n’a pas de corps exécuté`
- Message `Écrire le scénario complet.`
- Exemple `describe.todo, test.concurrent.todo`
- Solution `test avec résultat attendu`
- Preuves [interface-m7-vitest.test.mjs](../../tools/generator-platform/interface-m7-vitest.test.mjs)

<!-- fin-fiche -->

## Mission conseils

### liaison-hôte

- Mission `conseils`
- Groupe `AT`
- Profils `angular-pwa`
- Niveau `W`
- Effet `warn`
- Décision `P729`
- Mécanisme `liaison hôte Angular hors protection C3`
- Risque `l’état porté par le composant reste difficile à repérer`
- Message `Comparer la liaison hôte à une liaison explicite dans la vue.`
- Exemple `@HostBinding('class.active')`
- Solution `classe liée sur le contrôle, état du composant entier potentiellement légitime`
- Preuves [interface-m8-advice.test.mjs](../../tools/generator-platform/interface-m8-advice.test.mjs)

<!-- fin-fiche -->

### a-href-internal

- Mission `conseils`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `W`
- Effet `warn`
- Décision `§22 §39 P1320 V198`
- Mécanisme `a href interne simple`
- Risque `une navigation complète peut effacer une saisie`
- Message `Vérifier le brouillon avant de garder un rechargement complet.`
- Exemple `<a href="/autre"> avec titre traduit`
- Solution `A routerLink="/autre" ou R Link to="/autre", rechargement voulu possible`
- Preuves [interface-m7-advice.test.mjs](../../tools/generator-platform/interface-m7-advice.test.mjs), [interface-m8-advice.test.mjs](../../tools/generator-platform/interface-m8-advice.test.mjs)

<!-- fin-fiche -->

### espacement-html

- Mission `conseils`
- Groupe `H`
- Profils `angular-pwa`, `react-spa`
- Niveau `W`
- Effet `warn`
- Décision `V466`
- Mécanisme `cellpadding cellspacing hspace vspace et graphies JSX`
- Risque `le retrait est difficile à ajuster sur petit écran`
- Message `Examiner le retrait hérité dans la mise en page.`
- Exemple `table avec cellpadding="7"`
- Solution `classe de mise en page commune`
- Preuves [interface-m8-advice.test.mjs](../../tools/generator-platform/interface-m8-advice.test.mjs)

<!-- fin-fiche -->

### espacement

- Mission `conseils`
- Groupe `S`
- Profils `angular-pwa`, `react-spa`
- Niveau `W`
- Effet `warn`
- Décision `15.4.2 P1335 U283`
- Mécanisme `margin padding gap row-gap column-gap inset et variantes`
- Risque `le rythme varie entre deux états`
- Message `Comparer cet écart à la grille d’espacement.`
- Exemple `gap:13px`
- Solution `gap:var(--socle-spacing-base), écart volontaire à examiner`
- Preuves [interface-m8-advice.test.mjs](../../tools/generator-platform/interface-m8-advice.test.mjs)

<!-- fin-fiche -->

### langue-implicite

- Mission `conseils`
- Groupe `T`
- Profils `angular-pwa`, `react-spa`
- Niveau `W`
- Effet `warn`
- Décision `P729 U284`
- Mécanisme `toLocaleString toLocaleDateString toLocaleTimeString et Intl sans locale`
- Risque `la date suit le navigateur et non la langue choisie`
- Message `Préciser la langue attendue pour le format.`
- Exemple `date.toLocaleDateString()`
- Solution `date.toLocaleDateString(langue), préférence système si explicitement attendue`
- Preuves [interface-m8-advice.test.mjs](../../tools/generator-platform/interface-m8-advice.test.mjs)

<!-- fin-fiche -->
