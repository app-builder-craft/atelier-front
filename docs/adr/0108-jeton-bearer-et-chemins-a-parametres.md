# ADR 0108 — Jeton Bearer et chemins à paramètres

- Statut : acceptée (2026-11-30).
- Portée : atelier 2, session générée du socle des produits extérieurs et
  clients rendus (commandes au lot 2, commit 7 ; lectures au commit 8 ; valeur
  de route au commit 10), pile Angular ; la pile React rend les mêmes fonctions
  à sa naissance (commit 12).
- Décision appliquée : règle finale T-C2 du pilote, après les relecteurs A
  (conformité) et B (adversaire), et sa version finale après l'épreuve de B
  (corrections C1 à C3, défense en profondeur sur `%`, `;` et NFKC).

## Contexte

Jusqu'ici, la session n'admettait que des opérations protégées à chemin
littéral, et l'intercepteur n'attachait le jeton que si le chemin de l'URL
ÉGALAIT la base suivie du chemin déclaré. Une commande ou une lecture protégée à
paramètre de chemin (`/instruments/{instrument_id}`) partait donc sans jeton.
Trois défauts existaient déjà : une valeur `..` envoyait `DELETE /base/`, une
valeur vide visait la collection, et une URL RELATIVE recevait le jeton alors
que le navigateur la résout contre le DOCUMENT, pas contre l'API.

## Décision

### 1. Une seule règle de valeur (R0)

Écrite une fois dans `core/path-parameter-value.mjs`, en JavaScript dont le
texte est aussi du TypeScript strict, et rendue telle quelle
(`Function.prototype.toString`) par la session et par la validation d'entrée de
chaque client. Une valeur de paramètre de chemin est REFUSÉE (`invalid-input`,
sans requête) si elle est vide, si elle vaut `.` ou `..`, si elle contient `/`,
`\`, `%`, `;` ou un caractère de contrôle (C0 : U+0000 à U+001F, dont la
tabulation et le retour à la ligne ; U+007F ; C1 : U+0080 à U+009F, ajouté après
le relecteur B de l'étape C), si elle n'est pas de l'UTF-16 bien formé
(`encodeURIComponent` lève), ou si sa forme NFKC contient `/`, `\`, `%` ou `;`,
ou vaut `.` ou `..` (`／`, `＼`, `％`, `；`, `．．`, `‥`). NFKC garde chaque
`/`, `\`, `%`, `;` et `.` d'une valeur (mesuré sur tous les points de code) :
juger la forme NFKC juge aussi la forme brute. Toute autre valeur est admise,
puis encodée par `encodeURIComponent` : un numéro E.164 (`+`), un courriel
(`@`), `:`, `,`, `'`, `(`, `)`, `*`, `!`, une lettre accentuée, une espace.

### 2. Gabarit déclaré (a′)

`canonicalOperationPath(chemin, noms déclarés)` n'admet un segment `{nom}` que
s'il est ENTIER, que `nom` est un paramètre de chemin déclaré de l'opération,
qu'il ne figure qu'une fois, et que chaque paramètre déclaré figure au gabarit.
Sans noms déclarés, la règle d'avant reste (un gabarit est refusé : la garde
O-C5a-2 des lectures extérieures est intacte). Un gabarit dont le PREMIER
segment est un paramètre est refusé, et la session nomme ce refus
(`APP_SESSION_OPERATION_PATH … (leading-parameter)`), comme celui d'un paramètre
répété.

### 3. La décision de l'intercepteur (b′, C1, C3, c′)

- `new URL(request.url)` SANS base : une URL relative, ou qui ne se résout pas,
  ne reçoit jamais le jeton (et ne lève rien sans session).
