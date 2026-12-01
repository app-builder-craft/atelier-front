# ADR 0109 — Fichiers en envoi et en téléchargement

- Statut : acceptée (2026-11-30).
- Portée : atelier 2, contrat backend, commandes étendues (action-request 2.1.0)
  et lectures du profil extérieur (list-query 2.0.0) ; pile Angular au lot 2,
  commit 9 ; la pile React rend les mêmes formes à sa naissance.
- Conception : lot 2, point 5 (« Fichiers ») et avis 7 de la revue (preuve du
  téléchargement sous la CSP réelle).

## Contexte

Le contrat connaissait déjà le primitif `binary`, des corps de requête à
plusieurs types de média et des réponses à un type de média, mais rien en aval
ne les consommait : une commande n'envoyait que du JSON, une lecture ne lisait
que du JSON. Aucun `multipart`, `FormData`, `Blob` ni `Content-Disposition`
n'existait dans le générateur.

## Décision

### 1. Formes de fichiers du contrat

`core/backend-contract-files.mjs`, appelé par la validation du contrat :

- un corps `multipart/form-data` est déclaré SEUL (aucun autre type de média
  pour le même corps), sur un objet FERMÉ dont chaque champ est un primitif ou
  un tableau de primitifs, avec au moins un champ `binary` (ou tableau de
  `binary`) ; sinon refus nommé `CONTRACT_MULTIPART` ;
- un corps ou une réponse JSON (`application/json` ou un suffixe `+json`)
  n'atteint jamais un `binary`, à aucune profondeur ; sinon refus nommé
  `CONTRACT_BINARY_IN_JSON` (« binaire attendu en JSON »).

### 2. Envoi : commande `multipart`

- La définition 2.1.0 déclare `request_body: 'multipart'`. Le corps du contrat
  est alors exactement `["multipart/form-data"]`, requis ; le modèle compilé
  garde `transport.request_media_type: "multipart/form-data"` et n'a pas de
  graphe du corps.
- Un champ `binary` est un `Blob` à l'entrée (un `File` en est un) ; les bornes
  `min_length` et `max_length` d'un `binary` sont sa TAILLE en octets
  (`Blob.size`), comme `minLength` et `maxLength` d'OpenAPI sur un texte
  binaire. Les autres champs gardent les règles d'une entrée (types, valeurs
  admises, contraintes) ; aucun `pattern` n'est exécuté.
- Un champ nullable, un champ `json` ou `null`, un motif : refus nommé
  `AR_GRAPH_BODY`.
- Le socle construit un `FormData` NATIF : un champ facultatif absent n'est pas
  envoyé, un tableau donne une entrée par élément, un fichier garde son nom, un
  primitif passe par `String`. Aucun en-tête `Content-Type` n'est posé à la main
  : le navigateur pose la frontière.

### 3. Téléchargement : lecture `file`

- La définition list-query 2.0.0 déclare `result: { kind: 'file' }` et AUCUN
  `read_model` (toute autre lecture en déclare un : refus nommé
  `LIST_QUERY_FILE_READ_MODEL`). Profil extérieur seulement.
- Le succès du contrat est un modèle `scalar` de type `binary`, sans enveloppe,
  à un type de média binaire : une essence `type/sous-type` des noms restreints
  du RFC 6838 (§ 4.2), sans paramètre, jamais JSON. Sinon, et pour toute autre
  lecture d'une réponse binaire ou non JSON : refus nommé
  `LIST_QUERY_FILE_RESULT`.
- Le modèle compilé garde la forme fermée d'une lecture : sortie
  `{ kind: 'file' }`, `read_model: null`, `wire_model` qui nomme le modèle
  binaire, sans champ ; son contrôleur a une commande `save` et les états
  `idle`, `loading`, `success`, `error`.
