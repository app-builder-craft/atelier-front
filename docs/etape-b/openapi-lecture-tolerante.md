# Lire un export OpenAPI imparfait

## Lire un service seul

```sh
bun run read:service --openapi <fichier> --service <nom> --out <contrat.json>
```

Les chemins peuvent être absolus ou relatifs, sans lien symbolique. Avec
`--service`, le même identifiant nomme le contrat, le service et la source. Le
contrat est une référence observationnelle et sa preuve attribue l'identité à
`read:service --service`. Les serveurs sans environnement reçoivent `server-1`,
`server-2`, etc., en sautant les noms déjà pris. Si aucun serveur n'est déclaré
ou si son URL est relative, réexporter avec l'URL HTTP(S) absolue réelle dans
`servers`.

Si le service déclare `x-session-refresh`, le contrat canonique livre
`session_refresh` sur l’opération de relecture. Le rythme est exprimé en
secondes par `poll_interval_seconds`. Si le service propose un signal,
`signal_operation_id` désigne son identifiant dans ce même contrat. Une
déclaration ou une liaison invalide interrompt la lecture.

Si l'export contient déjà son identité ou si un
[complément](./openapi-overlay.md) la fournit, omettre `--service`. Avec
`--openapi-overlay <overlay.json>`, l'export et le complément sont en JSON. Les
pièces sont relatives au dossier du complément. Les budgets `--max-input-bytes`
et `--max-input-depth` sont ceux du compilateur.

Les états `planned` et `implemented` suivent la lecture stricte. L'état
`reference` suit la lecture tolérante. Son bilan s'affiche sur la sortie
d'erreur. Dans le contrat, la preuve du service dont le `locator` commence par
`x-atelier-reading ` porte le bilan JSON et son tableau `excluded` avec
`operation`, `at` et `reason`. La source conserve son empreinte brute et son nom
adapté aux caractères admis dans `snapshot_uri`. La commande publie le contrat
complet en une fois. Le dossier de sortie doit exister. Seul un contrat valide
du même service peut être remplacé.

Pour un statut qui déclare plusieurs médias dans `content`, les deux modes
gardent une seule réponse. Son tableau `bodies` contient le média, le modèle,
l'enveloppe et la preuve de chaque variante, triés par média. Un média seul
garde la propriété `body`. Le rapport du client Angular ou React signale par
opération les variantes qu'il ne sait pas générer.

## Lire dans un produit

L'import refuse un export dont une description manque ou dont un schéma est
écrit en ligne. C'est voulu pour un contrat cible. Pour prendre la mesure d'un
service existant, ajouter `--openapi-reading tolerant` :

```sh
bun run compile:backend-contract --target-root <racine absolue> --adapter openapi --openapi-reading tolerant --definition descriptions/openapi.json --out descriptions/contrat-reference.json --dry-run
```

Relire le plan, puis remplacer `--dry-run` par `--apply <plan_id>` en gardant
l'option. En API, transmettre `openApiReading: 'tolerant'` aux deux étapes.

L'option n'est admise qu'au statut `reference`. Un document `planned` ou
`implemented` est refusé avec elle. Sans elle, rien ne change.

## Ce que fait la lecture

L'export n'est jamais modifié. L'atelier en prépare une copie en mémoire, la
compile avec l'import habituel, puis complète le contrat.

- **Description absente, vide ou blanche.** Elle devient
  `Sans description dans la source : <nom>`. Pour une opération, le `summary` de
  la source est repris s'il existe.
- **Schéma écrit en ligne.** Il devient un modèle, nommé d'après la méthode, le
  chemin et le statut, par exemple `get-stations-200`. Un corps donne
  `post-stations-request`, un champ `station-place`, un élément de liste
  `station-points-item`, une valeur de carte `…-value`. Une réponse partagée
  donne un seul modèle, `response-<nom>`. Pour une même réponse, les médias
  partagent le modèle si leurs schémas en ligne sont identiques. S'ils diffèrent,
  le nom du modèle inclut le média. Sa preuve cite sa vraie place dans la
  source. Ajouter une route ne renomme aucun modèle, sauf si les deux chemins se
  réduisent au même nom, comme `/a/{b}` et `/a/b`. Une empreinte les départage
  alors et le plan le signale.