- `origin + pathname` doit égaler la chaîne brute du chemin : toute
  normalisation par l'analyseur (`..`, `.`, encodage d'un point, tabulation,
  casse de l'hôte, port par défaut, pleine chasse) écarte le jeton. Cette
  égalité REMPLACE les refus de `%` et de `\` dans le chemin (C1) ; seul le
  refus de `%` et de `\` dans le chemin de la BASE reste, avec les autres
  contrôles de la base (protocole, ni identifiants, ni requête, ni fragment).
- Même origine que la base de l'API, puis correspondance segment par segment :
  un littéral à l'égal, un `{nom}` reconnu seulement s'il est l'IMAGE EXACTE
  d'une valeur admise (C3 : `decodeURIComponent` réussit, `encodeURIComponent`
  du décodé redonne le segment, et R0 admet le décodé). `..;`,
  `42;jsessionid=x`, `%41` ou `%2b…` ne sont l'image d'aucune valeur.
- Le jeton part si AU MOINS UNE opération protégée correspond (c′). Deux
  opérations du même service et de la même méthode dont les gabarits ont la même
  forme (`{nom}` lu `{}`) sont refusées par le validateur du CONTRAT (OpenAPI
  3.1.0, « Path Templating Matching »).

### 4. Preuves

Jeu d'attaques du relecteur B en fixture neutre permanente
(`test-support/bearer-boundary-attacks.mjs`, 118 requêtes) ; preuve croisée
permanente sur le code RENDU : la validation d'une commande admet une valeur si
et seulement si l'intercepteur reconnaît l'adresse construite (valeurs nommées
et 200 000 valeurs tirées à graine fixe, deux domaines) ; spec de pile Angular
(Bearer à l'adresse instanciée, URL relative, segments forgés).

## Conséquences et limites écrites

- **Valeurs refusées dans un chemin** : la valeur vide, `.`, `..`, et toute
  valeur qui contient `/`, `\`, `%`, `;`, un caractère de contrôle ou une
  ressemblance Unicode de `/` ou de `.` au sens de NFKC. Une API dont un
  identifiant de chemin porte l'un de ces caractères ne peut pas être consommée
  telle quelle ; le contrat de la première appli réelle sera vérifié avant sa
  création (lot 4).
- **Entier de chemin** : avant R0, un paramètre de chemin de type `integer`
  (commande, lecture, valeur de route) doit être un entier SÛR
  (`Number.isSafeInteger`) ; sinon `invalid-input` sans requête. `String` d'un
  entier non sûr rend une autre valeur (`…993` devient `…992`) ou `1e+21`, que
  R0 admettrait.
- **Entier de requête** (reprise D-0 de l'étape D, après la validation de
  l'étape C) : un paramètre de REQUÊTE de type `integer`, d'une lecture comme
  d'une commande, est lui aussi un entier SÛR ; sinon l'entrée est refusée, sans
  requête (lecture : `InvalidPayloadError` ; commande : `invalid-input`). Un
  paramètre de requête facultatif et absent n'est pas jugé, ni envoyé. Avant
  cette reprise, il gardait la règle d'avant le lot 2 (`Number.isInteger`) et
  `9007199254740993` partait sous la valeur `9007199254740992`.
- **Ressemblances admises** : une ressemblance que NFKC ne replie pas est ADMISE
  et encodée, la règle juge la forme NFKC, pas l'apparence : `∕` (U+2215) et `⁄`
  (U+2044) pour `/`, `¥` (U+00A5) et `₩` (U+20A9), que le « best-fit » des pages
  de code CP932 et CP949 convertit en `\` (mesuré par le relecteur B :
  `..¥..¥admin`, `..₩..₩admin`, `..⁄x` sont admises). La requête reste dans
  l'origine de l'API ; seul un serveur qui appliquerait un « best-fit » au
  chemin DÉCODÉ y verrait `..\..\admin`.
- **A4** : une opération PUBLIQUE dont le chemin instancie un gabarit protégé
  (`GET /instruments/public` sous `GET /instruments/{instrument_id}`) reçoit le
  jeton si l'appel est écrit à la main. Un client généré est sûr : il porte
  `SKIP_AUTH`, tiré du contrat, et l'intercepteur sort avant toute comparaison.
- Une valeur égale au littéral d'une route voisine (`search` sous
  `GET /instruments/{instrument_id}` et `GET /instruments/search`) atteint ce
  littéral, jeton compris : c'est la règle du littéral avant le paramètre.
- Le refus du premier segment paramètre refuse aussi une base déjà versionnée
  suivie de `/{id}` (`https://api/v1.0/` puis `/{id}`) : le gabarit doit porter
  un littéral avant son premier paramètre.
- `42.json` et `...` sont des valeurs admises : un serveur qui route par suffixe
  reste dans la même origine.
- Un contrat retouché après la création de l'appli : la publication d'une
  commande ou d'une lecture est refusée par la garde des contrats déclarés par
  les pages (`APP_PAGES_CONTRACT_STALE … ; lancer update-app …`), avant la garde
  de fraîcheur des sources ; `update-app` recopie l'empreinte, puis la
  publication est acceptée.
- Trous conditionnels côté serveur, supposés et non exécutés : un serveur qui
  décode deux fois, ou qui applique NFKC ou un « best-fit » ; le relais transmet
  la forme décodée d'un `proxy_pass` avec URI. R0 ferme le double décodage (`%`
  refusé) et NFKC (forme NFKC jugée) ; elle NE ferme PAS le « best-fit »
  (ressemblances admises, voir plus haut). Correction après le relecteur B de
  l'étape C : cette ADR laissait croire l'inverse.
- **Paramètre matriciel d'une page** (relecteur B, analyse de l'URL exécutée,
  fusion lue dans le routeur Angular) : `/orders/42;order_id=43` montre `42`
  dans l'URL mais la composition lit `43` (`paramMap`). R0 juge toujours la
  valeur lue (`;order_id=%2E%2E` donne `..`, refusée) : aucun contournement de
  R0, mais l'identifiant chargé peut différer de celui qu'on lit dans l'URL.

## Écartés

- Une liste de valeurs ADMISES (caractères non réservés seulement) : elle
  refusait E.164, les courriels et toute lettre accentuée.
- La garde brute de `%` et `\` dans le chemin, gardée avec l'égalité canonique :
  elle refusait neuf valeurs légitimes encodées (mesuré par B).
- Un rang « littéral avant paramètre » dans l'intercepteur : sans effet sur
  l'envoi du jeton (un seul jeton par session).

## Plus tard

Désigner l'opération par un `HttpContextToken` posé par le client généré, que
l'intercepteur vérifierait contre ce seul gabarit, supprimerait l'inférence (et
A4 pour les appels générés) ; non construit maintenant.
