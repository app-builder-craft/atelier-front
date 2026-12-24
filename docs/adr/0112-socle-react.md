# ADR 0112 — Socle React

- Statut : acceptée (2026-12-01).
- Portée : atelier 2, socle d'une appli extérieure au profil `react-spa` :
  session, lectures, commandes, fichiers, composition de page, client sur tout
  le contrat, `update-app` ; lot 2, étape D, commit 12. Politique de sécurité de
  contenu et relais du produit React : commit 13 (§ 8). Mises à jour de l'étape
  E (commit 15) : règle du 401 (§ 3), décision A-11 (§ 6), limites et éléments à
  transmettre au lot 3.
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

Contenu React natif (profil React de l'atelier 1, son ADR-0086) : hooks,
contexte local, `useSyncExternalStore` pour un magasin externe, React Router en
mode déclaratif ; ni TanStack Query, ni Redux, ni Zustand, ni RxJS.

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
  projection). Une réponse est jugée contre la session qui a envoyé la requête,
  par son IDENTITÉ, c'est-à-dire son jeton (`identity()`), lue avant l'envoi et
  au retour, jamais par l'époque, qui change aussi à chaque étape acquittée :
  arrivée après un changement de session, elle est refusée (`SESSION_CHANGED`) ;
  un 401 de la même session efface la session, même si une étape a été acquittée
  pendant l'appel, et la garde de route (`SessionGuard`), re-rendue, renvoie à
  la reconnexion (`react-application-session-renderer.mjs`,
  `SessionTransport.request` ; revue B de l'étape D, B-3 ; même règle qu'en
  Angular, ADR 0106 § 4).
- Jetons d'adresse : une fonction par service, nommée comme le jeton Angular,
  qui compare `contract_id` et `service_id` à des LITTÉRAUX dans son
  initialiseur : c'est la forme que lit `shellServiceBinding` avant toute
  publication.
- Entrées du socle : l'API publique (`useApplicationSession`,
  `useSessionSnapshot`, le moteur du cadre et de la connexion
  ([ADR 0118](./0118-interface-libre.md)), les espaces des pages, le client) et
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

**Décision du pilote (A-11, relecteur A de l'étape D).** La conception (v3,
V3.9) disait « Change l'espace ? non » pour ce commit ; c'est faux dans les
faits. Le commit 12 change l'espace de TOUT produit : `eslint-plugin-jsx-a11y`
entre dans le `package.json` et le `bun.lock` d'un produit React, et
`overrides.eslint = "$eslint"` dans le `package.json` de tout produit, Angular
compris (ADR 0105 § 4). C'est la conséquence voulue de la décision du
propriétaire (Q5 : `jsx-a11y` BLOQUANT dès la naissance du socle React) ; le
pilote l'a acceptée par sa poussée et la consigne ici comme décision. Le tableau
des lots qui changent l'espace est tenu dans le guide du propriétaire
([atelier.md](../proprietaire/atelier.md), § 4.7).

### 7. Client et mise à jour

Le client sur tout le contrat (ADR 0111) est rendu pour les deux piles, par la
table des pipelines ; la mémoire du processus porte le profil dans sa clé.
`update-app` re-rend la session et le client d'un produit React comme d'un
produit Angular.

### 8. Politique de sécurité de contenu et relais (commit 13)

