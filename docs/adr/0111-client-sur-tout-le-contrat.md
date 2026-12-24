# ADR 0111 — Client sur tout le contrat, zone du socle

- Statut : acceptée (2026-11-30).
- Portée : atelier 2, socle Angular d'une appli extérieure à session ;
  `create-app` et `update-app` ; lot 2, commit 11.
- Conception : lot 2, v1 § 4.4 point 1 ; v2 R2.1.5 (`generate:client` retiré
  comme commande : le client est une zone du socle, l'orchestrateur une fonction
  de rendu) ; v3 V3.9, ligne 11.

## Contexte

Une opération du contrat n'atteignait le socle que si quelqu'un écrivait sa
définition puis la publiait (`generate:list-query`, `generate:action-request`).
Une opération oubliée ne laissait aucune trace, et une opération retirée du
contrat ne pouvait pas être retirée du socle.

## Décision

### 1. Zone du socle

`libs/<app>-socle/src/client/` : un dossier par opération (son identifiant, `.`
et `_` devenus `-`), un index (`export * as <camelCase> from './<id>/src'`) et
le rapport `client-report.json`. L'API publique du socle l'expose :
`export * as client from './client'`. La zone est rendue par `create-app` et
re-rendue par `update-app`, comme le reste du socle (dernier écrivain : la
coque) : une opération ajoutée au contrat est `added`, une opération retirée
`removed`. Aucune commande ni script `generate:client`.

### 2. Un seul pipeline par verbe

Pour chaque opération des contrats CIBLES de la conception, une définition par
défaut est dérivée, puis passe par la fonction des publications extérieures de
son verbe (`computeExternalAngularListQueryTarget`,
`computeExternalAngularActionRequestTarget`) : schéma de la définition, contrat,
provenance, compilation et rendu. Le dossier reçoit les fichiers que la
publication rend, plus la spec de conformité d'une lecture ; ni modèle
d'exécution ni manifeste de génération : ses fichiers sont inventoriés dans le
manifeste de l'appli.

Le résultat du pipeline d'une opération est gardé en mémoire le temps du
processus, sous l'empreinte de sa définition (qui porte celle du contrat) et de
son jeton de service : les sources du contrat sont revérifiées à chaque rendu
par la fermeture des entrées de l'appli, et un plan suivi de sa transaction ne
rend chaque opération qu'une fois. Les fichiers du client sont mis en forme une
fois, à leur chemin du produit, et la disposition du socle ne les reformate pas
: une coque rendue plusieurs fois par commande ne coûte pas plus avec le client.

### 3. Définitions par défaut

- `GET` : lecture 2.0.0 au profil extérieur. Corps binaire : fichier ; modèle
  objet : fiche ; tableau d'objets : liste. Champs lus : les primitifs à
  décodeur et les listes de textes énumérés ; les autres sont NOMMÉS au rapport
  (`unread_fields`). Une réponse paginée n'est pas devinée : elle est lue comme
  une fiche de ses champs simples ; la page désignée reste une publication.
- `POST`, `PUT`, `PATCH`, `DELETE` : commande 2.1.0. Corps `json` ou `multipart`
  selon le contrat, premier succès, résultat entier, aucune présentation
  d'erreur (le statut seul), règles `required` et `email` du contrat. Un champ
  du corps homonyme d'un paramètre prend le suffixe `Body`.
- Paramètres de chemin et de requête liés, en camelCase ; un en-tête facultatif
  est laissé.

### 4. Refus nommés et rapport