- La source envoie un `GET` au chemin du contrat (paramètres typés, règle R0 de
  l'ADR 0108), `Accept` au type de média du contrat, réponse entière en `Blob`.
  Le décodeur exige le statut du contrat, un corps `Blob` et la même essence de
  type de média (casse ignorée) ; sa sortie gelée est `{ blob, fileName }`.
- `fileName` vient de `Content-Disposition` par une règle unique,
  `core/content-disposition.mjs`, écrite en JavaScript dont le texte est aussi
  du TypeScript strict et rendue telle quelle dans le décodeur. L'en-tête est lu
  EN ENTIER (RFC 6266) : un paramètre mal formé ou répété rend l'en-tête
  inexploitable ; `filename*` en UTF-8 (RFC 8187) prime, sinon `filename` en
  ASCII imprimable ; le nom garde son dernier segment, sans caractère de
  contrôle (C0, U+007F, C1) ni contrôle bidirectionnel (U+061C, U+200E, U+200F,
  U+202A à U+202E, U+2066 à U+2069), ni vide, ni `.` ou `..`, de 255 caractères
  au plus. Sinon `fileName` vaut `null`. Un tel caractère RETIRE le nom entier,
  il n'est pas ôté du nom : le nom proposé est celui du serveur, ou aucun (C1 et
  contrôles bidirectionnels ajoutés après le relecteur B de l'étape C : un RLO
  faisait lire un `.exe` comme un `.png`).

### 4. Enregistrement par le socle

La façade d'une lecture de fichier expose `save(entrée)` : elle télécharge, puis
appelle l'aide du socle `saveDownloadedFile`, rendue dans la façade. Le contenu
est retypé `application/octet-stream`, placé sous une URL `blob:` de l'origine
(`URL.createObjectURL`), un lien `download` porte le nom (ou l'identifiant de la
lecture), le lien est cliqué hors du document, puis l'URL est révoquée après 40
secondes. L'interface ne touche ni la navigation ni le stockage. Même discipline
qu'une lecture : un nouvel appel remplace l'appel en cours, la destruction
l'annule, aucun nouvel essai ; une lecture protégée sans session reste `idle`
sans requête ; un fichier reçu après un changement d'époque de la session n'est
JAMAIS enregistré.

### 5. CSP inchangée

