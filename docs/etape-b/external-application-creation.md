# Contrats et protections des produits extérieurs

Référence technique. Pour construire, suis le [parcours correspondant à la demande](../../LLM_APP_BUILDER.md).

## Entrées et sorties

L’atelier fournit les outils et les schémas. Le produit possède son installation,
ses sources et sa configuration. Sa racine physique est extérieure à l’atelier.
Les commandes lisent les chemins déclarés depuis cette racine et refusent
traversées, liens et collisions avec les fichiers réservés.

- `prepare:application-workspace` scelle l’espace dans
  `.atelier/application-workspace.json`. Un marqueur seul ne suffit pas,
  les fichiers inventoriés doivent correspondre. Le produit peut ensuite avoir
  son propre dépôt Git.
- Chaque application choisit Angular ou React et possède une coque
  `apps/<app>`, un socle généré `libs/<app>-socle` et une interface dont les
  sources libres sont sous `libs/<app>-interface/src`.
- La conception extérieure 1.4 référence les [textes](./langues-du-produit.md),
  la [charte et le protocole](./sources-communes-et-charte.md). Les contrats
  cibles portent `id`, `role: target` et `snapshot_uri`. L’outil calcule leur
  empreinte et refuse un `sha256` dans `backend_contracts[]`. Les pièces de
  `sources[]` gardent leur empreinte explicite.