Une opération non rendable n'est jamais omise : elle est refusée, avec son code,
au rapport. Codes de la dérivation : `CLIENT_METHOD` (`HEAD`, `OPTIONS`) ;
`CLIENT_SESSION_COVERAGE` (opération protégée absente de
`session.protected_operations` : son Bearer ne partirait pas) ;
`CLIENT_SERVICE_ENDPOINT` (service sans point d'accès de session) ;
`CLIENT_HEADER` (en-tête requis) ; `CLIENT_NAME` ; `CLIENT_ID_COLLISION` ;
`CLIENT_READ_RESULT` ; `CLIENT_READ_FIELDS` ; `CLIENT_COMMAND_RESULT` ;
`CLIENT_COMMAND_OUTCOMES` (réponse à deux issues, lue à la seule connexion).
Sinon, la dernière ligne du refus du pipeline (par exemple
`LIST_QUERY_EXTERNAL_READ_NAME: …`), suivie de l'opération, le chemin du produit
remplacé par `.`. Seule une `Error` SIMPLE (prototype `Error.prototype`) sans
`code` est un refus du pipeline : c'est la forme de ses refus. Toute autre
erreur arrête la commande (`create-app`, `update-app`), sans rien écrire ni
mémoriser : une erreur de programmation (`TypeError`, `SyntaxError`…), une
erreur d'environnement (`EMFILE`, `ENOENT`, qui portent un `code`), une
assertion. Une cause passagère ne retire donc jamais une opération du client, et
la commande relancée la rend. Le rapport compte `contract_operations`,
`rendered` et `refused`, avec une entrée par opération : rendues = opérations du
contrat − refus nommés.

## Limites (écrites, non construites)

- **React** : le socle React vient au commit 12 de l'index V3.9 de la conception
  (étape D du lot 2), avec la même zone.
- **Appli sans session** : aucun client ; les lectures et commandes extérieures
  se lient aux points d'accès de la session.
- **Contrats `reference`** : hors client.
- **Surcharge** : aucune dans la zone. Une définition écrite à la main se publie
  à part ; les pages consomment les publications, pas le client.
- **Rapport** : non affiché par les commandes. Il est dans le socle, inventorié,
  et le plan d'`update-app` le montre quand il change.
- **Poids** : une commande rend jusqu'à vingt-six fichiers (modèles de ses
  réponses d'erreur compris) ; le socle grandit avec le contrat.
- **Motifs du contrat (commandes, L-7-3 du lot 2)** : un `pattern` du contrat
  sur un champ du corps d'une commande est refusé (`AR_GRAPH_BODY`), sur un
  paramètre d'une commande aussi (`AR_GRAPH_PARAMETER`), sur un paramètre de
  CHEMIN d'une lecture aussi (`LIST_QUERY_EXTERNAL_PATH_PARAMETER`) ; la
  commande ou la lecture sort alors du client par un refus nommé. Les lectures,
  elles, exécutent déjà le motif d'un paramètre de REQUÊTE (`new RegExp`, avant
  le lot 2) : la politique des motifs n'est pas la même selon le verbe et
  l'emplacement. Une politique unique pour tous les verbes reste à décider.
- **Corps facultatif (commandes, L-7-5 du lot 2)** : un corps déclaré
  `required: false` est refusé (`AR_GRAPH_BODY`) ; « sans corps » reste admis.
  L'adaptateur OpenAPI lit l'absence de `requestBody.required` comme `false`
  (défaut d'OpenAPI 3.x) : toute commande importée d'un OpenAPI qui n'écrit pas
  `required: true` sort du client par ce refus nommé.
- Ces deux limites bornent fortement le client sur un contrat réel (motifs
  courants : téléphones, codes ; `required` souvent omis) : **à mesurer sur le
  contrat de la première appli réelle avant le lot 4**.

## Preuves

- NOMBRE, refus nommés, zone, API publique, inventaire, contrats de référence
  hors client, frontière entre un refus du pipeline et une erreur qui remonte :
  `application-client.test.mjs`.
- Panne injectée une fois dans la lecture du contrat par le pipeline (`EMFILE`,
  `TypeError`) : le rendu du client échoue, rien n'est mémorisé, le rendu
  suivant rend toutes les opérations : `application-client-errors.test.mjs` ;
  `update-app` sous la même panne échoue sans rien retirer, puis ajoute les
  commandes : `application-client-update.test.mjs`.
- `update-app` (T-C1) : contrat retouché et couverture de session ajoutée, les
  commandes entrent au client, protégées ; opération retirée, son dossier est
  `removed` : `application-client-update.test.mjs`.
- Chaîne native, deux produits à toutes les opérations :
  `application-client-native.test.mjs` (socle `typecheck`, `lint`, `test` dont
  la spec de conformité de chaque lecture ; coque `build` de production).
