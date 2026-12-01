# ADR 0112 — Socle React

- Statut : acceptée (2026-12-01).
- Portée : atelier 2, socle d'une appli extérieure au profil `react-spa` :
  session, lectures, commandes, fichiers, composition de page, client sur tout
  le contrat, `update-app` ; lot 2, étape D, commit 12.
- Conception : lot 2, v1 § 4.6 et § 12.14 ligne 8 ; v3 V3.7 et V3.9 ligne 12 ;
  index v5 (« commits 4 et 6 à 15 inchangés »). Décision du propriétaire :
  accessibilité bloquante en React (cadrage, point 5 A ; réponse Q5 = A du
  2026-11-22 : `jsx-a11y` 6.10.2 employé, avec des preuves).

## Contexte

Jusqu'au commit 12, React n'avait qu'une coque : une conception avec session
était refusée (`APP_SESSION_REACT_UNSUPPORTED`), et toute publication exigeait
une appli `angular-pwa`. Le socle React naît ici avec tout ce qui a été durci
sur Angular : la frontière du jeton Bearer, les entiers sûrs, les noms de
fichiers, la session gardée dans l'onglet.

## Décision

### 1. Deux renderers frères, le même modèle

Aucune abstraction commune aux deux piles. Chaque verbe a son renderer React,
frère du renderer Angular, avec le même modèle en entrée, les mêmes fichiers et
les mêmes rôles d'artefact : lectures et fichiers
(`react-external-list-query.mjs`, `react-external-file-read.mjs`), commandes
(`react-action-request-renderer.mjs`), composition de page
(`react-page-composition-renderer.mjs`), session
(`react-application-session-renderer.mjs`, `react-session-coque.mjs`). Les
pièces NEUTRES (modèles, décodeurs, chemin typé et règle R0, entiers sûrs,
validation, construction de la requête, nom tiré de `Content-Disposition`,
projection de la session, contrat de page, spec de conformité d'une lecture)
sont rendues par les MÊMES fonctions que pour Angular. Le manifeste de
génération porte le profil `react-nx`.

Contenu React natif (profil React de l'atelier 1, ADR-0086 de cmz-platform) :
hooks, contexte local, `useSyncExternalStore` pour un magasin externe, React
Router en mode déclaratif ; ni TanStack Query, ni Redux, ni Zustand, ni RxJS.

### 2. La barrière devient une table des profils

`sessionApplication` ne refuse plus un profil autre qu'Angular : chaque outil
qui publie (commande, lecture, plan de page, composition) ou rend le client
tient une table FERMÉE profil → renderer ; tout autre profil est refusé par son
nom. Une appli sans session reste refusée (« application has no session module
»).

### 3. Session

- Magasin SANS framework, construit UNE fois par document au module de la coque
  (`main.tsx`, `createSocle({ storageKey })`), avant le premier rendu du routeur
  : la reprise de l'onglet est synchrone, dans son constructeur, avec les
  contrôles de l'ADR 0106 dans le même ordre (mêmes fonctions de projection,
  même empreinte de configuration). État gelé `{ epoch, session }`, lu par
  `useSyncExternalStore`.
- La clé `<préfixe>-session-v1:<appli>` est rendue par la COQUE seule
  (`main.tsx`) ; le socle n'en porte aucune forme.
- Transport du socle, SEUL point de passage des requêtes de ses clients
  (équivalent de l'intercepteur Angular) : une opération publique part avec
  `skipAuth` (sans jeton, `cache: 'no-store'`, `redirect: 'error'`,
  `credentials: 'omit'`) ; une opération protégée reçoit le Bearer par la même
  règle que l'intercepteur (ADR 0108, `sessionRequestProtected` de la
  projection) ; une réponse arrivée après un changement d'époque est refusée
  (`SESSION_CHANGED`) ; un 401 efface la session, et la garde de route
  (`SessionGuard`), re-rendue, renvoie à la reconnexion.
- Jetons d'adresse : une fonction par service, nommée comme le jeton Angular,
  qui compare `contract_id` et `service_id` à des LITTÉRAUX dans son
  initialiseur : c'est la forme que lit `shellServiceBinding` avant toute
  publication.
- Entrées du socle : l'API publique (`useApplicationSession`,
  `useSessionSnapshot`, `SessionMenu`, les espaces des pages, le client) et
  l'entrée réservée à la coque (`createSocle`, `SocleProvider`, `SessionGuard`,
  `SESSION_CONFIGURATION`). Le transport n'en sort pas.
- Le contrat de page est une donnée NEUTRE : la coque React emploie la même
  fonction que la coque Angular ; il porte la configuration de session que lit
  le plan de page.