- **Carte typée** (`additionalProperties` avec un schéma). Elle est gardée,
  seule ou à côté de champs déclarés.
- **Réponse à deux issues.** Voir [plus bas](#la-réponse-à-deux-issues).
- **Identifiant d'opération absent.** Il est tiré de la méthode et du chemin.
- **Référence simple vers un modèle qui admet la valeur nulle.** Le champ
  devient nullable. L'import habituel l'oublie et reste plus strict que la
  source.
- **Champ de réponse dont le type ne se représente pas.** Il est laissé de côté
  et le plan donne sa place, sous `unread-field`. Voir
  [plus bas](#un-champ-de-réponse-illisible).
- **Version qui n'est pas de la forme `1.2.3`.** Le contrat porte `0.0.0`.
- **En-têtes et liens d'une réponse.** Ils ne changent ni l'appel ni le corps lu.
  Le plan les cite parmi les mots-clés ignorés, sous `headers` et `links`.

## Ce qui n'est pas représenté

Une perte qui **élargit** ce que l'application accepte est annoncée au plan. Une
perte qui le **restreint** exclut l'opération : l'application refuserait une
réponse valide.

Une opération exclue est nommée avec sa place et la raison du premier défaut
trouvé. Les autres opérations restent. Les causes sont notamment : une réponse
ou une donnée envoyée écrite en union, sauf la réponse à deux issues d'une
connexion, en `allOf` ou sans type, un
statut non exact comme `default`, aucune réponse de succès,
un corps multipart qui n'est pas plat, un nom que le
contrat n'admet pas, un accès à plusieurs choix, une adresse propre à
l'opération ou au chemin, une méthode comme `TRACE`, deux noms qui se réduisent
au même identifiant.

La valeur nulle est aussi une cause quand le contrat ne sait pas la dire : dans
un élément de liste, une valeur de carte ou la réponse entière. Dans une
requête, l'application ne l'enverra simplement pas : le plan le note sans
exclure. Un formulaire `multipart/form-data` ne sait pas non plus la porter : un
champ laissé vide n'est pas envoyé, et c'est au service de dire s'il garde alors
l'ancienne valeur. En OpenAPI 3.0, un champ `writeOnly` obligatoire exclut
l'opération dont une réponse le contient.

Si aucune opération n'est lisible, la commande s'arrête et donne les raisons les
plus fréquentes. Un défaut du document entier, par exemple aucune adresse de
serveur, reste un refus.

## Un champ de réponse illisible

Un champ sans type, à deux types, en union ou en `allOf` ne se représente pas au
contrat. L'opération reste lisible sans lui : l'application ignore ce champ
quand le service l'envoie, et aucune page ne peut l'afficher. La règle vaut
aussi pour une liste, une carte ou un modèle cité qui ne contient rien de
lisible.

Elle ne s'applique pas, et l'opération est exclue, dans ces cas :

- l'application **envoie** ce champ : une requête incomplète serait trompeuse ;
- il ne reste aucun champ lisible dans la réponse ;
- le champ est à côté d'une carte typée : il passerait pour une de ses valeurs ;
- la réponse a deux issues : ses champs servent à les reconnaître.

Pour afficher un tel champ, son type doit être décrit par le service.

Une lecture et une commande ignorent tout champ que le contrat ne déclare pas,
dans un succès comme dans un refus. Un champ déclaré et absent, ou d'un autre
type, reste une réponse invalide. Une commande publiée avant cette règle refuse
encore un champ en plus, jusqu'à sa prochaine génération.

## La réponse à deux issues

Une connexion répond parfois par une session ou par une demande de code. OpenAPI
l'écrit `anyOf` ou `oneOf` de deux objets. Les deux lectures, stricte et
tolérante, l'admettent à ces conditions :

- l'opération est publique, en `POST`, `PUT` ou `PATCH`, avec un corps, et
  l'union est le corps d'un succès ;
- l'union compte exactement deux objets sans clé libre. Ce qui n'appartient qu'à
  une issue peut porter une carte typée ;
- chaque issue a une clé obligatoire et non nulle que l'autre n'a pas, ou bien
  une clé commune y porte deux constantes différentes. La différence peut se
  trouver sous un objet commun obligatoire ;
- un champ commun garde le même type et les mêmes bornes.

Le contrat reçoit le modèle du fil et les deux modèles d'issue. Dans le premier,
les champs communs obligatoires le restent et les autres deviennent facultatifs.
Sa preuve cite les deux branches de l'union. La lecture stricte demande que
l'union et ses deux objets soient des composants nommés. La lecture tolérante
nomme les schémas en ligne, par exemple `post-entrer-200-1`.

Seul le [défi avant ouverture de session](./external-application-creation.md)
lit cette réponse. Une page, une lecture ou une commande ordinaire est refusée à
la conception, et le client du produit nomme l'opération parmi ses refus.

## Lire le plan

Tout est sous `reading`, qui entre dans le `plan_id`. La sortie d'erreur en
rappelle les nombres.

| Clé                | Contenu                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| `operations`       | Opérations déclarées, compilées et exclues.                                                             |
| `excluded`         | Pour chacune : `operation`, `at` (place) et `reason`.                                                   |
| `rules`            | Pour chaque règle, les places où elle a servi.                                                          |
| `ignored_keywords` | Pour chaque mot-clé que le contrat ne porte pas, ses places.                                            |
| `unused_models`    | Composants qu'aucune opération compilée n'atteint. Ils sont absents du contrat.                         |
| `access`           | Opérations dont l'accès n'est pas décrit. `undescribed_with_401` : la source annonce pourtant un refus. |

Les règles sont `missing-description`, `inline-model`, `name-collision`,
`typed-map`, `unread-field`, `derived-operation-id`, `null-through-reference`,
`null-not-sent`, `null-wider` (le contrat admet la valeur nulle et la source la
refuse), `unusable-version` et `webhook` (appel entrant, absent du contrat).
Elles et les mots-clés ignorés ne citent que ce que le contrat atteint.

Une opération dont l'accès n'est pas décrit est projetée **publique**. Le plan
le dit, il ne le corrige pas.

`format: email` est gardé sur un champ que l'application envoie : la saisie et
sa vérification en dépendent. Une action qui envoie ce champ déclare alors la
validation `format`. Un modèle employé aussi par une réponse y porte la même
exigence. Un contrat déjà écrit ne change qu'à son prochain import.

Parmi les mots-clés souvent ignorés : `format` autre que `date`, `date-time`,
`uuid`, `binary` et cette adresse envoyée, `const` hors d'une réponse à deux
issues, `uniqueItems`, `additionalProperties: false`, une énumération sur un
paramètre, un modèle ou un élément de liste, les bornes d'un élément de liste,
`style` et `explode` d'un paramètre. Les annotations et les extensions `x-` ne
sont pas des pertes et ne sont pas listées.

## Avec un complément

L'[Overlay](./openapi-overlay.md) s'applique avant la lecture. Avec cette
option, il peut s'arrêter aux étapes 1 et 2, sans réponse à compléter. Il peut
aussi compléter un modèle dont les champs n'ont pas de description, et il suit
la valeur nulle à travers une référence. Une réponse complétée dont l'opération
est exclue est refusée, avec la raison.

## Adopter la référence

Le contrat garde les nombres de sa lecture dans la preuve de son service.
`--adopt-reference` les rappelle, sous `basis_reading` et sur la sortie
d'erreur, et ils entrent dans le `plan_id`. Les relire avant d'en faire une
cible.

## Comment c'est vérifié

Les règles communes à l'import et à la mesure des contrats publics vivent dans
`adapters/openapi-reading.mjs`. `tools/public-contracts/readings.json`
verrouille la lecture de GitHub et de Stripe : nombre d'opérations compilées,
nombre d'exclusions par raison, empreinte de la liste complète. Les tests le
vérifient sans réseau sur une version réduite des documents, sans textes ni
exemples. La CI vérifie que cette version correspond aux documents épinglés et
que la lecture des originaux donne le même résultat.

Après un changement voulu, relire l'écart puis réécrire les deux fichiers :

```sh
node tools/public-contracts/reading.mjs --cache <dossier hors du dépôt>
```