- **Politique par profil** (`renderers/external-content-security-policy.mjs`,
  table `PROFILE_DIRECTIVES` ; un profil absent ou inconnu est refusé :
  `no content security policy for profile`). Commun aux deux piles :
  `default-src`, `script-src` et `connect-src` à `'self'`, `form-action 'none'`
  (en React dès la naissance de sa politique),
  `require-trusted-types-for 'script'`, `frame-ancestors 'none'` à l'en-tête
  seulement. React : `style-src 'self'`, plus strict qu'Angular
  (`'self' 'unsafe-inline'`), et `trusted-types 'none'`. La balise meta est
  posée dans `index.html` (même `withCspMeta` qu'Angular), l'en-tête dans
  `deploy/content-security-policy.conf`, que sert le relais.
- **Ce que `style-src 'self'` ne ferme pas** (relecteur B de l'étape D, B-4,
  mesuré dans Chromium) : le CSSOM. La prop `style` de React (`element.style`)
  et une feuille construite (`new CSSStyleSheet()`, puis
  `document.adoptedStyleSheets`) s'appliquent : la politique ne les restreint
  pas. Ils exigent un script de même origine déjà admis. « Plus strict
  qu'Angular » ne veut donc pas dire « aucun style injectable ».
- **Serveur de développement : greffon scellé `apply: 'serve'`**
  (`renderers/application-workspace-renderer.mjs`, `developmentWithoutCspMeta`),
  décision du pilote du 2026-12-06. Mesure (Vite 8.3.5, `@vitejs/plugin-react`
  6.3.0, Chromium) : sous la balise meta, le serveur de développement de Vite
  injecte le CSS en éléments `<style>`, d'où **2 violations `style-src-elem`**
  et des styles absents ; aucun script n'est bloqué. Le greffon ôte la balise au
  SEUL serveur de développement : 0 violation. La construction (même
  `--mode development`) et l'aperçu (`vite preview`) gardent la balise : prouvé
  par la construction native (mutant MC-07 « greffon appliqué à la construction
  », tué : « index.html construit : politique React absente ou fausse ») et par
  la sonde du relecteur B (B-5). Écartés : une balise posée à la construction
  (`apply: 'build'`, source sans politique) ; une politique de développement
  relâchée (`style-src 'unsafe-inline'`).
- **`build.assetsInlineLimit: 0`**, décision du pilote du 2026-12-06. Par
  défaut, Vite inline une petite ressource en `data:` : une police importée par
  le CSS devient `data:font/woff2`, refusée par `font-src 'self'` (mesuré :
  violation `font-src data`). Le guide de Vite, section « Content Security
  Policy (CSP) », le dit : « Allowing data: … or, disabling it by setting
  build.assetsInlineLimit: 0 is necessary ». Avec l'option, la police devient un
  fichier `/assets/*.woff2` : 0 violation. Toute ressource construite est
  désormais un fichier.
- **L'aperçu de Vite n'envoie aucun en-tête de politique** (relecteur B, B-5) :
  seule la balise meta s'y applique, donc pas `frame-ancestors`. En production,
  l'en-tête vient du relais nginx de l'appli. Un produit servi par
  `vite preview` ou par un serveur statique ordinaire n'a pas `frame-ancestors`
  tant que ce serveur ne pose pas l'en-tête rendu.
- **Relais** (`renderers/external-relay-renderer.mjs`, table `RELAY_PROFILES`,
  profil obligatoire) : même table de chemins qu'en Angular. Pour React :
  `relay-endpoints.ts` neutre (sans `Provider`), passé au socle par
  `createSocle({ storageKey, endpoints: relayEndpoints() })` ; README qui monte
  `dist/apps/<app>` (sortie de Vite) ; proxy de développement par `server.proxy`
  de Vite, avec `rewrite`.

## Conséquences

- Fichiers d'espace changés (tableau de l'ADR 0105 § 4) : le `package.json` et
  le `bun.lock` d'un produit React portent `eslint-plugin-jsx-a11y` ; le
  `package.json` de tout produit porte `overrides.eslint = "$eslint"`
  (projection des surcharges de l'atelier).
- Une coque React à session n'a plus de spec : sa configuration Vite n'a pas de
  section `test`, et `@nx/vitest` n'infère aucune cible `test` pour elle ; le
  socle porte la cible `test` (règle L-5 ; liste unique des contrôles natifs).
- Une appli React à session joint ses services par son relais de même origine
  (§ 8) : sa coque rend la politique, le relais et ses liaisons, comme
  l'Angular.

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
- Règle du 401 (§ 3) : « S7 bis » de `react-application-session.test.mjs` (étape
  acquittée pendant l'appel puis 401 : session et clé effacées ; reconnexion
  puis 401 tardif de l'ancienne session : refusé, la nouvelle reste), un mutant
  par branche ; mêmes cas « S7 bis (a) à (e) » au banc Angular
  (`stack-tests/angular/application-session-tab.spec.ts`).
- Commit 13, politique et relais : `external-react-csp-relay.test.mjs` ; en
  navigateur, derrière le relais nginx rendu par la coque, deux produits React à
  session construits par l'atelier (`check:nginx-relay-browser`, variante
  `react-spa:session`) : en-tête et balise exacts, page routée, 0
  `securitypolicyviolation`, Trusted Types fermés, `form-action 'none'`, relais
  joint ; contre-mutations des politiques tuées pour leur cause ; téléchargement
  sous la politique de chaque pile (`check:download-csp-browser`).
- Commit 14 : sortie du socle dans les deux piles, en navigateur réel derrière
  le relais (`check:session-browser`, ADR 0106 § 5).

## Limites écrites

- **Proxy de développement React** (relecteur B de l'étape D, B-6). La
  réécriture
  `rewrite: (requested) => url.pathname + requested.slice(path.length)`
  (`renderers/external-relay-renderer.mjs`, entrée `react-spa` de
  `RELAY_PROFILES`) colle le reste du chemin tel quel. Un `..` brut, ou
  `%2e%2e`, envoyé par un client HORS navigateur sort du chemin de base de
  l'amont : mesuré par le relecteur, `/api/<service>/../../hors-base` arrive à
  l'amont en `/hors-base`. L'hôte reste celui de la liste : ce n'est pas un
  proxy ouvert. Un navigateur normalise `..` lui-même, et nginx normalise l'URI
  avant de choisir sa `location` (comportement documenté de nginx, non mesuré
  ici). La limite ne vaut donc qu'en développement, et pour un client hors
  navigateur. Elle n'est pas corrigée à l'étape E, qui ne change que la
  documentation : la corriger demande un refus nommé dans le proxy de Vite,
  mesuré et prouvé (la forme Angular, `pathRewrite`, n'est pas mesurée non
  plus).

## À transmettre au lot 3 : focus et contraste

Valeurs écrites en dur au lot 2, que la charte du lot 3 remplace (rôle `focus`,
contour d'au moins 3 px, décalage de 2 px, contrastes vérifiés dans les deux
schémas). Lignes lues au commit de cette mise à jour :

| Fichier du générateur                                  | Ligne              | Valeur rendue                                                                             |
| ------------------------------------------------------ | ------------------ | ----------------------------------------------------------------------------------------- |
| `renderers/react-spa-shell-renderer.mjs` (coque React) | 589                | `color-scheme: light`                                                                     |
| idem                                                   | 597-600            | `:focus-visible { outline: 3px solid #005fcc; outline-offset: 3px }`                      |
| `renderers/angular-pwa-shell-renderer.mjs` (coque)     | 572                | `color-scheme: light`                                                                     |
| idem                                                   | 580-582            | même règle de focus, décalage 3 px                                                        |
| idem                                                   | 519, 591-592       | `theme-color` `#0b5d3b` ; manifeste `background_color` `#ffffff`, `theme_color` `#0b5d3b` |
| `renderers/angular-application-session-renderer.mjs`   | 446                | menu de session : focus `#005fcc`, décalage **2 px**                                      |
| idem                                                   | 584                | coque de session : focus `#005fcc`, décalage **3 px**                                     |
| idem                                                   | 445                | page courante : `font-weight: 700`                                                        |
| idem                                                   | 575, 577, 581, 587 | lien d'évitement `background: white` ; bordures `1px solid #ccc`                          |
| `renderers/react-session-coque.mjs`                    | 150, 164, 185, 226 | lien d'évitement `background: white` ; bordures `1px solid #ccc`                          |
| idem                                                   | 211                | page courante : `font-weight: 700`                                                        |

Mesures (rapport de contraste de WCAG 2.x, calculé sur ces valeurs) :

- focus `#005fcc` sur blanc : 5,98:1, au-dessus du seuil de 3:1 (1.4.11) ; sur
  un fond sombre `#1e1e1e` : 2,79:1, AU-DESSOUS. Une couleur de focus unique ne
  tient pas le mode sombre : le rôle `focus` de la charte, clair et sombre, la
  remplace ;
- bordures `#ccc` sur blanc : 1,61:1. Ce sont des séparateurs de décor, pas la
  limite d'une commande ; le lot 3 les range dans un rôle de décor ;
- `#0b5d3b` sur blanc : 7,95:1 ;
- deux décalages de focus coexistent dans la pile Angular (2 px pour le menu, 3
  px pour la coque) et la pile React suit la coque (3 px) : le lot 3 fixe 2 px
  partout ;
- la page courante n'est marquée que par la graisse et `aria-current="page"`,
  sans couleur ;
- le schéma est figé en clair (`color-scheme: light`) : aucun mode sombre
  n'existe avant le lot 3.