### 4. Façades

Une façade par primitive, sans framework, construite sur le socle ; un hook
`use<Base>Facade()` la crée une fois par composant, la lit par
`useSyncExternalStore` et annule son appel au démontage sans la rendre
inutilisable (StrictMode monte, démonte, remonte). Sémantique des façades
Angular, point par point : dernier appel gagnant (`AbortController`), époque de
session (une valeur d'un principal précédent est écartée), un échec efface les
lignes, une lecture protégée vaut `idle` hors connexion et n'émet aucune
requête, données gelées, instantané identique tant que rien ne change ; une
commande refuse une soumission pendant une autre ; un fichier d'un principal
précédent n'est jamais enregistré. Écarts assumés, de forme seulement : les
paramètres de requête sont encodés par `encodeURIComponent` ou `URLSearchParams`
; un corps de succès illisible d'une commande est `invalid-response` (plus
strict que `HttpClient`).

### 5. Composition

`usePageComposition()` rend EXACTEMENT la table `api` de la page
(`externalCompositionApi`, assertion de type rendue) : des Données lisibles et
des commandes qui rendent une `Promise`. Lectures `page-enter` au montage ;
lecture liée à la route par `useParams`, jugée par la `requestPath` de sa source
et la MÊME conversion d'entier sûr que l'Angular (`ROUTE_VALUE`, source unique)
; commandes remises à zéro au changement d'époque ; la seule navigation est
celle de la destination rendue par la session
(`navigate(destination, { replace: true })`). Imports fermés, garde de texte
comprise (aucun global du navigateur, aucun `fetch`).

### 6. Accessibilité bloquante

L'ESLint des trois projets React (coque, socle, interface) applique la
configuration RECOMMANDÉE de `eslint-plugin-jsx-a11y` aux fichiers `.tsx` (31
règles au niveau erreur), sous `max-warnings 0` : une page de l'interface
fautive rend le `lint` ROUGE, règle nommée. Le paquet entre dans les paquets de
la coque React.

`jsx-a11y` 6.10.2 déclare un pair REQUIS `eslint ^3 … ^9`, et la fermeture des
dépendances du produit refuse un pair requis non satisfait. L'atelier déclare
donc `overrides.eslint = "$eslint"` (référence à sa dépendance directe, la forme
déjà admise pour `vite`) : tous les pairs `eslint` sont rendus à la version
directe, 10.15.0. Le greffon se charge et juge sous ESLint 10 (mesuré : refus
nommés sur une page fautive, page propre acceptée).

### 7. Client et mise à jour

Le client sur tout le contrat (ADR 0111) est rendu pour les deux piles, par la
table des pipelines ; la mémoire du processus porte le profil dans sa clé.
`update-app` re-rend la session et le client d'un produit React comme d'un
produit Angular.

## Conséquences

- Fichiers d'espace changés (tableau de l'ADR 0105 § 4) : le `package.json` et
  le `bun.lock` d'un produit React portent `eslint-plugin-jsx-a11y` ; le
  `package.json` de tout produit porte `overrides.eslint = "$eslint"`
  (projection des surcharges de l'atelier).
- Une coque React à session n'a plus de spec : sa configuration Vite n'a pas de
  section `test`, et `@nx/vitest` n'infère aucune cible `test` pour elle ; le
  socle porte la cible `test` (règle L-5 ; liste unique des contrôles natifs).
- Le CSP et le relais du produit React viennent au commit 13 ; d'ici là, une
  appli React n'a aucun point d'accès de service lié par défaut.

## Preuves

- Unitaires : magasin et transport React RENDUS exécutés sous Node
  (`react-application-session.test.mjs`) ; lectures, fichiers, commandes et
  composition React rendus et exécutés avec un React réduit
  (`react-list-query-render`, `react-file-read-render`,
  `react-action-request-render`, `react-action-request-facade`,
  `react-page-composition`) ; contrôle de texte de l'ADR 0106 côté React.
- Natifs : socle React à session (`react-session-native.test.mjs` : `typecheck`,
  `lint` des trois projets, specs rendues, construction ; page fautive refusée
  par `jsx-a11y`) ; socle React de bout en bout par les commandes de l'atelier
  (`react-socle-native.test.mjs` : client, commandes, lecture, plans et
  compositions publiés, puis les cibles natives).
- `update-app` sur un produit React (`react-application-update.test.mjs`).
- Banc de pile React (`check:generator-platform:react`) : session gardée dans
  l'onglet sous jsdom, compositions publiées sous React Router, téléchargement
  par le client.
