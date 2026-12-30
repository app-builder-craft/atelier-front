# Compléter un export OpenAPI sans le modifier

Dans un produit extérieur, garder le JSON du service dans
`descriptions/openapi.json`. Préparer **un** document
[Overlay 1.0.0](https://spec.openapis.org/overlay/v1.0.0.html) et les pièces qui
justifient ses ajouts dans le même espace. Le contrat obtenu reste une référence
observationnelle. Il ne donne aucun droit.

```sh
bun run compile:backend-contract --target-root <racine absolue> --adapter openapi --definition descriptions/openapi.json --openapi-overlay descriptions/openapi.overlay.json --out descriptions/contrat-reference.json --dry-run
```

Relire le plan et remplacer `--dry-run` par `--apply <plan_id>` sans changer les
entrées. En API, transmettre `openApiOverlayPath` aux deux étapes. Le reçu JSON
reprend le plan public, avec `source_sha256` pour les octets de la définition,
`overlay.overlay_sha256` pour ceux du complément et `overlay.result_sha256` pour
le document enrichi en mémoire. `output_sha256` concerne le contrat publié. La
source reste l’instantané du brut. Les ajouts sont attribués séparément dans
`overlay.changes`, par cible, clés ajoutées et empreintes des pièces. Un chemin
vers un élément créé par le complément, par exemple le champ d’un nouveau
composant, se résout dans le **document enrichi**. Le brut seul ne contient pas
cet élément. Le rang dans le reçu identifie l’action et `evidence_sha256`
identifie sa pièce justificative. Conserver le reçu avec les entrées et
contrôler les faits avant toute utilisation. Sans complément, le parcours et la
sortie historiques sont conservés. Si l’export lui-même est imparfait, ajouter
la [lecture tolérante](./openapi-lecture-tolerante.md).

## Préparer les actions

Donner à `overlay` la valeur `1.0.0`, à `info` un titre `title` et une version
`version` non vides, et à `x-atelier-source-sha256` le SHA-256 hexadécimal
minuscule du brut. La liste `actions` suit cet ordre.

1. Sur `$`, ajouter seulement `x-atelier-contract`. Donner les trois
   identifiants `contract_id`, `service_id` et `source_id` en minuscules avec
   tirets, puis `lifecycle` égal à `reference` et `authority` égal à
   `observational`. Tout autre niveau est refusé.
2. Sur chaque objet serveur, dans l’ordre initial à partir de `$['servers'][0]`,
   ajouter seulement `x-atelier-environment` avec un identifiant unique. La
   pièce donne l’URL exacte du serveur avant tri.
3. Compléter une réponse JSON de succès. Sur un champ de son modèle local
   exclusif, ajouter une seule contrainte absente. Pour du texte, utiliser
   `minLength` ou `maxLength` avec une longueur entière positive ou nulle. Pour
   un entier, utiliser `minimum` ou `maximum` avec un entier sûr. Par exemple,
   cibler `$['components']['schemas']['Reading']['properties']['unit']` avec un
   `update` égal à `{"minLength":1}`. Écarter les cas ambigus, notamment un
   modèle partagé, un champ constant ou une énumération.

En OpenAPI 3.1 avec le dialecte de base ou JSON Schema 2020-12, si le schéma du
média contient uniquement `{"type":"object"}`, remplacer l’étape 3 par deux
actions. Ajouter d’abord un modèle objet neuf sous `$['components']['schemas']`.
Donner `type` égal à `object`, une description, `additionalProperties` égal à
`false`, des propriétés scalaires décrites (`string`, `integer`, `number`,
`boolean`), nullables ou non, et éventuellement une liste `required` non vide
sans doublon. Ajouter ensuite uniquement le lien `$ref` local sur le schéma du
média, en conservant son type objet. Le
[voisinage du lien](https://json-schema.org/draft/2020-12/json-schema-core#section-8.2.3.1)
est contrôlé sur ce schéma seul. Les unions et les références ambiguës sont
refusées. Aucun autre consommateur du nouveau modèle n’est autorisé.

Chaque action contient exactement `target`, `update` objet et les deux
extensions de preuve ci-dessous. Seuls les
[chemins normalisés de la RFC 9535](https://www.rfc-editor.org/rfc/rfc9535.html#section-2.7)
construits depuis les emplacements admis du brut sont reconnus. Un nom est entre
apostrophes et crochets, un indice est décimal non négatif. Une cible doit
correspondre à un objet unique, demeuré intact. Ni filtre, ni suppression, ni
modification de tableau existant, ni remplacement même identique. Le lecteur
accepte uniquement des fichiers JSON locaux distincts, sans lien, sans clé
dupliquée, sans héritage ni résolution distante.

Le brut est lu selon la place de chaque clé. Un nom choisi par son auteur
(champ, modèle, réponse, exemple, type de média) et une donnée (`example`,
`examples`, `default`, `enum`, `const`, `x-*`) ne sont jamais pris pour un
mot-clé. Le `$ref` d’une donnée ne compte pas comme une référence. À la place
d’un mot-clé, `$id`, `$anchor`, `$dynamicAnchor`, `$dynamicRef`,
`$recursiveRef`, `$schema`, `operationRef`, `externalValue` et `mapping` sont
refusés, car ils déplacent ou cachent une référence. `constructor` et
`prototype` n’y sont pas admis non plus. Seul `__proto__` est refusé partout,
même comme nom : l’écrire dans un objet change son prototype au lieu d’ajouter
une clé.

## Justifier chaque précision

- `x-atelier-provenance` contient `snapshot_uri`, chemin relatif d’une pièce
  JSON propre à l’action, et `sha256`, empreinte de ses octets.
- `x-atelier-niveau-verifie` correspond au `level` de la pièce. Celle-ci donne
  aussi `revision` (commit complet, 40 chiffres hexadécimaux minuscules),
  `source_sha256`, `target` et `update_sha256` de la valeur de `update`.
- `declared` est réservé aux étapes 1 et 2. Ajouter `declaration` pour
  identifier la déclaration du produit et, pour un serveur, `server_url`.
- Pour la réponse, décrire le fait précis dans `fact`. Avec `read`, ajouter
  `repository`, `file` et `lines` (première et dernière ligne incluses). Avec
  `observed`, la pièce est un reçu expurgé avec `scenario` et `date` UTC au
  format ISO avec millisecondes et suffixe Z. Avec `corroborated`, fournir les
  deux groupes pour le même fait et la même révision. La validation des liens ne
  remplace pas la vérification humaine des pièces.

Pour les empreintes du résultat et de la valeur ajoutée, sérialiser en JSON
compact UTF-8 sans saut de ligne, récursivement par ordre des unités UTF-16 des
clés, sans normalisation Unicode. Conserver l’ordre des listes et l’écriture
JSON JavaScript des scalaires. L’empreinte d’un fichier porte toujours sur ses
octets tels quels.

Les options `--max-input-bytes` et `--max-input-depth` règlent les budgets. Le
premier borne le cumul des fichiers du produit, la taille cumulée des états
intermédiaires, les visites par arbre et le nombre d’actions (128 octets de
budget par action). Le second borne la profondeur. Les valeurs effectives sont
dans `overlay.profile`. En cas de changement, relire un nouveau plan.

## Périmètre des contraintes

La vérification suit la réponse visée, du schéma du média au modèle et à **tous
ses champs directs**. Elle s’arrête aux références des champs voisins, sans
vérifier si le modèle désigné admet déjà la valeur nulle. Les modèles étrangers
gardent la projection habituelle, même si elle ignore une contrainte. Sans
option, le parcours reste inchangé.

Dans ce périmètre, un mot-clé n’est admis que s’il n’a aucun effet sur la
validation de la réponse, ou si le parcours sans complément le projette sans
perte. La liste ci-dessous est fermée. La valeur nulle fait exception dans trois
cas, où le contrat reste celui du parcours sans complément :

- `nullable` vrai dans un document OpenAPI 3.1. Cette version a retiré le
  mot-clé, mais l’atelier l’honore : le contrat admet la valeur nulle.
- `oneOf` entre une référence et `null`, quand le modèle désigné admet déjà la
  valeur nulle. Un validateur strict la refuse, car les deux branches
  correspondent. Le contrat l’admet.
- Une référence simple vers un modèle qui admet la valeur nulle. Le contrat rend
  le champ non nullable, donc plus strict que le schéma. Écrire une union avec
  `null` pour l’admettre, ou utiliser la lecture tolérante, qui le corrige.

Les mots-clés admis sont les suivants.

- Le schéma du média qui désigne un modèle existant contient seulement `$ref`.
  Un autre mot-clé au même niveau entraîne un refus. Dans la variante en ligne,
  le seul voisin du nouveau lien reste `type` égal à `object`.
- Un modèle objet accepte `type`, `description`, `properties`, `required` et
  `additionalProperties` absent ou faux. Il ne peut pas être nullable, car la
  projection perdrait cette valeur. Le mode en ligne impose en plus la forme
  complète décrite plus haut, dont la fermeture explicite. Chaque nom requis
  doit être déclaré une seule fois dans la liste. Le contrôle compare la liste
  des champs et, pour chacun, type, présence obligatoire, nullabilité, valeurs
  admises et contraintes.
- Sur le modèle existant, chaque champ a une description. Son `type` est
  `string`, `integer`, `number`, `boolean`, `array` ou `null`. Une référence
  locale peut remplacer le type. Les chaînes admettent `minLength`, `maxLength`,
  `pattern` non vide et les formats `date`, `date-time` et `uuid`, projetés en
  types. Le format `binary` est refusé, car le contrat ne l’admet pas dans une
  réponse JSON. Les entiers et nombres admettent `minimum` et `maximum`.
- Un tableau porte `items`, `minItems` et `maxItems`. Ses éléments sont des
  scalaires, avec les mêmes formats, des références locales ou des tableaux. Ils
  n’admettent ni borne, ni énumération, ni valeur nulle. Les longueurs et
  tailles sont des entiers sûrs positifs ou nuls.
- Une liste à un seul type non nul vaut ce type. La nullabilité d’un champ
  s’écrit `nullable` vrai, une liste d’un type et de `null`, ou `anyOf` ou
  `oneOf` à deux branches dont une nulle. À type égal, ces écritures donnent le
  même contrat. Pour une référence, seule l’union est admise. À côté d’une union
  ou du type `null` seul, n’ajouter que les annotations standard, sans borne,
  `$comment` ni `x-*`, que le parcours commun ne sait pas y projeter.
- Une liste `enum` est admise sur un scalaire si elle contient une valeur non
  nulle. Sur un champ nullable écrit sans union, elle doit aussi contenir
  `null`. Sinon, le schéma refuse la valeur nulle et le contrat l’admettrait.
- Le champ enrichi exclut `enum`, `pattern` et les unions. Pour un champ
  nullable, utiliser la liste de types ou `nullable`. Les ajouts restent limités
  aux quatre bornes de l’étape 3.
- Les annotations `title`, `default`, `example`, `examples`, `deprecated`,
  `readOnly`, `$comment` et `x-*` sont admises sur le modèle, ses champs et
  leurs éléments. Elles ne figurent pas dans le contrat. `writeOnly` est refusé.
  En OpenAPI 3.0, il dispense la réponse d’un champ requis, alors que la
  projection le garde obligatoire.
- Un champ du nouveau composant en ligne se limite à un type scalaire, une
  description, la nullabilité et les annotations.
- Par exemple, `minProperties`, `maxProperties`, `const`, `multipleOf`, `allOf`,
  les bornes exclusives et les unions de plusieurs types non nuls sont refusés.

Les diagnostics du complément indiquent le rang de l’action à partir de 1. Un
refus du parcours commun, par exemple un motif invalide, garde son propre
message, sans ce rang. Pour un défaut dans un modèle, `field 2` ou
`component field 2` désigne la deuxième entrée de `properties`, et `schema 3` la
troisième entrée de `components.schemas`. Les noms entiers, comme `404`,
comptent en premier, par ordre croissant. Une clé inconnue est signalée sans
reproduire son nom, celui du champ, ni le contenu de la pièce.

Le refus d’une clé réservée donne sa cause et sa place, par exemple
`unsafe keyword $id at components schema 3 field 2`. Les noms sont remplacés par
leur rang. `item` compte les éléments d’une liste, et `entry` les clés d’une
donnée ou un mot-clé inconnu.

Un fichier d’entrée absent, illisible ou plus grand que `--max-input-bytes` est
nommé par son chemin relatif au produit. Pour une pièce justificative absente,
le diagnostic indique le rang de l'action et le chemin cherché depuis le dossier
du complément.

## Reprendre une création interrompue

Un arrêt après création du lien physique et avant retrait du candidat peut
laisser deux noms pour le même fichier. La compilation refuse toute sortie à
liens multiples. Arrêter les écritures concurrentes et retrouver le plan de
**création** relu. Dans le répertoire de sortie, contrôler sans suivre de lien
symbolique les deux noms exacts, la sortie du plan et
`.<nom de sortie>.<plan_id de création>.candidate`.

Vérifier deux fichiers réguliers sur le même périphérique, le même inode,
exactement deux liens et, pour chacun, le SHA-256 égal à `output_sha256` du
plan. Seulement si ces vérifications établissent la paire et que les écritures
restent arrêtées, retirer **uniquement le nom du candidat** avec `unlink`.
Garder la sortie, refaire `--dry-run` puis relire le plan avant application. En
cas de doute, de lien tiers, de contenu différent ou de plan manquant, conserver
les deux noms pour examen. Ne jamais utiliser de motif générique.

## Comment vérifier les ajouts

Seul `openapi-overlay.test.mjs` importe `jsonpath-rfc9535` 1.3.0 en
développement. Le test `openapi-overlay-publication.test.mjs` vérifie son
absence dans le manifeste produit et la sortie. Le premier compare le nombre de
sélections, l’identité de l’objet et son chemin, y compris pour deux objets de
contenu identique. Les chemins de référence reprennent des `result_paths` de la
[suite JSONPath, révision 05f6cac](https://github.com/jsonpath-standard/jsonpath-compliance-test-suite/blob/05f6cac/cts.json)
(licence BSD-2 reproduite dans `fixtures/jsonpath-cts-LICENSE.txt`). Pour chaque
préfixe et pour le résultat final, des ajouts écrits à la main dans le témoin
donnent le document complet attendu.

Le test `targeted overlay example` adapte la première action de
[l’exemple ciblé du §4.5.2](https://spec.openapis.org/overlay/v1.0.0.html#targeted-overlay-example)
à un objet GET vide et à un chemin normalisé. Voici le résultat dérivé
localement pour cette seule action sur la primitive d’ajout.

```json
{
    "paths": {
        "/foo": { "get": { "description": "This is the new description" } }
    }
}
```

La spécification fournit les actions. Le profil de compilation continue à
refuser une modification de description sur une opération.