`connect-src 'self'` suffit : le relais sert l'API depuis l'origine de l'appli
(topologie A), donc `Content-Disposition` est lisible sans
`Access-Control-Expose-Headers`. L'enregistrement n'exige aucune directive : ni
`img-src blob:`, ni `sandbox`, ni Trusted Types (l'attribut `href` d'un lien
n'est pas un puits de script).

### 6. Une page ne charge pas un fichier

Un fichier s'enregistre par la façade de sa lecture, sur un geste de
l'utilisateur ; une page qui le déclare en chargement est refusée, nommée
(`PAGE_FILE_LOAD`).

## Limites (écrites, non construites)

- **Aperçu** : un aperçu d'image en `blob:` demanderait `img-src blob:`, une
  décision de politique ; hors lot.
- **Progression** : aucun suivi d'avancement d'un envoi ou d'un téléchargement.
- **Taille d'un fichier reçu** : le contrat ne borne pas une réponse ; le
  fichier entier est tenu en mémoire (`Blob`) avant l'enregistrement.
- **Taille par élément** : dans un tableau de fichiers, les contraintes du
  contrat bornent le NOMBRE d'éléments ; la taille de chaque élément ne l'est
  pas.
- **Encodage d'une partie** : le type de média et le nom d'une partie sont ceux
  du `File` fourni par la page ; l'objet `encoding` d'OpenAPI n'est pas
  représenté.
- **Commande à succès binaire** : refusée (le succès d'une commande reste du
  JSON ou vide).
- **Nom** : un `filename` non ASCII est ignoré (seul `filename*` porte un nom
  non ASCII) ; sans nom exploitable, le fichier prend l'identifiant de la
  lecture, sans extension. Un nom en écriture de droite à gauche qui porte une
  marque de direction (U+200E, U+200F) prend donc lui aussi l'identifiant.
- **Refus du nom entier, CONFIRMÉ par le pilote** (étape D, reprise D-0 ;
  correction 9 de l'étape C) : un nom qui porte un caractère de contrôle ou un
  contrôle bidirectionnel est refusé EN ENTIER, avec repli sur l'identifiant de
  la lecture ; ces caractères ne sont pas ôtés du nom. Écartée : la lecture qui
  ôte ces caractères (RFC 6266 § 4.3 la permet), qui proposerait en silence un
  nom que le serveur n'a pas envoyé (`facture<RLO>gnp.exe` deviendrait
  `facturegnp.exe`). Coût accepté : un nom légitime avec LRM (U+200E) ou RLM
  (U+200F), courant en écriture de droite à gauche, tombe sur l'identifiant de
  la lecture.
- **Noms réservés et extensions** (relecteur B de l'étape C, mesuré sous
  Chromium 156 seulement ; Firefox et Safari non mesurés) : la règle du nom ne
  juge ni les noms réservés de Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1` à
  `COM9`, `LPT1` à `LPT9`), ni une double extension (`releve.png.exe`), ni une
  extension sans lien avec le type de média du contrat (`.html`, `.svg`, `.lnk`)
  : un fichier déposé par un autre utilisateur sous un tel nom est proposé sous
  ce nom si le serveur le relaie. Chromium enregistre `CON`, `releve.png.exe`,
  `raccourci.lnk`, `page.html` et `image.svg` tels quels ; il corrige le point
  de tête et le point final. Aucun nom ne sort du dossier de téléchargement
  (`..／..／etc／passwd` devient `／..／etc／passwd`).

## Preuves

- Contrat, commande, lecture, décodeur et règle du nom : tests unitaires
  (`action-request-files.test.mjs`, `list-query-file.test.mjs`,
  `content-disposition.test.mjs`), TypeScript RENDU exécuté sous Node.
- Révocation de l'URL `blob:` : l'aide RENDUE, exécutée sous Node avec une
  minuterie simulée, révoque son URL à 40 secondes, jamais avant
  (`list-query-file.test.mjs`) ; le banc de pile, lui, la neutralise.
- Sources et façades Angular, sur les deux produits de la fixture de session :
  spec de pile `entity-files.spec.ts` (`FormData`, aucun `Content-Type` posé,
  Bearer, réponse `blob`, nom tiré de l'en-tête, aide d'enregistrement,
  remplacement d'un appel en cours ; une entrée de téléchargement refusée par
  R0, par son type ou comme entier non sûr n'émet aucune requête).
- Enregistrement sous la CSP réelle : `check:download-csp-browser`
  (`check-download-csp-browser.mjs`), joué par la CI dans le job « E2E smoke
  (Playwright) », avec le Chromium que ce job installe. Le décodeur et l'aide du
  socle sont RENDUS, la page est servie sous l'en-tête rendu par
  `externalCspHeader`. Attendus : un événement `download` par domaine, au nom
  tiré de `filename*`, octets identiques ; un type de média faux n'enregistre
  rien ; 0 `securitypolicyviolation` ; témoin de l'écoute : un aperçu `blob:`
  est refusé par `img-src`. Contre-épreuves (`--mutations`) : sous la même CSP
  plus `sandbox` sans `allow-downloads`, ou avec `connect-src 'none'`, la preuve
  rougit pour la cause attendue, état du clic compris : sous `sandbox`, l'aide a
  été APPELÉE (`[clic : saved:…]`) et rien n'est enregistré, sans violation (une
  sandbox qui bloquerait les scripts n'est pas cette cause) ; sous
  `connect-src 'none'`, une violation `connect-src` et l'aide jamais appelée.
  Ses parties sans navigateur : `check-download-csp-browser.test.mjs`.
  `check:ci-wiring` exige l'étape.