- `--dry-run` laisse les destinations intactes. Pour enchaîner deux simulations
  de contrat sans publier, conserve des [aperçus vérifiés](../agents/module.md#2-référence).

Le plan affiche `mode`, son identifiant et les empreintes de source et de
sortie. En extérieur, il indique aussi `workspace_id` et `context_sha256`.
L'empreinte lie l'identité physique, la propriété, les outils/schémas et la
fermeture des entrées ; le même contenu dans un autre espace ne réutilise pas ce
plan. Une modification après preview exige un nouveau plan. Les identités
physiques restent dans le contexte privé, pas dans le contrat canonique publié.

La compilation emploie les fichiers exécutables réellement installés dans le
produit, appelés par Node absolu ; aucun `bunx`/`npx` ne télécharge un manque.
Le résultat `created` exige compilation native, build production, lint zéro
warning, tests et revérification de l'arbre. Le résultat ne certifie aucune
session, règle métier, API vivante, exploitation ou protection GitHub.

## Ownership et reprise

Le candidat d'app est sous `apps/.<app>.external-candidate-<plan_id>/`. Un
candidat partiel connu est complété sans supprimer de fichier. Un candidat ou
une sortie contenant un fichier étranger est conservé et refusé. Un échec après
publication remet seulement un arbre encore exact en candidat ; une dérive
empêche ce déplacement.

Une interruption peut laisser le verrou. La reprise utilise la récupération
existante de `generation-transaction.mjs` et revérifie le même plan. Elle ne
déplace pas le workspace, les entrées ou une autre app. Modifier une entrée, un
outil, le verrou ou une configuration périme le plan ; aucune option force. Un
commentaire dans l'outil ne retire pas la propriété du produit : un nouveau plan
vérifie son snapshot intact, sans réécrire les fichiers selon un renderer plus
récent. Aucune migration ou adoption silencieuse n'est autorisée.

Une publication dans une application existante utilise deux autres
répertoires de travail : le candidat
`apps/.<app>.publication-candidate-<plan_id>/` et l'arbre mis de côté
`apps/.<app>.previous-candidate-<plan_id>/`. Sa reprise est propre à
`application-publication.mjs` ; elle n'utilise pas le journal de
`generation-transaction.mjs`. Tant que l'un de ces répertoires existe, toute
autre commande extérieure sur le produit est refusée
(`interrupted publication pending for app <app>; recover it first`). Seules
passent la reprise explicite, qui prend le verrou de l'application, et la
publication relue de cette même application, qui reprend d'abord. La reprise
annule l'état interrompu s'il est exact ; sinon elle le refuse comme ambigu et
laisse tout en place pour une inspection locale.

Marche à suivre quand une commande répond `interrupted publication pending` :

1. Lancer la reprise, sans plan :

    ```sh
    bun run recover:application-publication --target-root /chemin/absolu/produit --app <app>
    ```

    Le résultat est `recovered` (état relu rétabli) ou `nothing-to-recover`. Si
    une autre commande tient le verrou de l'application, attendre sa fin et
    relancer.

2. Si la reprise répond `ambiguous interrupted publication`, rien n'a été
   déplacé. La commande nomme le premier écart, en chemin relatif au produit,
   par exemple
   `Écart : "apps/<app>/src/app/generated/etranger.ts" (fichier absent du manifeste de cet arbre).`
   Le cas le plus courant suit un `publication rollback refused` : un fichier a
   été ajouté ou modifié dans l'application pendant les contrôles. Le critère
   est le manifeste `.atelier/app-manifest.json` de l'arbre nommé, pas le Git du
   produit, où toute la publication apparaît comme changement. Retirer ou
   rétablir le fichier nommé, puis relancer la reprise ; recommencer tant qu'un
   écart est nommé. L'arbre redevient exact selon son propre manifeste et l'état
   relu est rétabli. Plusieurs sauvegardes ou candidats pour la même application
   sont toujours refusés : la reprise ne choisit pas entre eux.

3. Un candidat partiel, interrompu pendant sa mise en place, n'est retiré que
   par la publication relue du même plan : relancer la même commande avec le
   même `plan_id`. Une publication en cours sur une autre application rend ce
   cas transitoirement ambigu ; relancer après elle.

4. Ne jamais supprimer à la main un répertoire de travail sans avoir compris son
   état : l'un d'eux peut contenir le seul exemplaire de l'application relue.

Une création de coque (`create-app`) interrompue après sa publication ne
laisse aucun répertoire de travail : l'application est en place mais ses
contrôles natifs peuvent ne pas avoir fini. Relancer le même
`create-app --expect-plan <plan_id>` les termine. Cette fenêtre est une limite
connue de l'inventaire scellé.

## Inspecter les projections structurelles

L’inspection lit une sélection explicite et des projections locales déjà
assainies. Elle ne contacte aucun service et ne compile aucun contrat. La
capacité générique fonctionne avec des données fictives indépendantes ; une
acquisition propre à un projet garde ses prérequis et son autorisation séparés.

```sh
node tools/inspect-runtime-observations.mjs --target-root /chemin/absolu/produit --selection descriptions/inspection.selection.json
```

Cet exemple exige une revue et une admission avant exécution. Le produit doit
porter un marqueur d’espace cohérent et les fichiers possédés doivent encore
correspondre à son inventaire. La racine absolue et physique reste extérieure à
l’atelier, hors ancêtres Git ; son propre Git est admis. L’inspection n’adopte
ni ne modifie le produit. Les chemins techniques, traversées, liens et fichiers
spéciaux sont refusés. Aucune installation, recherche de secours, écriture ou
option de publication n’est proposée.

Le schéma `observation-evidence.schema.json` distingue trois documents fermés :

- `observation-selection` : sources par id, chemin relatif et SHA-256 ; faits
  par id, source, opération, cas, JSON Pointer et forme attendue ;
- `observation-projection` : origine `fixture` ou `declared-observation`, date
  UTC déclarée, alias de contexte, opérations avec méthode et chemin relatif,
  cas avec statut HTTP, catégorie de contenu et forme structurelle ;
- `observation-inventory` : empreinte de sélection, identité du workspace,
  sources relues, faits résolus et inconnues explicites. La qualification vaut
  uniquement `structural-only` et `network_verified` vaut toujours `false`.

Les formes sont `absent`, `null`, `scalar` (type JSON), `object` (liste de
champs nommés et de formes) ou `array` (longueur et formes des éléments). Ce ne
sont pas les valeurs des réponses. URL d’origine, query, headers, cookies, corps
brut, texte libre de réponse et statut `verified-live` ne font pas partie du
contrat. Un nom de champ ou alias doit déjà être assaini : l’outil n’est pas un
anonymiseur et ne garantit pas l’absence universelle de secrets dans un nom
admis. L’origine et la date restent des déclarations, pas une authentification.

Un fait est accepté seulement si le hash correspond aux octets lus, le pointeur
résout un nœud propre, son opération et son cas correspondent et la forme est
exactement égale à l’assertion. JSON Pointer suit RFC 6901 : `~1` puis `~0`,
indices canoniques sans zéro initial, aucune normalisation Unicode, référence
absente refusée. Les faits sélectionnent une forme sous
`/operations/N/cases/N/shape`, puis éventuellement `items/N` ou
`fields/N/shape`. Une absence déclarée est un nœud `absent` ; un pointeur
inexistant n’en est jamais une preuve.

Les cas restent séparés. `null` laisse le type non nul inconnu, un tableau vide
laisse le type d’élément inconnu, `absent` ne prouve pas un champ optionnel.
Permissions, champs requis, exhaustivité, authenticité réseau et fenêtre de
validité ne sont pas établis par l’inspection. Réécrire de façon cohérente une
fiction et sa sélection peut rester indétectable ; aucun reçu de réseau vivant
n’est produit.

Les [budgets de ressources](../adr/0116-aucune-limite-de-taille.md)
s’appliquent aussi aux observations.

Le préfiltre de ressources admet le flux à doubles guillemets d’un document JSON
et refuse les constructions YAML par indentation, tags ou alias. Le parseur
structuré existant conserve la responsabilité de la syntaxe et des clés uniques.
Les plafonds de fichier sont contrôlés avant lecture ; la lecture sur
descripteur ne dépasse jamais le plafond plus un octet de détection. Les
identités physiques et les métadonnées du fichier sont confrontées avant et
après. Les plafonds ne sont pas des valeurs métier.

stdout reçoit uniquement l’inventaire complet et canonique après réussite. Un
refus ne publie aucun inventaire partiel ; stderr reçoit un code fixe `OBS_*`,
sans reprendre les détails du parseur.

## Réponses observées : modèles candidats R1

`compileRuntimeObservationModels({ targetRoot, mappingPath })`, exporté par
`adapters/runtime-observation-adapter.mjs`, réutilise l'inspecteur structurel et
les projections de requêtes OpenAPI. Il retourne un
`observation-model-candidate` **reference / structural-only**, avec
`network_verified:false`. Il ne publie pas un contrat backend complet.

Le mapping est une `observation-model-selection` version 1.1.0, dans le schéma
`observation-evidence.schema.json`. Il référence, par chemins relatifs et
SHA-256, une sélection d'observations v1, un sous-ensemble OpenAPI et un
complément `observation-model-annotations` v1.1. Ce complément contient les
modèles déclarés, avec required/nullable explicites pour chaque champ, et les
références privées de provenance. Le fragment source est lu sous borne,
empreinte et lignes contrôlées, sans interprétation du langage. Ces références
établissent une identité de déclaration, pas sa véracité ni une authenticité
réseau.

L'adaptateur vérifie les formes observées contre ces déclarations : présence,
nullabilité, types et items. Un null ou tableau vide sans complément n'est pas
compilable. Les cas sont liés par méthode, chemin d'opération, identifiant,
statut et média ; le base-path est explicite et distinct d'une origine privée.
Chaque modèle/champ conserve ses preuves déclarées et les observations
effectivement disponibles. Les seuls modèles atteignables sont sélectionnés ;
une dépendance absente ou cyclique et un conflit refusent la compilation
entière.

Sous-ensemble R1 : types primitifs string/integer/number/boolean, objets et
tableaux via modèles déclarés, requêtes OpenAPI à composants locaux simples. Les
descriptions de sortie sont fixes ; ni examples/default, enum ou pattern des
requêtes, ni servers, métadonnées privées ou contenu capturé ne sont recopiés.
Une contrainte non supportée est refusée, jamais supprimée silencieusement. La
nouvelle voie exige une déclaration explicite de sécurité : une absence de
security ne devient pas un accès public. Les requirements explicitement vides
restent publics ; l'application effective des permissions reste inconnue. Les
conventions historiques du compilateur OpenAPI complet restent inchangées.

Tous les fichiers de données passent par les bornes de l'inspecteur avant
parsing, les chemins physiques et les pointeurs propres RFC6901. Les diagnostics
sont des codes `OBS_*` sans valeurs de source. Aucun échantillon ne prouve
qu’un service fonctionne en conditions réelles.

Les tables à clés dynamiques sont hors du sous-ensemble R1. Leur nature doit
être fournie par la source complémentaire ; les noms aperçus dans un échantillon
ne deviennent pas des propriétés fixes. Une déclaration map/additionalProperties
est refusée par R1 et exige un raccord ultérieur expressément revu.

La nouvelle voie refuse aussi les contraintes OpenAPI non représentées (par
exemple format email, exclusiveMinimum), incompatibles avec le type ou
contradictoires. Les formats date/date-time/uuid/binary restent projetés par la
primitive native. Ce refus de perte s'applique à R1 ; il ne modifie pas le
comportement historique du compilateur complet.

## R2 — contrat depuis des observations et compléments sourcés

L'adaptateur `runtime-observation` de `compile-backend-contract.mjs` reçoit une
sélection explicite `observed-backend-definition` 1.2.0, un `--target-root`
détenu par l'application et un `--private-root` physique, distinct et de
mode 0700. Il n'acquiert aucune réponse et n'appelle aucun service. La sélection
épingle les empreintes de l'OpenAPI privé, d'une liaison runtime, des témoins
structurels et des déclarations avec fragments de code. Chaque réponse
sélectionne exactement une opération, un statut, un cas et un pointeur de
structure.

Seules les opérations sélectionnées et leurs composants de requête et de sécurité
atteignables sont extraits. L’extrait conserve les pointeurs RFC 6901 et
l’empreinte de la source complète.

Publication en quatre plans distincts, recalculés sous le verrou existant :

1. `--snapshot openapi --out <snapshots.openapi> --dry-run`, puis
   `--apply <pin>` ;
2. même procédure pour `observations` ;
3. même procédure pour `declarations` ;
4. sans `--snapshot`, plan puis publication du contrat backend.

Le quatrième plan vérifie physiquement les trois capsules publiées. Leur absence
ou leur dérive bloque la compilation. Aucun répertoire partiellement publié
n'est déclaré consommable et aucune atomicité entre les quatre publications
n'est revendiquée. Les empreintes privées et leurs identités ferment le contexte
recalculé ; le plan public ne donne ni chemin privé ni origine. La publication
emploie les mêmes primitives de documents, sans écrasement d'un contenu
différent.

Le contrat backend 1.1 conserve le format 1.0. Une propriété `format: email` exige
un champ string ; le binding action-request doit porter la règle native email.
Un modèle object peut déclarer `additional_properties` avec un type canonique,
notamment array<string> pour une table dynamique. Les clés observées ne
deviennent pas des champs fixes. L'ouverture d'une requête OpenAPI n'est pas
transformée en fermeture : une absence de `additionalProperties` reste
explicitement ouverte. La primitive `null` représente null seul ; les
consommateurs action-request qui ne savent pas l'exploiter refusent au lieu de
produire unknown/json.

Les témoins version 1.2 donnent une couverture complète de leurs éléments, avec
les propriétés optionnelles observées et les tableaux vides explicites. Leurs
required/nullable/items viennent toujours des déclarations sourcées. La
vérification suit le témoin fini et borné, même avec un graphe de modèles
récursif. Une table dynamique garde les types de valeurs sans figer ses clés.

Le résultat est un contrat `reference`, avec sources au même statut, et une
qualification structurelle seulement. Une fixture ne prouve aucun réseau, un
complément ne qualifie pas toutes les branches et un hash n'interprète pas le
code. La compilation application-design reste distincte ; un backend reference
ne peut pas piloter une implémentation cible par promotion implicite. La
qualification vivante et la décision de cycle de vie restent des étapes relues.

## Adoption explicite d'un contrat de référence

Un contrat observé `reference` ne devient pas implicitement une cible de
`application-design`, même pour une conception en brouillon. L'option
`--adapter structured --adopt-reference` permet une déclaration distincte :
l'application prévoit de consommer le graphe exact d'une référence, au statut
`planned`. La déclaration ne prouve ni implémentation ni disponibilité.

La définition d'adoption est un `backend-contract-definition` 1.1 fermé à six
clés : `schema_version`, `kind`, `contract`, `source`, `basis`, `decision`.
`contract` déclare explicitement `id`, `title`, `version`, `description` et
`status: planned`. `source` contient seulement un identifiant distinct et
`authority: declared`. `basis` et `decision` contiennent chacun un
`snapshot_uri` relatif et un `sha256`. La base est un contrat canonique 1.0 ou
1.1, au statut `reference`, dont toutes les sources restent observationnelles.
La décision est un document source JSON non vide, versionné et épinglé ; son
contenu ne déclenche aucune approbation automatique. La définition déclarée et
la revue explicite du plan portent la décision d'adoption.

Le delta canonique est fermé : identité et version déclarées, statut `planned`
des entités, nouvelle source `manual / declared / planned`, preuves d'adoption
résolvant `/basis` et `/decision` dans la définition. Méthodes, routes, types,
nullabilité, maps typées, format email, permissions, réponses et alias runtime
restent ceux de la base. Toutes les sources et preuves observées sont conservées
; aucune ne devient `implemented` ou `verified-live`.

Les diagnostics `OBS_*` ne reprennent pas les valeurs de la source. Vérifie
les chemins et empreintes de la base, de la décision, de la définition et des
pièces. Si un fichier change, refais le plan. Voir les
[budgets d’entrée](../proprietaire/produit.md#protections-en-vigueur).

## Session et droits

Le protocole commun porte la projection et les opérations protégées.
Le producteur de session référence une page, son action backend, son statut de succès et le

modèle canonique exact. Les pointeurs RFC6901 désignent le jeton, le sujet, le
menu, les chemins permis et, si nécessaire, une source textuelle de permissions.
Un nom de champ, un rôle, un booléen `is_admin` ou un item de menu n’invente
aucune autorisation. Les opérations protégées déclarent leurs identités,
méthodes, chemins et schémas de sécurité ; la validation les confronte au
backend ciblé et vérifie leur couverture.

Les étapes ordonnées déclarent un prédicat `is-null` ou `is-true`, une page et
un producteur de complétion. Acquitter une étape ne modifie pas la valeur
serveur du résultat initial. L’effet `clear-and-reconnect` efface la session et
renvoie vers la reconnexion. Une condition de résultat booléenne peut être
requise avant cet effet. Le sujet peut être optionnel dans une réponse de
challenge ; établir la session exige néanmoins le sujet et un jeton valides. Les
champs d’étape sont requis dans ce sujet décodé. Une réponse 200 sans ces
valeurs n’établit aucune session. Cette forme conserve la connexion directe. La
commande qui ouvre une session directe ne juge que ce que la session lit : le
jeton, le sujet, les chemins, les droits, les étapes, et dans le menu le
libellé, le chemin et les enfants. Un autre champ, absent, en trop ou d’un autre
type, n’empêche pas d’entrer et n’est pas gardé. Son modèle publié le dit par
`response_reading: "session"`. Une commande de connexion déjà publiée prend
cette règle à sa prochaine publication par `generate:action-request`. Une
session sans étape obligatoire déclare une liste vide dans le protocole et dans
la conception, en 1.0.0 comme en 1.1.0. Un protocole mal formé est refusé avec
le nom de chaque champ fautif.

La coque dit une seule fois, sur la page de connexion, pourquoi la session s’est
fermée : session expirée après un 401, ou déconnexion que le service n’a pas
confirmée. Le texte est annoncé aux lecteurs d’écran (`role="status"`), vit en
mémoire et disparaît au rechargement ou à la connexion suivante. La déconnexion
ferme toujours la session du navigateur, au plus tard dix secondes après le
geste ; un échec du service est aussi signalé au journal de développement.

Dans le menu, le groupe qui contient la page courante est ouvert. Chaque groupe
est un bouton qui annonce son état (`aria-expanded`) et le montre par une
flèche.

### Pages que l’application possède seule

Le service décide des pages qu’une personne connectée peut ouvrir : il envoie
leurs chemins. Une page qu’il ne connaît pas (aide, mentions légales, mon
compte) se déclare dans la conception, par son `access` :

| `access`                                                                        | Ouverture                                                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `{ "mode": "public", "permissions": [] }`                                       | Avec ou sans session, même quand une étape obligatoire est en attente.                                 |
| `{ "mode": "authenticated", "permissions": [], "any_signed_in_user": true }`    | À toute personne connectée, une fois les étapes obligatoires passées.                                  |
| `{ "mode": "authenticated", "permissions": [] }`                                | Seulement si le service envoie le chemin de la page. Sinon, retour à l’accueil.                        |
| `{ "mode": "authenticated", "permissions": [], "path_from_page_id": "page_…" }` | Si le service envoie le chemin de la page nommée, par exemple la liste d’une fiche ou d’un formulaire. |

La page de connexion reste la seule page publique qu’une personne connectée ne
rouvre pas. `any_signed_in_user` est refusé sur une page dont une opération
exige une permission, sur une page d’étape et sans session. Une page publique
n’appelle que des opérations publiques. Le menu vient toujours du service : ces
pages s’atteignent par un lien, donc par une action `navigate` d’une autre page.

`path_from_page_id` sert aux formulaires et aux fiches que le menu ne montre
pas. La page nommée est protégée, à adresse fixe et de la même expérience. Les
permissions des deux pages sont exigées. Une page fille n’en porte pas une
autre, et l’accueil n’en est pas une.

### Cadre et connexion : le dessin est à l’application

L’en-tête, le menu, la déconnexion et la page de connexion par code sont des
fichiers de l’interface ([ADR 0118](../adr/0118-interface-libre.md)). La
création en pose un modèle correct ; l’application le redessine, et l’atelier ne
le réécrit jamais.

| Où                                                | À qui       | Quoi                                                             |
| ------------------------------------------------- | ----------- | ---------------------------------------------------------------- |
| `libs/<app>-socle/src/cadre/`                     | atelier     | moteur, sans aucun rendu                                         |
| `libs/<app>-interface/src/cadre/`                 | application | en-tête, menu, déconnexion, avis, contenu                        |
| `libs/<app>-interface/src/pages/<page connexion>` | application | formulaire, quand le protocole demande un code                   |
| `apps/<app>/src/app/`                             | atelier     | montage du cadre, écran de démarrage, écran « page non chargée » |

React lit `useFrame()` et `useSignIn()`, et étale les attributs rendus :
`<main {...frame.content}>`, `<button {...frame.menuButton}>`,
`<form {...signIn.form}>`, `<input {...signIn.fields.username} />`. Angular
injecte `ApplicationFrame`, appelle `injectSignIn()`, et pose les directives
`appFrameContent`, `appFrameMenuButton`, `appSignInTitle`, `appSignInForm` et
`appSignInField`. Le moteur garde alors le focus, Échap, les règles de chaque
champ et l’envoi. La page n’a ni saisie à lire, ni secret à effacer.

Un lien vers un endroit de la page affichée s’écrit avec `anchor`, dans les deux
piles : `href={frame.anchor('section')}`, `[href]="frame.anchor('section')"`. Le
document porte `<base href="/fr/">` : un fragment seul (`href="#section"`)
désigne donc l’accueil, recharge toute l’application et perd la saisie en cours.

Dans le menu, `item.current` se pose tel quel dans `aria-current` : `page` pour
la page affichée, `true` pour la page qui la contient. Une fiche garde ainsi
l’entrée de sa liste.

**Libre** : la place, l’ordre, les couleurs de la charte, le nombre de fichiers,
un groupe ouvert ou fermé au départ, et tout texte que l’application ajoute. La
déconnexion, l’apparence et les langues se rangent aussi dans un menu de compte
: un `<details>`, ou un bouton qui porte `aria-expanded`.

**Les noms essentiels viennent de la description** : la déconnexion, le bouton
et la navigation du menu, les champs et les boutons de la connexion, le lien
d’évitement. Pour un autre mot, le changer dans la conception (`logout_label`,
libellé du contrôle), puis lancer `extract:messages` et `update-app`. Un autre
mot écrit dans la page seule est refusé.

**Interdit** :

- ajouter une entrée au menu : il vient du service ; une page de l’application
  s’atteint par un lien de page ;
- retirer la déconnexion, l’avis de session (`notice`) ou l’accès au contenu
  (lien d’évitement et cible du contenu) ;
- dire une attente ou un refus par la couleur seule. `signingOut` est vrai tant
  que le service n’a pas répondu à la déconnexion : le montrer.

Un cadre qui ne se charge pas, ou qui lève une erreur, laisse la place à l’écran
scellé : réessayer, se déconnecter. Une page en erreur garde le cadre.

**Contrôler** : une fois l’application construite, la commande joue le cadre et
la connexion dans un navigateur, sans service réel.

```sh
bun run check:frame --target-root <racine> --app <app>
```

Le service est simulé d’après le contrat et le protocole de l’application. Les
noms attendus sont ceux de son catalogue, dans la langue source. Tout autre
dessin passe les mêmes essais. Un refus dit ce qu’une personne ne peut pas
faire, puis quoi écrire et où ; `--details` ajoute le motif technique. Une
erreur du code, une ressource étrangère ou un secret au journal ont leur propre
refus, avec l’écran où ils se produisent.

| Session            | Joué                                                                                  | Pas joué                                         |
| ------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Connexion par code | cadre, menu, connexion, code, refus, pannes, attente, langue, téléphone, page absente | rien                                             |
| Connexion directe  | cadre, menu, déconnexion, session expirée, langue, téléphone, page absente            | refus et panne de la connexion, dits par la page |
| Sans session       | langue, apparence, téléphone, page absente                                            | menu, déconnexion et connexion                   |

L’exigence se déduit : plusieurs langues déclarées demandent leur choix, un
service qui renvoie un code demande « Renvoyer », une durée donnée doit être
dite. L’apparence est facultative : absente, le rapport le dit ; présente, elle
marche. Ce que la description ne permet pas de jouer est nommé, jamais compté
vert.

La commande ne voit ni un avis masqué à l’œil, ni un ordre visuel différent de
l’ordre du document : les regarder.

**Application créée avant le cadre** : `update-app` pose le modèle, dans la même
transaction, et écrit `CADRE: MODÈLE POSÉ`. L’ancien dessin est remplacé une
fois ; un cadre présent n’est ensuite jamais touché, un cadre disparu est
reposé. Si un fichier occupe déjà la place, la commande refuse sans rien écrire
: `UPDATE_SEED_PATH_TAKEN` pour le cadre, `UPDATE_SIGN_IN_PAGE_TAKEN` pour la
page de connexion par code. Déplacer ces fichiers, puis refaire le plan.

### Défi avant ouverture de session

Pour une application extérieure, garder la conception 1.4.0 et choisir
explicitement le
[protocole partagé 1.1.0](../../tools/generator-platform/schemas/session-protocol.schema.json).
La version 1.0.0 reste disponible pour la connexion directe. La version 1.1.0
conserve le producteur de la page publique. Sur cette même page, déclarer dans
`session.challenge` les identifiants des actions de vérification
(`verification_action_id`) et de renvoi éventuel (`resend_action_id`). Chaque
action doit correspondre à l’opération du producteur déclaré dans le protocole.
La route de cette page charge le modèle de connexion, posé dans l’interface de
l’application (voir « Cadre et connexion : le dessin est à l’application »). Les
autres routes conservent leurs gardes.

Dans `challenge` du protocole, fournir les noms des deux champs de connexion et
les modèles fermés des deux issues. Les pointeurs partent du corps JSON intact.
Déclarer `envelope_pointer` vide à la racine, ou indiquer le chemin de l’objet
contenant les deux alternatives. Le contrat de transport décrit le corps
complet, sans décodage préalable. Les opérations sont publiques, sur le même
service lié, à chemin fixe et corps JSON obligatoire. Les modèles d’entrée
portent les champs textuels liés aux contrôles. Déclarer les réponses d’erreur
et, le cas échéant, le statut d’expiration.

| Sélection | Liaison exigée                                                                                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`  | Le statut du producteur établit la session et `challenge_status` désigne un second succès distinct.                                                                                                                                                     |
| `literal` | Au même statut, un pointeur obligatoire commun et une valeur constante typée différente dans chaque modèle.                                                                                                                                             |
| `members` | Au même statut, un chemin obligatoire propre à chaque modèle. Une valeur nulle compte dans la présence puis échoue au contrôle de valeur. La marque du défi est un objet ou une constante du contrat. Sinon, déclarer sa valeur dans `challenge_value`. |

Chaque modèle d’issue doit respecter le modèle du statut. La connexion vérifie
strictement ce qu’elle lit, et rien d’autre : les marques de sélection, le
jeton, le sujet, les chemins, les droits, les étapes, la référence, les durées
et le menu. Une sélection ambiguë, une valeur lue absente, fausse ou d’un autre
type, ou un défi à la vérification ferment l’accès. Un champ qu’elle ne lit pas
n’empêche jamais d’entrer, qu’il soit absent, en trop ou d’un autre type : il
n’est ni transmis à la session, ni gardé. Dans le menu, un élément sans libellé
ferme l’accès, un élément sans chemin valable n’est qu’un groupe et disparaît
s’il n’a aucun enfant visible : c’est la règle de la connexion directe.

En développement, le journal du socle signale chaque écart entre la réponse et
le contrat, par son chemin et son type, jamais par sa valeur. Une clé que le
contrat n’annonce pas est comptée, jamais citée. Aucun pointeur du protocole ne
traverse une table à clés libres. Les corps envoyés restent fermés. Ce journal
concerne uniquement la connexion qui demande un code. Les lectures et les
commandes ordinaires gardent leurs règles.

`reference` déclare une seule source pour désigner la demande de code.

| `reference`                                | Valeur envoyée dans `reference_field`                          |
| ------------------------------------------ | -------------------------------------------------------------- |
| `{ "source": "response", "pointer": "…" }` | Le texte lu à ce chemin dans la réponse du défi.               |
| `{ "source": "username" }`                 | L’identifiant envoyé à la connexion. Il n’est jamais ressaisi. |

La référence vit en mémoire jusqu’à la réussite, l’abandon, le changement de
compte, l’expiration ou le rechargement. Les champs de l’identifiant et de la
référence peuvent porter le format `email` du contrat. La validation native du
champ s’applique alors, puis celle du contrat. Un code et un mot de passe n’ont
pas de format.

La vérification déclare aussi `code_field`, `length` et `numeric`. Le code reste
du texte, avec son zéro initial. Un code collé avec des espaces reste accepté.
La réponse de la vérification peut porter son propre modèle. Chaque valeur que
lit la session y garde sa place, son obligation et sa forme.
`lifetime_seconds_pointer` indique une durée éventuelle. Seul un geste déclenche
le renvoi. Sur un refus 429, `delay_seconds_pointer` peut indiquer un délai
entier en secondes. Sans délai exploitable, le formulaire explique le refus. Le
renvoi ne crée jamais de session.

Les libellés des trois champs sont ceux des contrôles que la conception lie à
ces champs. Leur description accompagne le texte au catalogue. Une action
`navigate` de cette page vers une page publique de l’application y devient un
lien du modèle. Après un changement de libellé, l’écrire aussi dans la page de
connexion Angular, relancer `extract:messages`, traduire, puis `update-app`.

Le formulaire montre une étape à la fois. Au passage d’une étape à l’autre, le
titre prend le focus. Après une réponse, le champ de l’étape le reprend. Le
refus et les durées déclarées sont du texte relié aux champs. Le texte dit la
cause, jamais un texte venu du service :

| Réponse                                                       | Texte                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| Statut d’erreur que le contrat annonce, sauf 429 et 5xx       | Connexion refusée. Vérifiez votre saisie.               |
| Statut 429                                                    | Trop de tentatives. Réessayez plus tard.                |
| Panne 5xx, réseau coupé, réponse illisible ou hors du contrat | Le service est indisponible. Réessayez dans un instant. |

Une panne pendant l’étape du code garde la demande : la personne peut réessayer.
La page d’une connexion directe appartient à l’interface. L’échec de son action
porte déjà la même distinction : `transport` pour une coupure,
`invalid-response` pour une réponse illisible, et `status` pour 429 et 5xx.

Les
[témoins fictifs](../../tools/generator-platform/test-support/session-challenge-fixture.mjs)
déclinent chaque mode à la racine, sous un objet, et pour un compte désigné par
son adresse, avec des chemins et des noms différents. Ils sont joués dans un
navigateur sur les deux piles, sans Docker, par
`bun run check:session-browser --engines chromium --journeys challenge`. Une
réponse à deux formes se lit aussi
[depuis OpenAPI](./openapi-lecture-tolerante.md#la-réponse-à-deux-issues).

## Écritures et session

`action-request` 2.1 produit un modèle d’exécution 1.1. Cette variante autorise
les graphes de résultats finis : objets fermés, tableaux, maps typées, champs
optionnels ou nullables et primitive `null`. Le corps absent est explicite et
n’envoie ni objet vide ni en-tête de contenu.

Les réponses d’erreur sont celles déclarées sur chaque opération du contrat
backend. La sélection observée 1.3 est un opt-in : un 400 absent d’OpenAPI exige
`observed-only` et des témoins PHP/capture concordants. Cette déclaration ne
modifie pas l’OpenAPI brut, ne transforme pas une erreur en succès et ne prouve
pas un backend vivant. La sélection 1.2 et ses succès restent distincts.
L’action contrôle le statut et le corps typé, borne les messages textuels et lie
les erreurs aux seuls champs déclarés. Les erreurs inconnues deviennent des
diagnostics génériques ; aucun corps brut ou rejet du parseur n’est exposé.

Le plan de page 1.1 lie la capsule et les effets à leurs sources sous empreinte.
Il peut contenir seulement une commande ou seulement une lecture dans cette
variante. La liaison recompile le plan entier depuis les documents référencés.
Un binding Angular 1.1 fournit explicitement le module et le jeton
`APPLICATION_SESSION`. Le résultat d’un producteur de session est consommé après
décodage ; il n’est pas exposé comme état public de la composition.

La session survit à un rechargement dans l’onglet
([ADR 0106](../adr/0106-session-gardee-dans-l-onglet.md)). Le Bearer reste
limité aux origines, méthodes et chemins déclarés. Les requêtes protégées
interdisent cache et redirection. Un 401 courant efface la session, un 403 la
conserve. Une réponse tardive ne doit jamais restaurer les données d’un ancien
utilisateur.

Le menu intersecte les chemins serveur et les routes générées, applique la
politique de permission déclarée et retire les groupes vides. Les chemins
externes, ambigus, encodés ou traversants sont refusés. Le rendu utilise des
liens et groupes HTML natifs, un lien d’évitement, un panneau responsive et une
cible de focus après navigation. Les libellés sont interpolés comme texte. La
réalisation des pages métier doit consommer la composition et les erreurs par
champ ; une façade isolée ne prouve pas cette consommation.

## Inventaire scellé et publications

L'inventaire scellé étend la propriété d’une application extérieure au-delà de
la coque. Le registre reste `apps/<app>/.atelier/app-manifest.json`. En mode
extérieur, `create-app` y ajoute un bloc `ownership` : identité du produit,
empreinte de l’inventaire de la coque, publications acceptées et sceau. Le mode
atelier ne change pas.

Chaque commande extérieure vérifie, pour chaque application, que le sceau est
présent, lié au produit et égal au recalcul. Elle vérifie aussi qu’en annulant
les publications on retrouve exactement la coque, que chaque publication est
restée dans ses zones et que l’arbre est égal à l’inventaire, octet pour octet.

Les générateurs publient les lectures sous `libs/<app>-socle/src/queries/`,
les commandes sous `actions/` et les plans puis compositions sous `pages/`
dans le même socle. Les opérations et la composition exigent une session sur
les deux profils. Le contrat de page reste dans
`apps/<app>/.atelier/pages/<page>.json`. Une application sans sceau est
refusée. Ne supprime jamais une application pour contourner ce contrôle.

La publication exige le plan relu. Elle recalcule ce plan sous verrou et prépare
un candidat complet à côté de l’application. Elle le compile avec les binaires
du produit, échange les deux répertoires, puis lance build, lint, tests,
`check-workspace` et le contrôle de poids. En cas d’échec, l’arbre mis de côté
revient toujours, même si l’échange s’est arrêté entre ses deux renommages :
l’application n’est jamais laissée absente. Le nouvel arbre n’est déplacé que
s’il est encore exact ; sinon tout reste en place. Une publication interrompue
bloque toute autre commande extérieure jusqu’à sa reprise (section « Ownership
et reprise »). La reprise l’annule si l’état interrompu est exact ; sinon elle
la refuse et conserve tout. Rejouer un plan déjà publié ne change rien et le dit
(`replayed`).

Le sceau permet de détecter une dérive accidentelle. La revue du diff Git
reste nécessaire pour vérifier qui a modifié quoi. Travaille sur une seule
publication à la fois.

## Avant de publier une lecture ou une action

`generate:list-query` et `generate:action-request` vérifient aussi les pages
déjà écrites dans l’application. Un texte ajouté sur une autre page Angular
peut donc arrêter la publication avec `MESSAGE_CODE_MISSING`.

En Angular, lancer `extract:messages`, vérifier le catalogue et traduire.
En React, déclarer les textes dans le catalogue. Dans les deux cas, appliquer
`update-app` après relecture du plan, puis refaire le plan de la lecture ou
de l’action avant de la publier. Voir les [commandes du guide des langues](./langues-du-produit.md).

Les opérations doivent correspondre au contrat lié et au service de session.
L’outil vérifie `service-endpoints.ts` et refuse une empreinte différente,
même pour un contrat du même nom. Une publication remplace son modèle
`execution-model.json`. Pour chaque page dans `dependent_pages`, republie
le plan puis la composition. Celle-ci recompile le plan et compare les
opérations publiées aux fichiers attendus. En cas d’écart, reprends la
[chaîne de publication](../agents/module.md#6-publier-dans-le-socle).

## Sécurité de la coque

**Commandes du produit confinées.** Toute commande que l’atelier lance dans un
produit extérieur (compilateur, build, lint, tests, contrôle d’espace) passe par
le bac à sable de l’atelier (`runConfined`, profil `execution`) :

- refus par défaut, aucun réseau, pas même la boucle locale ;
- environnement propre : `PATH` vide, aucune variable de l’hôte, HOME jetable
  hors du produit et en lecture seule ;
- lecture limitée au produit et au nœud exécutable qualifié ;
- écriture limitée aux caches et sorties jetables (`.angular`, `.nx`,
  `coverage`, `dist`, `tmp`, `node_modules/.*`) ; les sources, le marqueur
  d’espace et chaque paquet installé sont en lecture seule ; les fichiers et les
  dossiers neufs de la racine du produit restent inscriptibles, et toute dérive
  y est refusée après la commande ;
- sur Linux, le même profil passe par Docker (`--network none`), avec les
  chemins du produit traduits en jetons.

Un échec rend un message fermé
(`product command failed under confinement (code N)`), sans chemin.
`external-product-confinement.test.mjs` lance une même sonde hors confinement
(elle joint le réseau et lit dehors) puis confinée (tout est bloqué). La preuve
de bout en bout (une spec piège lancée par une commande de l’atelier) arrive
avec la première spec de l’interface
([ADR 0104](../adr/0104-retrait-de-la-grammaire-heritee.md)).

**Politique de sécurité de contenu de la coque.** La coque Angular extérieure la
génère, et le registre la scelle (politique de la coque React : ADR 0112, § 8) :

- en balise `meta` dans `src/index.html`, juste après le jeu de caractères,
  avant toute ressource ;
- en en-tête dans `deploy/content-security-policy.conf` (directive nginx), avec
  en plus `frame-ancestors 'none'`, ignorée en `meta`, et
  `Cross-Origin-Opener-Policy: same-origin`.

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self';
manifest-src 'self'; frame-src 'none'; object-src 'none'; form-action 'none';
base-uri 'self'; require-trusted-types-for 'script';
trusted-types angular angular#bundler socle-sw
```

`<p>` désigne le préfixe du produit (`identity.prefix`) et `<P>` sa forme
majuscule.

- `connect-src 'self'` est définitif : le propriétaire a retenu une seule
  origine, le serveur de l’application relaie `/api/<service>/`.
- `form-action 'none'` (décision L10-2 = B) : aucune soumission native d’un
  formulaire, même vers l’application ; les commandes passent par le socle. Un
  `<form method="dialog">` ne navigue pas et reste permis. La directive tient
  tant qu’une des deux sources (en-tête, `meta`) la porte.
- `base-uri 'self'` : `'none'` refuserait `<base href="/">`.
- `style-src 'unsafe-inline'` : Angular insère les styles de composant en
  éléments `<style>` ; un nonce n’a pas de sens en service statique ; les
  `url()` restent soumises à `img-src` et `font-src`.
- Trusted Types est gardé : mesuré sans violation sur la coque construite, sur
  le serveur de développement et sur une mise à jour à chaud d’un composant. Ces
  mesures bloquaient le service worker : son enregistrement par chaîne, puits
  `TrustedScriptURL`, était refusé sans être vu. Corrigé par `socle-sw`.
- `socle-sw` : politique créée par `main.ts` avant tout autre code, locale au
  module ; `createScriptURL` n’accepte que la chaîne exacte `/sw.js` et lève
  sinon. Sans `'allow-duplicates'`, une seconde création est refusée par le
  navigateur. Si Trusted Types existe et que la création échoue, l’erreur
  remonte, sans repli. Sans Trusted Types dans le navigateur, il n’y a pas de
  puits : la chaîne littérale est enregistrée, et `worker-src 'self'` borne
  l’URL. Le service worker prend sa politique dans les en-têtes de `/sw.js`,
  servi par nginx avec la même politique.
- Le serveur de développement (`@angular/build:dev-server`, Vite) ouvre son
  WebSocket de rechargement sous `'self'` : mesuré, aucune violation.
- La configuration `production` fixe `inlineCritical: false` (l’inlining du CSS
  critique ajoute un gestionnaire `onload`, refusé) et `fonts: false` (aucun
  réseau au build).

## Relais de même origine

L’application et ses services sont
joints depuis une seule origine. Le navigateur ne connaît que des chemins
`/api/<service_id>/` ; les adresses des services ne vivent que dans les
variables de l'opérateur `<P>_UPSTREAM_<SERVICE>`, lues par nginx au démarrage.
Il n'y a pas d'`env.js` dans la coque extérieure.

**Une seule table de chemins**, générée depuis les services de la session de la
conception, est lue à l'identique par :

- `src/app/session/relay-endpoints.ts` : fournit `SESSION_ENDPOINTS`
  (`base_url = new URL('/api/<svc>/', location.origin)`, `[]` hors navigateur),
  branché dans `app.config.ts` ;
- `deploy/nginx/templates/default.conf.template` : un bloc
  `location ^~ /api/<svc>/` par service ;
- `deploy/nginx/docker-entrypoint.d/15-<p>-upstreams.envsh` : validation ;
- `proxy.conf.mjs` : proxy du serveur de développement (`proxyConfig` de la
  cible `serve`).

**Gabarit nginx** (rendu par l'image officielle, `/etc/nginx/templates`,
`NGINX_ENVSUBST_FILTER=^<P>_`) :

- un seul niveau d'en-têtes : CSP et COOP, `nosniff`, CORP,
  `Referrer-Policy`, XFO, `Permissions-Policy`, tous `always`, et
  `Cache-Control` par une `map` ; aucune `location` n'a d'`add_header` ;
- `map $uri` : `no-cache` pour le document, `sw.js` et le manifeste ; immuable
  pour les bundles ; **aucun** en-tête sous `/api/` (entrée `~^/api/` vide,
  avant la regex d'assets) : le service gouverne son cache ;
- `proxy_pass` littéral, `proxy_redirect` par défaut (un `Location` interne
  devient `/api/<svc>/…`), `proxy_cookie_path / /api/<svc>/`,
  `X-Forwarded-Proto` par `map`, `X-Forwarded-Host/For/Prefix` ;
- `/api/` inconnu et `/api` : 404, jamais le repli SPA ;
  `try_files $uri /index.html` ; `absolute_redirect off`, `server_tokens off`,
  `client_max_body_size 10m`, `proxy_read_timeout 60s`.

**Invariant d'échappement.** Seules les variables de l'opérateur, en majuscules
`<P>_*`, sont écrites `${…}` ; nginx garde ses variables en minuscules. Les noms
de variables nginx ignorent la casse : aucune variable nginx ne porte le nom, en
minuscules, d'une variable de l'opérateur (mesuré :
`set $<p>_upstreams_validated "${<P>_UPSTREAMS_VALIDATED}"` se référençait
lui-même, et nginx acceptait la configuration).

**Validation avant nginx, sans valeur.** Le `.envsh`, sourcé par l'entrypoint
officiel avant le rendu des gabarits, refuse un filtre autre que `^<P>_` et
toute variable absente, vide ou hors de `^http://hôte[:port]/` (chemin
facultatif, `/` final) ; il n'écrit que le nom
(`<P>_UPSTREAM_<SVC>_MISSING|_EMPTY|_INVALID`) et n'exporte
`<P>_UPSTREAMS_VALIDATED` qu'en cas de succès. La garde
`set $<p>_relay_guard "${<P>_UPSTREAMS_VALIDATED}"` fait refuser la
configuration si le script n'a pas tourné (non monté ou non exécutable). La
publication écrit ce seul fichier en `0755`.

**Fichiers locaux hors du produit (T3).** Le proxy de développement lit ses
cibles dans le fichier désigné par `<P>_DEV_PROXY_FILE`, refusé s'il est sous la
racine du produit (chemins réels) ; la commande de référence lit ses variables
par `--env-file` hors du produit. Toute commande de l'atelier sur un produit
existant refuse la présence de `proxy.local.json`, `.env` ou `.env.*` sous sa
racine ou sous `apps/<app>/`, avec ou sans Git. Cette liste est la portée de T3
; un secret au nom arbitraire relève du balayage anti-fuite général.

Le contrôle `check:nginx-relay` vérifie le relais. En cas d’écart d’image,
consulte [la procédure de mise à jour](../proprietaire/atelier.md#82-mettre-à-jour-lempreinte-de-limage-nginx).
Vérifie dans le navigateur qu’aucune réponse de `/api/` ne se retrouve en
cache. Avec session, conserve `offline_policy: none`. La présence d’un service
worker ne garantit aucun fonctionnement hors ligne. Prévois un déploiement
à la racine du site (`/sw.js`, `<base href="/">`).

## Lectures et composition

### Profil extérieur d’une lecture

- **Décodage des seuls champs lus.** Le décodeur décode strictement les champs
  que la page lit (type, requis, nullable, contraintes) et ignore les autres. Un
  champ non lu d’un type que l’atelier ne décode pas
  ne bloque donc pas la page.
- **Aucun cache.** La définition déclare `cache: { mode: 'bypass' }`. Une
  déclaration `host` est refusée, avec le refus nommé
  `LIST_QUERY_EXTERNAL_CACHE_HOST`, car la coque n’a aucun cache.
- **Échec sans données périmées.** `on_error: clear` est exigé : une lecture en
  échec efface ses lignes.
- **Adresse de service résolue à l’exécution.** Une adresse absente donne une
  erreur de statut 0, sans requête, et la page se construit.
- **Noms lus.** Un nom de champ lu ne peut pas être un nom de prototype : le
  décodeur généré le refuse (`LIST_QUERY_EXTERNAL_READ_NAME`). `name` et
  `length` restent lisibles.

### Test de conformité de contrat généré

La lecture publiée porte `src/<lecture>.contract.spec.ts`, lancé par le vitest
installé du produit. Il vérifie trois choses :

- une fixture complète et typée du contrat (tous les champs de l’élément, lus ou
  non) est acceptée, et la sortie ne porte que les champs lus ;
- un champ non lu modifié, ou un champ ajouté, est accepté et absent de la
  sortie ;
- un champ lu de mauvais type est refusé.

Si la synthèse de données de test échoue, le diagnostic
`LIST_QUERY_CONFORMANCE_UNSYNTHESIZABLE` indique le champ en cause. Vérifie
les types et contraintes, les cycles et les références non résolues. Ne
supprime pas de contrainte pour obtenir une donnée de test.

### Page à écriture : d’où viennent les valeurs envoyées

Chaque valeur qu’une action envoie est déclarée dans `input_bindings`, avec sa
provenance :

- `control_id` : la personne la saisit. Un fichier se lie à un contrôle `file`
  ou `photo` ;
- `source_kind: "data"`, `source_ref`, `source_field` : la page la prend dans la
  donnée affichée, par exemple l’identifiant de la ligne choisie ;
- `source_kind: "route"`, `source_ref` : la page la prend dans son adresse.

La conception vérifie que la valeur existe, qu’elle ne peut pas manquer si le
service l’exige, et que son type convient ; toute valeur simple s’écrit en
texte. Un champ facultatif sans liaison n’est jamais envoyé.

Une action nomme dans `invalidates_load_ids` les lectures de la page qu’elle
rend périmées, et sa commande déclare
`execution.invalidation: { "mode": "caller-declared" }`. Après un succès, le
moteur les relit avec leurs mêmes paramètres ; la page n’a rien à appeler. Un
refus ne relit rien.

Quand le service refuse une écriture, le statut décide. Son corps ne fait que
l’expliquer : un membre annoncé et absent ne fait pas perdre le message.

### Page à lecture : plan et composition

Une page qui lit des données se planifie avec
`compile:page-execution-plan --target-root` dès que chacune de ses lectures est
publiée par `generate:list-query` :

- une seule lecture publiée peut servir chaque lecture de la page ;
- une lecture absente ou en double est un refus nommé (« publish it with
  generate:list-query », « keep one ») ;
- une lecture republiée nomme les pages dont le plan la référence, à recompiler
  ensuite.

La conception relie la lecture à l’écran par `data_bindings`. Une liaison de
lecture prend les lignes entières, jamais des champs choisis :

- `field_names: []` toujours : les champs lus sont ceux de la lecture publiée ;
- `source_path` est le chemin des lignes dans la réponse. Il est absent pour une
  liste ou une fiche, `["rows"]` pour une page à plat, `["content", "rows"]`
  pour des lignes rangées sous un objet (lecture publiée avec
  `items_pointer: "/content/rows"`), `["data"]` pour une fiche rangée sous une
  enveloppe (lecture publiée avec
  `result: { "kind": "object", "record_pointer": "/data" }`). Chaque étage
  traversé est requis et non nul ;
- `absent_text` dès qu’un champ lu peut manquer.

`compile:application-design` juge ces liaisons avec les règles du plan de page :
celle que le plan refuserait toujours est refusée dès la conception, et le
message dit quoi écrire. Seul un `absent_text` manquant attend le plan, car
c’est la lecture publiée qui choisit les champs lus.

`generate:page-composition --target-root` consomme la lecture publiée telle
quelle. Elle vérifie les octets et refuse tout écart. Une liste expose ces
membres en Angular. Pour une fiche, `record` remplace `items` et il n’y a pas
de pagination. React expose les valeurs et des commandes qui rendent une promesse.

| Membre | Genre | Contenu |
| ------------ | -------- | -------------------------------------------------------------------------------------------------------- |
| `items`      | signal   | lignes lues, gelées                                                                                      |
| `state`      | signal   | `idle`, `loading`, `success`, `empty`, `error`, `reloading`                                              |
| `error`      | signal   | statut numérique seul (0 = hors ligne ou réseau), jamais un message du serveur                           |
| `pagination` | signal   | `currentPage`, `lastPage`, `pageSize`, `totalItems`, gelés, sans les lignes ; `undefined` pour une liste |
| `load`       | commande | pose les paramètres puis se termine aussitôt ; aucune requête avant `subscribe`                          |
| `reload`     | commande | relit avec les mêmes paramètres                                                                          |

- **Lecture initiale.** Une lecture que le plan déclare `page-enter` est lancée
  une fois par la composition elle-même, à sa construction, par sa façade.
    - Son entrée vient des liaisons du plan. Sans liaison, l’entrée est `{}` :
      aucun paramètre n’est envoyé, et la page renvoyée est celle que le service
      choisit par défaut. L’atelier n’envoie pas `page=1`, car le contrat ne dit
      pas ce que signifie ce paramètre.
    - Une liaison de route peut initialiser un paramètre de chemin de même
      type. Une constante de requête n’est pas prise en charge à l’ouverture.
      Voir les [pages paramétrées](../adr/0110-pages-parametrees.md).
