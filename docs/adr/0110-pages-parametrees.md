# ADR 0110 — Pages paramétrées

- Statut : acceptée (2026-11-30).
- Portée : atelier 2, conception d'application 1.3.0, plan de page, composition
  extérieure Angular, coques Angular et React ; lot 2, commit 10.
- Conception : lot 2, « Pages paramétrées et fiches de détail », bornée à trois
  pièces (segments déclarés, routes de coque par pile, lecture initiale liée au
  paramètre) ; correction P-1 (chemins canoniques) ; règle V2-P3 du lot 6 (rang
  des routes) ; règle R0 de l'ADR 0108 sur la valeur de route.

## Contexte

Le chemin d'une page était statique ; aucune route ne portait de paramètre et la
composition refusait toute lecture initiale à entrée. Une fiche (lecture
`object` du commit 8) ne pouvait pas être montrée par une page. Deux pages `/a`
et `/a/` passaient la validation comme deux pages distinctes.

## Décision

### 1. Conception (1.3.0 seulement)

Le chemin d'une page admet des segments `:<nom>` (`[a-z][A-Za-z0-9]*`), et
`page.parameters` les déclare : `[{ name, type }]`, type `string`, `integer` ou
`uuid`. Chaque segment est déclaré une fois, chaque déclaration employée une
fois, jamais en premier segment ; sinon refus nommé `APP_PAGE_PARAMETER`. Les
versions 1.0 à 1.2 gardent leur page statique, à l'octet. Une valeur de
paramètre n'a pas de contrainte propre : elle est jugée par la lecture qui la
consomme (type, contraintes du contrat, règle R0).

### 2. Chemins canoniques et rang (P-1, V2-P3)

Les chemins sont comparés sous leur forme canonique (sans `/` final, sauf la
racine), pour toutes les versions : deux pages au même chemin canonique sont
refusées (`APP_PAGE_PATH_DUPLICATE`), deux pages de même forme (`/a/:x` et
`/a/:y`) aussi (`APP_PAGE_ROUTE_AMBIGUOUS`). Le rang des routes vient d'une
fonction unique (`core/application-page-routes.mjs`) : les routes statiques
d'abord, dans l'ordre déclaré ; puis les routes paramétrées, par nombre de
segments, puis segment par segment, un littéral avant un paramètre. Une appli
sans page paramétrée garde donc ses routes à l'octet.

### 3. Coques

- Angular (avec ou sans session) : route `a/:nom` et routes rangées ; le
  fournisseur du routeur reste `provideRouter(appRoutes)`. La composition lit la
  valeur par `ActivatedRoute.paramMap` (§ 4). Écart écrit à la conception (lot
  2, v1 § 4.5 : « `withComponentInputBinding()`, la page recevant `input()` ») :
  aucune page ne reçoit son paramètre en `input()` à cette étape, et l'option
  rendait toute entrée d'un composant routé réglable par `?nom=` dans l'URL
  (relecteur B de l'étape C) ; elle n'est donc pas activée.
- React : chemin canonique et même rang (react-router classe aussi ses routes) ;
  la page lit `useParams()`.
- Une page paramétrée n'est jamais une cible sans valeur : page d'entrée, de
  connexion, d'accueil ou d'étape d'une session (`APP_PAGE_PARAMETER`). Elle
  n'entre jamais au menu de session (le chemin d'un menu est concret).

### 4. Lecture initiale liée à la route

Une liaison de lecture `source_kind: route` vise un paramètre DÉCLARÉ de la
page, de même type que le paramètre de CHEMIN de l'opération (sinon
`APP_PAGE_PARAMETER`). La composition extérieure lit `ActivatedRoute.paramMap`,
convertit la valeur (entier : forme décimale stricte ET entier sûr,
`Number.isSafeInteger` ; au-delà de 2^53 − 1 la valeur reste un texte), puis la
fait juger par `requestPath`, la validation RENDUE de la lecture elle-même,
exportée par sa source au profil extérieur : type (un entier de chemin est un
entier sûr), contraintes du contrat et règle R0. Refusée, le nœud vaut
`not-found` et AUCUNE requête ne part ; admise, la lecture est chargée, et une
nouvelle valeur de route remplace l'appel en cours. Toute autre liaison d'une
lecture initiale reste refusée (`PAGE_ROUTE_BINDING`).

### 5. Fiche sur une page

Le nœud de plan d'une lecture `object` porte `read: 'record'` ; sa sortie liée
est `record`. La composition publie un patron fermé propre : `error`, `load`,
`record`, `reload`, `state` (ni lignes ni pagination). Le texte d'absence
s'applique à une fiche comme à une liste. Une valeur JSON d'une lecture est
jugée d'un bloc par l'assertion de type de la table `api` (le type récursif
dépassait la profondeur d'instanciation de TypeScript).

## Limites (écrites, non construites)

- **Paramètres de requête d'une page** : hors lot.
- **Liaison de route** : vers un paramètre de chemin seulement ; les sources
  `session`, `constant` et `device` d'une lecture initiale restent refusées en
  extérieur.
- **Chemin autorisé par le serveur** : pour une page paramétrée, la session
  compare le MOTIF déclaré (`/a/:id`) aux chemins autorisés qu'elle reçoit.
- **Navigation déclarée** : une action `navigate` vers une page paramétrée ne
  porte pas de valeur ; le code de la page construit l'adresse concrète.
- **Entier** : un entier de route ou de chemin au-delà de 2^53 − 1 (en valeur
  absolue) est REFUSÉ : `not-found` sans requête pour une page, `invalid-input`
  sans requête pour une lecture ou une commande. Sans cette règle, `Number`
  perdait la valeur (`/orders/9007199254740993` chargeait la fiche `…992`, et
  `1e21` donnait l'adresse `1e%2B21` ; relecteurs A et B de l'étape C). Un
  identifiant de 64 bits doit donc être typé `string` au contrat.
- **Page désignée par pointeurs** (commit 8) : pas liable à une page.

## Preuves

- Conception, rang, coques : `application-page-routes.test.mjs`.
- Plan, composition et spec de contrat publiés sur deux produits fictifs :
  `external-detail-page.test.mjs`.
- Chaîne native, deux produits : `page-route-native.test.mjs` (socle
  `typecheck`, `lint`, `test`, dont la valeur de route refusée ; coque `lint` et
  `build` de production).
