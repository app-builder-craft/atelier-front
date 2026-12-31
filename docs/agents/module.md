# Ajouter un module à une application avec session

« Montre les balises et permets de synchroniser leur liste. » On ajoute un
service, deux opérations et une page à l’observatoire. Pour répéter les **trois
plans seuls**, exécute [le départ fictif](./balises.md) puis reviens ici.
Pour construire, travaille directement dans le produit autorisé.

## 0 Repérer les entrées

Utilise le Node de `.nvmrc` et le Bun de `packageManager`. Depuis l’atelier,
garde le même terminal Bash. Pour l’exercice, conserve les
variables du départ fictif et passe au bloc Bash ci-dessous. Pour un produit existant,
définis `export P="$(cd /chemin/produit && pwd -P)" APP=nom T="$(mktemp -d)"`.
`T` garde les plans hors produit. Vérifie `cat "$P/apps/$APP/.atelier/app-manifest.json"`.
Relève `design_ref.path` (sortie active), `experience_id` et `profile`.
Retrouve **la source** JSON ou YAML qui produit cette sortie. Conserve ses
pages, sa langue, sa charte et ses autres services. Sans manifeste, vérifie la
racine et le nom. Ne recrée jamais une coque existante.

**Atelier livré sans `.git`** et refus de `git worktree list` ? Depuis
l’atelier équipé, copie aussi le vrai dossier `node_modules` (un lien peut
bloquer `update-app`). Dans un `T` extérieur aux deux arbres, lance
`cp -R "$PWD" "$T/atelier" && cd "$T/atelier" && git init && git worktree list`.
Reste dans cette copie. L’initialisation ne fournit aucune révision source.
Pour l’exercice, utilise une copie avec historique.

Les chemins transmis aux outils partent de `P`. Pour une page sur cible
déjà liée, garde son URI comme `CIBLE` et commence à la
[page](#4-décrire-la-page-et-ses-deux-opérations). Pour une correction
visuelle, passe à [l’interface](#7-dessiner-et-essayer). Pour actualiser
le produit, va à la [liaison](#5-lier-avant-de-générer).

```bash
unset APERCU
export D="$P/descriptions" PAGE=page_ba115e0000000001
export SOURCE=descriptions/session-observatory/application-design.json
export SORTIE=descriptions/conception.json EXP=citizen-web
export CIBLE=descriptions/balises.target.json
plan_id_lu() { node -p 'require(process.argv[1]).plan_id' "$T/$1.json"; }
```

`--dry-run` écrit le plan sur la sortie standard et **aucun contrat**.
Arrête-toi dès qu’une commande échoue. À chaque étape, lis le fichier dans `T`, contrôle entrées, destination et
changements. Après revue et dans ton mandat, publie localement le plan exact
avant de poursuivre. Si `stale`, retrouve ce qui a changé et refais le plan.
Ne confonds jamais `plan_id` et `output_sha256`.

## 1 Classer le brut

Garde `descriptions/export.json` intact. Identifie les chemins, verbes, entrées
obligatoires, réponses et droits nécessaires. Pour l’exercice, tout le fichier
sert. Si le brut porte déjà le classement exact, garde ses octets et omets le
complément et son option à l’étape 2. Sur un gros export, préfère l’export ciblé du service. Si tu fais un
extrait local, conserve le brut et son SHA-256, le choix des opérations, leurs
paramètres communs, sécurité, serveurs et toutes les références transitives.
Ne retire aucune contrainte. Voici l’extrait pour ces deux chemins entiers
(références locales sous `components` conservées).

```bash
shasum -a 256 "$D/export.json"
node <<'JS'
const d=process.env.D, api=require(d+'/export.json')
const paths={}
for(const url of ['/balises','/balises/synchroniser']){
  if(!api.paths[url]) throw Error(url)
  paths[url]=api.paths[url]
}
require('node:fs').writeFileSync(d+'/balises.json',JSON.stringify({...api,paths})+'\n',{flag:'wx'})
JS
```

`x-atelier-contract` absent ? Pour le classement seul, fournis **une déclaration
produit versionnée** (identité et URL exacte de chaque serveur). `REV` est le
commit complet qui la porte, par exemple
`export REV="$(git -C "$P" log -1 --format=%H -- descriptions/classement.md)"`.
Vérifie son contenu avec `git -C "$P" show "$REV:descriptions/classement.md"`.
L’exercice a déjà défini `REV`. Ce commit justifie uniquement le classement.
Sans historique, fais versionner la déclaration à sa source ou obtenir la
révision vérifiable auprès de son auteur. Ne fabrique pas de commit de
substitution. Une réponse ou un droit faux se corrige chez le service, puis on
réexporte.

```bash
node <<'JS'
const {D,REV:revision}=process.env, fs=require('node:fs')
if(!/^[a-f0-9]{40}$/.test(revision)) throw Error('révision manquante')
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex')
const source_sha256=sha(fs.readFileSync(D+'/balises.json'))
const api=require(D+'/balises.json'), actions=[]
function ajout(n,target,update,url){
  // Clés déjà triées à chaque niveau dans ces deux objets.
  const piece={level:'declared',revision,source_sha256,target,update_sha256:sha(JSON.stringify(update)),
    declaration:'Classement des balises et de leur serveur de démonstration',server_url:url}
  const file='balises.'+n+'.json', bytes=JSON.stringify(piece)+'\n'
  fs.writeFileSync(D+'/'+file,bytes,{flag:'wx'})
  actions.push({target,update,'x-atelier-niveau-verifie':'declared',
    'x-atelier-provenance':{snapshot_uri:'descriptions/'+file,sha256:sha(bytes)}})
}
ajout('identite','$',{'x-atelier-contract':{authority:'observational',contract_id:'balises-ref',
  lifecycle:'reference',service_id:'balises',source_id:'balises-export'}})
if(api.servers.length!==1 || api.servers[0].url!=='https://balises.example/api') throw Error('serveur')
ajout('serveur',"$['servers'][0]",{'x-atelier-environment':'demo'},api.servers[0].url)
fs.writeFileSync(D+'/balises.overlay.json',JSON.stringify({overlay:'1.0.0',
  info:{title:'Balises',version:'1.0.0'},'x-atelier-source-sha256':source_sha256,actions}),{flag:'wx'})
JS
```

Résultat attendu : `balises.identite.json`, `balises.serveur.json` et deux
actions dans `balises.overlay.json`. `stale evidence` indique une empreinte
périmée. Recalcule dans l’ordre extrait → ajout JSON compact trié → pièce
(octets exacts) → complément. `wx` protège les fichiers existants. À la reprise,
compare-les avant de préparer une nouvelle version. [Autres cas de provenance](../etape-b/openapi-overlay.md).

## 2 Référence

```bash
ref=(--target-root "$P" --adapter openapi --definition descriptions/balises.json
  --openapi-overlay descriptions/balises.overlay.json --openapi-reading tolerant
  --out descriptions/balises.reference.json)
bun run compile:backend-contract "${ref[@]}" --dry-run > "$T/ref.json"
cat "$T/ref.json"
```

Exige deux opérations compilées sur deux, zéro exclusion, accès décrit.
`tolerant reading requires reference` impose un classement `reference`
observationnel. Examine `reading.excluded`, `access`, `rules` et
`ignored_keywords`. Si le contrat perd une opération nécessaire, un champ lu
ou un droit, arrête la partie concernée, même avec un plan valide.

**Pour construire**, après revue, lance `bun run compile:backend-contract "${ref[@]}" --apply "$(plan_id_lu ref)"`.
Vérifie `descriptions/balises.reference.json` contre `output_sha256`.

**Pour simuler**, saute la publication ci-dessus. Le JSON public omet les
octets. Dans une copie de travail isolée, recalcule le même plan avec la
fonction de l’atelier et conserve uniquement son aperçu vérifié. Cette recette
interne dépend de la version du dépôt.

```bash
export APERCU=oui CIBLE=descriptions/apercu-cible.json
apercu_contrat() {
  node --input-type=module - "$@" <<'JS'
import {readFileSync as read, writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {parseArgs} from './tools/compile-backend-contract.mjs'
import {planStructuredBackendPublication} from './tools/generator-platform/core/structured-backend-publication.mjs'
const [nom,...args]=process.argv.slice(2), {T,D}=process.env
const vu=JSON.parse(read(T+'/'+nom+'.json'))
const plan=await planStructuredBackendPublication({...parseArgs([...args,'--dry-run']),
  workspaceRoot:process.cwd(),backendContractSchema:JSON.parse(read('tools/generator-platform/schemas/backend-contract.schema.json'))})
if(vu.plan_id!==plan.plan_id || vu.output_sha256!==createHash('sha256').update(plan.content).digest('hex'))
  throw Error('plan ou octets différents')
writeFileSync(D+'/apercu-'+nom+'.json',plan.content,{flag:'wx'})
JS
}
apercu_contrat ref "${ref[@]}"
```

## 3 Cible

Versionne la décision référencée dans un **document JSON non vide**
(`OBS_PARSE` si Markdown). La fiche Markdown peut servir de preuve de
conception. L’adoption reprend le graphe entier sans certifier le service.

```bash
node <<'JS'
const {D,APERCU,T}=process.env, fs=require('node:fs')
const piece=file=>({snapshot_uri:'descriptions/'+file,sha256:require('node:crypto')
  .createHash('sha256').update(fs.readFileSync(D+'/'+file)).digest('hex')})
const basis=piece(APERCU==='oui'?'apercu-ref.json':'balises.reference.json')
if(basis.sha256!==require(T+'/ref.json').output_sha256) throw Error('référence différente')
const save=(name,value)=>fs.writeFileSync(D+'/'+name,JSON.stringify(value)+'\n',{flag:'wx'})
save('balises.decision.json',{decision:'Afficher les libellés à /balises après connexion. Synchroniser puis relire après succès. Démonstration fictive uniquement.'})
save('balises.adoption.json',{schema_version:'1.1.0',kind:'backend-contract-definition',
  contract:{id:'balises-api',title:'Balises',version:'1.0.0',description:'Service de démonstration',status:'planned'},
  source:{id:'balises-adoption',authority:'declared'},basis,decision:piece('balises.decision.json')})
JS
cible=(--target-root "$P" --adapter structured --adopt-reference
  --definition descriptions/balises.adoption.json --out descriptions/balises.target.json)
bun run compile:backend-contract "${cible[@]}" --dry-run > "$T/cible.json"
cat "$T/cible.json"
```

Vérifie `adopt_reference` et `basis_reading`. Sur `OBS_*`, vérifie les chemins
relatifs, les deux empreintes et le statut de la référence. N’édite jamais un
contrat compilé.

- Construction après revue : `bun run compile:backend-contract "${cible[@]}" --apply "$(plan_id_lu cible)"`.
- Plans seuls : `apercu_contrat cible "${cible[@]}"`.

Exécute `cat "$P/$CIBLE"`. Reprends les identifiants **normalisés** des opérations,
leurs méthodes, sécurité et modèles de réponse. Ne les déduis pas des titres.

## 4 Décrire la page et ses deux opérations

Si tu arrives directement ici, initialise [les variables](#0-repérer-les-entrées)
et choisis un identifiant de page inédit (`page_` et 16 chiffres hexadécimaux).

Dans la source 1.4, ajoute la cible à `backend_contracts` **sans** `sha256`
(l’atelier le lit), puis les seules opérations protégées nécessaires au
protocole indiqué par `session.protocol_ref.snapshot_uri`. Reprends leurs six
valeurs exactes. Garde un protocole partagé si toutes les expériences doivent
évoluer ensemble. Pour l’exercice, écris une variante et laisse les originaux
intacts. Le bloc suppose une cible neuve, en JSON, avec deux opérations
authentifiées par le même schéma Bearer.

Pour une **cible existante**, ignore la comparaison à `cible.json` et le
`push` dans `backend_contracts`. Dans la boucle, sélectionne les opérations
protégées de la page encore absentes du protocole. Utilise la fiche réelle
comme preuve. Pour une source YAML, lis-la avec `require('yaml').parse` depuis
l’atelier. Réécris-la avec `require('yaml').stringify(c, {aliasDuplicateObjects:false})`
pour éviter les alias refusés. Pour une page statique,
ajoute seulement la page et son identifiant, sans opérations ni définitions.

### Droits du menu

Vérifie le chemin permis et l’entrée de menu. Dans l’exercice, la commande
n’exige aucun droit supplémentaire (`none`). Si le
service fournit des actions, renseigne `menu.actions_pointer` dans le
protocole (exemple `/actions` vers un tableau de chaînes de chaque entrée).
La permission est `/chemin#action`. Reprends la casse exacte du service.
Si le nom manque, fais compléter sa description à la source avant de
poursuivre cette action. Ne déduis rien du libellé ni de l’opération HTTP.

Si le service exige par exemple `/balises#sync` pour ouvrir une page **et**
exécuter sa commande, écris dans la conception :

- `pages[].access` → `{mode:'authorized',permissions:['/balises#sync']}`.
  Si la liste reste consultable sans ce droit, garde-la `authenticated`
  seulement si ses opérations le permettent. La page doit couvrir tous les
  droits imposés par leurs contrats.
- `pages[].actions[].authorization` de la commande `backend` →
  `{mode:'required',permissions:['/balises#sync'],denied_behavior:'hide',evidence:[{source_id:'choix-balises',locator:'/decision'}]}`.
  Cite la preuve réelle du droit. Une navigation reste en `mode:'none'`
  (lien filtré au §7).

### Gestes permis sur un élément

Le droit du menu dit ce que la personne peut faire en général. Si un geste
dépend aussi de l’élément (sa date, son état, son auteur), le service joint à
chaque élément la liste des gestes permis à cette personne, par exemple
`"actions": ["annuler"]`, avec les noms du menu. Projette cette liste de chaînes
dans `read_model.fields` et montre le bouton si le geste y figure. Ne recopie
jamais la condition dans l’écran. Si la liste manque au contrat, fais-la ajouter
par le service. Il refait le calcul au moment du geste : après un refus parce que
l’élément a changé, relis-le.

### Étape obligatoire après la connexion

Dans le protocole, ajoute `stages[]` avec un `id`, un `predicate` sur la réponse
de connexion (par exemple `/data/sujet/accordLe`, `operator: 'is-null'` pour
un champ requis et nullable) et une `completion`. Dans `completion`, indique
`producer: {operation_ref, response_status, result_model_id}` et
`effect: 'acknowledge'`. Si le succès dépend d’un booléen requis et non nul,
ajoute `result_condition: {pointer: '/error', equals: false}` selon le contrat.

Dans la source 1.4, ajoute la page `authenticated` à `page_ids` de l’expérience.
Déclare sa lecture dans `loads` et son action `backend` d’acceptation dans
`actions`. Cette action vise l’opération du `producer`, authentifiée et sans
permission supplémentaire (`authorization: {mode: 'none'}`). Inscris les deux
opérations dans `protected_operations`.
Dans `experiences[].session.stages`, relie le même `id` avec
`{id, page_id, completion: {page_id, action_id}}`. Les deux `page_id` désignent
la page de l’étape, distincte de celles de connexion et d’accueil.

Dans chaque `result_model.fields`, projette via `source_field` le premier
champ du pointeur utilisé par le protocole (ici `data` à la connexion, `error`
à l’acceptation). Publie le plan et la composition de la page (§6). Son `submit`
laisse le socle vérifier la condition et ouvrir la destination suivante.
Angular souscrit à l’Observable, React attend la promesse. Essaie aussi une
URL protégée directe pendant l’étape et une réponse d’acceptation refusée.

### Lecture et relecture

Pour une liste, vise le modèle terminal dans `data_bindings` et garde
`field_names: []`. Utilise le modèle du tableau s’il est nommé, ou celui de
l’élément pour un tableau déclaré en ligne. Si les lignes sont sous `/data`,
indique `source_path: ["data"]` dans la liaison et `items_pointer: "/data"`
dans le `result` de la lecture. Projette les champs utiles dans `read_model.fields`.

Pour lire un champ sous un `data` nullable, vise le modèle de l’enveloppe
avec `field_names: []` et omets `source_path`. Dans la définition de lecture,
écris `result: {kind: 'object'}` et projette par exemple
`{name: 'texte', source_pointer: '/data/texte'}` dans `read_model.fields`.
`record_pointer` exige des objets requis et non nuls. Avec `source_pointer`,
`data: null` donne `texte: null`. Un parent absent permis par le contrat donne
`undefined`. Lis le champ dans `record()` en Angular ou `record` en React.
Prévois `absent_text` pour les valeurs manquantes.

**Un HTTP 200 peut cacher un refus métier ?** Projette le témoin déclaré
(par exemple `error`) dans `result_model.fields`. Mets
`execution.invalidation.mode` à `none` et retire `invalidates_load_ids` de
l’action avant publication. `caller-declared` exige une lecture cible et
la relirait même sur `error: true`.

### Exemple sans droit supplémentaire

```bash
node <<'JS'
const {P,D,T,SOURCE,EXP,CIBLE,PAGE:id}=process.env, fs=require('node:fs')
const read=file=>JSON.parse(fs.readFileSync(P+'/'+file))
const hash=file=>require('node:crypto').createHash('sha256').update(fs.readFileSync(P+'/'+file)).digest('hex')
const save=(file,obj)=>fs.writeFileSync(D+'/'+file,JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
const c=read(SOURCE), e=c.experiences.find(x=>x.id===EXP), api=read(CIBLE)
const protocol=read(e.session.protocol_ref.snapshot_uri), contract_id=api.contract.id
if(hash(CIBLE)!==require(T+'/cible.json').output_sha256) throw Error('cible différente')
c.backend_contracts.push({id:contract_id,role:'target',snapshot_uri:CIBLE})
for(const {id:operation_id,service_id,method,path,access} of api.operations){
  const [security_scheme_id,...others]=access.security_scheme_ids
  if(access.mode!=='authenticated'||!security_scheme_id||others.length) throw Error(operation_id)
  protocol.protected_operations.push({contract_id,service_id,operation_id,method,path,security_scheme_id})
}
save('balises.session.json',protocol)
e.session.protocol_ref.snapshot_uri='descriptions/balises.session.json'
const snapshot_uri='descriptions/balises.decision.json'
c.sources.push({id:'choix-balises',kind:'project-brief',snapshot_uri,sha256:hash(snapshot_uri)})
const operation_ref={contract_id,operation_id:'lister'}
const element=(kind,content,action_ids=[],data_binding_ids=[])=>({
  id:kind,kind,content,accessible_name:content,control_ids:[],action_ids,data_binding_ids})
e.page_ids.push(id)
c.pages.push({id,title:'Balises',path:'/balises',purpose:'Consulter et synchroniser les balises',
  experience_ids:[EXP],access:{mode:'authenticated',permissions:[]},initial_state_id:'loading',
  states:['loading','ready','empty','error','success'].map((kind,i)=>{
    const description=['Chargement','Liste prête','Aucune balise','Échec','Synchronisation réussie'][i]
    return {id:kind,kind,description,announcement:description}
  }),controls:[],evidence:[{source_id:'choix-balises',locator:'/decision'}],
  loads:[{id:'liste',operation_ref,parameter_bindings:[],loading_state_id:'loading',
    success_state_id:'ready',empty_state_id:'empty',error_state_id:'error'}],
  data_bindings:[{id:'lignes',operation_ref,response_status:200,model_id:'get-balises-200',
    field_names:[],visible_in_state_ids:['ready']}],
  actions:[{id:'synchroniser',kind:'backend',label:'Synchroniser',description:'Actualiser les balises',
    operation_ref:{contract_id,operation_id:'synchroniser'},authorization:{mode:'none'},
    available_in_state_ids:['ready','empty'],input_bindings:[],invalidates_load_ids:['liste'],
    success_state_id:'success',error_state_id:'error'}],
  regions:[{id:'main',role:'main',accessible_name:'Balises',elements:[
    element('heading','Balises'),element('list','Liste des balises',[],['lignes']),
    element('action-group','Synchronisation',['synchroniser'])]}]})
save('balises.source.json',c)
console.log(c.pages.length,protocol.protected_operations.length)
JS
conception=(--target-root "$P" --source descriptions/balises.source.json --out "$SORTIE")
bun run compile:application-design "${conception[@]}" --dry-run > "$T/conception.json"
cat "$T/conception.json"
```

Attendu : sept pages, deux protections de plus, un `plan_id` et la bonne
`output`. `APP_SESSION_BINDING` : vérifie le protocole réellement référencé,
la méthode, le chemin, le service et le schéma. `EXTERNAL_DESIGN_CONTRACT_DIGEST` :
enlève l’empreinte de `backend_contracts[]` uniquement. Conserve celle des
preuves `sources[]`, recalculée si la fiche change.

**Filtre obligatoire dès l’ouverture** (par exemple `mine=true`) : un plan de
conception accepté ne prouve pas que la composition envoie la valeur. Elle
initialise une liaison de route vers un paramètre de **chemin** de même type.
Pour une constante de requête, vérifie après liaison le rapport du client et
son entrée typée sous `@socle-client/<app>/<groupe>`. Si le client public permet
cet appel, utilise-le directement avec le filtre dès le premier chargement,
sans monter une composition qui chargerait sans filtre. Sinon, signale le blocage. Vérifie la première requête
au navigateur. [Limites des routes](../adr/0110-pages-parametrees.md).

### Définitions

Prépare `lecture-balises.json` et `action-balises.json`. Contrairement à la conception,
elles épinglent la cible par `uri`, `id`, `version` et `sha256`.
Pour une action composée, déclare chaque valeur envoyée dans `input_bindings`
avec sa provenance (saisie, champ de ligne ou valeur de route).

```bash
node <<'JS'
const {P,D,CIBLE:uri}=process.env, fs=require('node:fs')
const bytes=fs.readFileSync(P+'/'+uri), {id,version}=JSON.parse(bytes).contract
const backend_contract={uri,id,version,sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')}
function definition(file,kind,schema_version,op,name,fields){
  const obj={schema_version,kind,feature:{id:'balises-'+op,name,description:name},backend_contract,
    operations:[{id:op,operation_ref:{operation_id:op},success_response_status:200,...fields}]}
  fs.writeFileSync(D+'/'+file+'.json',JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
}
definition('lecture-balises','list-query','2.0.0','lister','Lister les balises',{
  read_model:{id:'ligne',description:'Balise',fields:[{name:'label',source_field:'label'}]},
  execution:{cache:{mode:'bypass'},concurrency:'latest-wins',cancellation:{on_superseded:true,on_destroy:true},
    retry:{mode:'none'},stale_data:{on_reload:'preserve',on_error:'clear'}}})
definition('action-balises','action-request','2.1.0','synchroniser','Synchroniser',{
  request_body:'none',input:{fields:[]},error_presentations:[],
  result_model:{id:'bilan-sync',description:'Bilan',fields:[{name:'total',source_field:'total'}]},
  execution:{concurrency:'reject-while-pending',retry:{mode:'none'},idempotency:{mode:'none'},
    invalidation:{mode:'caller-declared'},post_success:{mode:'none'}}})
JS
```

**Contrôle sans coque** des deux fichiers. Il
valide les schémas et les projections, sans tester le raccordement à la session.

```bash
node --input-type=module <<'JS'
import {readFileSync as read} from 'node:fs'
import {validateJsonSchema} from './tools/generator-platform/validate-ir.mjs'
import {compileListQueryV2ExecutionModel as lecture} from './tools/generator-platform/core/list-query-v2-compiler.mjs'
import {compileActionRequestV2ExecutionModel as action} from './tools/generator-platform/core/action-request-v2-compiler.mjs'
for(const [nom,compiler] of [['lecture',lecture],['action',action]]){
  const definition=JSON.parse(read(process.env.D+'/'+nom+'-balises.json'))
  const schema=JSON.parse(read('tools/generator-platform/schemas/'+definition.kind+'-definition-v2.schema.json'))
  const errors=validateJsonSchema(definition,schema)
  if(errors.length) throw Error(errors.join('\n'))
  const uri=definition.backend_contract.uri
  console.log(compiler({definition,profile:'external',backendContractUri:uri,
    backendContractDocument:read(process.env.P+'/'+uri)}).kind)
}
JS
```

Attendu : `list-query-execution-model` et `action-request-execution-model`.
Sur `unresolved wire field`, suis le modèle des **lignes** dans la cible,
vérifie l’enveloppe et le nom exact du champ. Sur doublon de statut, garde une
seule présentation par erreur.

- **Plans seuls, arrête-toi ici.** Tu as trois plans et deux modèles contrôlés.
  Ne lie jamais un aperçu. Pour construire, reprends dans le produit à l’étape 0
  avec les chemins définitifs et recalcule les plans depuis la référence.
- **Coque juste créée** avec cette conception déjà liée, passe à
  [la publication des opérations](#6-publier-dans-le-socle).
- **Application existante**, publie la conception revue au chemin du manifeste.

```bash
bun run compile:application-design "${conception[@]}" --apply "$(plan_id_lu conception)"
```

`Publiée` ou `Déjà publiée` et empreinte du plan attendues. Conserve la nouvelle
source pour la prochaine évolution. `SOURCES_A_LIER` annonce l’étape suivante.

## 5 Lier avant de générer

Sur macOS, si `sandbox-exec` échoue avec le code 71 dans un bac à sable
imbriqué, demande la relance autorisée de la commande concernée (par exemple
`extract:messages`) hors du bac parent. Garde la protection interne.

Le plan des applications exige les dépendances du produit.
Si nécessaire, lance `(cd "$P" && bun install --frozen-lockfile --ignore-scripts)`.
Si le verrou est refusé, vérifie les versions du produit. Conserve le verrou.

Après ajout de page, extrais les textes de conception au chemin lié. Relis
`catalog_uri` et les modifications avant le second appel. Complète les
traductions manquantes dans le catalogue indiqué. Pour un simple changement
d’atelier, commence directement par la mise à jour.

```bash
textes=(bun run extract:messages --target-root "$P" --app "$APP")
"${textes[@]}" --dry-run > "$T/textes.json"
cat "$T/textes.json"
```

Après revue du plan

```bash
"${textes[@]}" --expect-plan "$(plan_id_lu textes)"
```

La mise à jour traite **toutes** les applications. Vérifie `sources`, `pages`,
`files`, `interface_seeds` et `interface_orphans` avant de publier. Si le plan
oublie la page, compare `SORTIE` à `design_ref.path`. Une variante non liée ne
change rien. Si `TEXTS_MESSAGES_MISSING`, reprends l’extraction ci-dessus.

```bash
maj=(bun run update-app --target-root "$P")
"${maj[@]}" --dry-run > "$T/maj.json"
cat "$T/maj.json"
```

Après revue du plan

```bash
"${maj[@]}" --expect-plan "$(plan_id_lu maj)"
```

- Si le plan affiche `kind: workspace`, relis la racine, les versions, le verrou
  et les applis rattachées. Après application, réinstalle à neuf, sinon Bun
  garde d’anciens paquets que la suite refuse :
  `(cd "$P" && rm -rf node_modules && bun install --frozen-lockfile --ignore-scripts)`.
  Rejoue ensuite `"${maj[@]}" --dry-run`. Pour changer la destination dans le plan d’espace,
  ajoute `--github-repository org/depot` ou `--review-owner compte` aux deux appels.
- `update without change` signifie que le produit est à jour.
- Lis aussi la sortie d’erreur, **même si le code vaut 0**. Attends
  `RAPPORT_INTERFACE: VERT`. Rouge `interface` : corrige la page indiquée.
  Rouge `coque` ou `socle` : signale le diagnostic exact, ne retouche pas
  le généré. `PLANS_DE_PAGE: À REPUBLIER` : reprends le plan et la composition
  du §6 pour chaque page nommée. Après interruption, lance
  `bun run recover:application-update --target-root "$P"`.
- Vérifie `apps/$APP/.atelier/pages/$PAGE.json` et
  `libs/$APP-socle/src/session/service-endpoints.ts`. Lis
  `cat "$P/libs/$APP-socle/src/client/client-report.json"`. Cherche les deux
  identifiants, leur statut et `unread_fields`. Un refus du client par défaut
  peut concerner sa projection. Vérifie la définition explicite au §6.
  `CLIENT_SESSION_COVERAGE` ou `service endpoint is not declared by the session shell` :
  reviens à la cible et au protocole du §4, recompile et lie avant de réessayer.
  Pour une simple actualisation, vérifie les pages touchées au §7.

### Saisie en dictionnaire

Pour une saisie comme `modesParBalise` (`Readonly<Record<string, readonly string[]>>`),
fais préciser le type des valeurs dans le contrat serveur. La composition
refuse de lier un dictionnaire à un contrôle. Garde la page et ses lectures dans
la conception et utilise la façade de commande générée par le client. Repère
son module dans `client-report.json` (`status: 'rendered'`), puis lis le type
de `submit` dans l’export de `@socle-client/<app>/<groupe>`. Si le type est
`JsonValue`, valide le dictionnaire selon la règle produit avant d’envoyer.
En édition, conserve les clés hors des choix affichés et les listes vides valides.

Projette les choix avec une lecture dédiée. Si les lignes sont sous `/data`,
reprends la liaison de liste du §4 avec `result.kind: 'list'`. Dans
`read_model.fields`, projette par `source_field` le `code`, le `label` et la
liste de chaînes `modes`. Utilise les codes déclarés pour former le dictionnaire.
Si `unread_fields` signale un champ utile, publie cette définition au §6.

Avant `submit`, vérifie les droits prévus à partir de la session et traite le
résultat avant toute relecture. Angular fournit et injecte la source et la
façade, puis souscrit à `submit(input)`. React utilise `use<Nom>Facade()` et
attend `submit(input)`.

Après un refus, lis `facade.error()` en Angular ou `facade.getSnapshot().error` en React.
Un corps déclaré et valide est disponible dans `diagnostic.response`.
Si le contrat fictif déclare `corrections.nom` pour le 422, vérifie `response?.status === 422`.
Associe alors `response.body.corrections.nom` au champ Nom et relie son message avec `aria-describedby`.
Garde le diagnostic générique comme message de formulaire si le corps est absent.

## 6 Publier dans le socle

Saute les paires sans objet. Une page statique va directement au §7.
Exécute chaque paire séparément. Le premier appel écrit le plan dans `T`.
**Lis-le avant le second**, qui doit annoncer la publication ou son rejeu.
Sur `publication without change`, vérifie la sortie existante et réutilise-la.
Sur `APP_SOURCES_STALE`, reprends le §5. Sur interruption d’une publication, lance
`bun run recover:application-publication --target-root "$P" --app "$APP"`.

```bash
lecture=(bun run generate:list-query --target-root "$P" --app "$APP" --definition descriptions/lecture-balises.json)
"${lecture[@]}" --dry-run > "$T/lecture.json"
cat "$T/lecture.json"
```

Après revue du plan

```bash
"${lecture[@]}" --apply "$(plan_id_lu lecture)"
```

Sous `libs/$APP-socle/src/`, attends `queries/lister/execution-model.json`.
Sur `LIST_QUERY_EXTERNAL_EXECUTION`, reprends le bloc `execution` du §4.

```bash
action=(bun run generate:action-request --target-root "$P" --app "$APP" --definition descriptions/action-balises.json)
"${action[@]}" --dry-run > "$T/action.json"
cat "$T/action.json"
```

Après revue du plan

```bash
"${action[@]}" --apply "$(plan_id_lu action)"
```

Attends `actions/synchroniser/execution-model.json`. En cas d’écart de contrat,
recopie l’URI et recalcule le SHA-256 de la cible **publiée**. Pour chaque page signalée dans
`dependent_pages`, refais aussi les deux paires suivantes.

```bash
page=(bun run compile:page-execution-plan --target-root "$P" --app "$APP" --page "$PAGE")
"${page[@]}" --dry-run > "$T/page.json"
cat "$T/page.json"
```

Après revue du plan

```bash
"${page[@]}" --apply "$(plan_id_lu page)"
```

Le contrat de page et les deux modèles donnent
`pages/$PAGE/plan/page-execution-plan.json`. Vérifie `query_nodes` (`liste`),
`command_nodes` (`synchroniser`) et `invalidates` (`liste` ici, vide en mode `none`). Sur `publish it` ou
`keep one`, rétablis une définition publiée unique par opération.

```bash
composition=(bun run generate:page-composition --target-root "$P" --app "$APP" --page "$PAGE")
"${composition[@]}" --dry-run > "$T/composition.json"
cat "$T/composition.json"
```

Après revue du plan

```bash
"${composition[@]}" --apply "$(plan_id_lu composition)"
```

Le plan publié donne `pages/$PAGE/composition/src/index.ts`. Sur
`page execution plan is stale`, recompile le plan après la dernière opération.
Les nœuds sont indépendants, sans ordre d’exécution implicite. Sur
`PAGE_MIXED_READ_PERMISSION`, vérifie la projection des droits du menu.
Sans couverture compatible, garde le droit et signale le blocage.

## 7 Dessiner et essayer

Avant de dessiner, lis les
[règles d’écran](../../conventions/references/regles-ecran.md), aussi livrées
avec le produit, et adapte-les à l’écran. Dans ta remise, indique les repères
dont tu t’écartes et pourquoi.

Si tu arrives directement ici, initialise [les variables](#0-repérer-les-entrées)
avec l’identifiant de la page. Travaille dans `libs/$APP-interface/src/pages/$PAGE/`. Pour corriger un écran,
reproduis d’abord le défaut et conserve un test. Repère la page par son chemin
dans la conception, garde son export et lis son API publique. Aucun changement
de contrat pour un défaut de dessin.

```bash
ls "$P/libs/$APP-interface/src/pages/$PAGE"
cat "$P/libs/$APP-socle/src/pages/$PAGE/composition/src/index.ts"
```

Pour l’exemple, utilise `import { page_ba115e0000000001 as balises } from "@socle/session-observatory"`.
Si l’index est vide (`export {}`) alors qu’une composition est attendue,
vérifie sa publication. Ne modifie aucun index généré.

- Angular : dans `page.component.ts`, conserve `PageComponent` et son HTML
  voisin. Ajoute `providers: [...balises.PAGE_COMPOSITION_PROVIDERS]` au
  composant et `readonly page = inject(balises.PageComposition)` à la classe.
  Affiche `page.liste.state()` et les `label` de `page.liste.items()`.
  Au clic autorisé, souscris à `this.page.synchroniser.submit({})` avec
  traitement d’erreur et fin à la destruction. Sans souscription, rien ne part.
- React : dans `page.tsx`, garde `Page`, appelle
  `const page = balises.usePageComposition()` au sommet. Lis `page.liste.items`,
  attends la promesse de `page.synchroniser.submit({})` et traite le rejet.
- L’entrée charge déjà la liste. Rends chargement, vide, échec avec reprise,
  lignes et retour de synchronisation selon la fiche du projet. Bloque les
  doubles envois. L’exemple relit automatiquement après succès.
- Avec le refus métier du §4, attends le résultat de `submit`. Seulement si
  `result.error === false`, relance la lecture. Sur refus, signale l’échec.
- Pour continuer après `load(input)` ou `reload({})`, observe `state` et les
  données du nœud dès le lancement. La commande confirme le déclenchement
  avec `undefined`. En Angular, souscris à la commande et observe les signaux
  `state()` et `items()` ou `record()`. En React, appelle la commande et observe
  le nouvel instantané de `usePageComposition()`. Poursuis sur le `success`
  de la lecture en cours avec ses nouvelles données. Traite `empty` et `error`.
  Écarte les données conservées pendant `loading` ou `reloading`, et annule
  la suite si la lecture est remplacée ou si la page est quittée.
- Pour le bouton, consulte `page.synchroniser.authorized()` en Angular,
  `page.synchroniser.authorized` en React. Applique `deniedBehavior`
  directement (si `hide`, masque le bouton sans comparer cette constante
  à `disable` dans le gabarit strict). Affiche un lien protégé seulement si
  `session.destination(pageId) === null`. Depuis `@socle/<app>`, utilise
  `inject(ApplicationSession)` en Angular, `useApplicationSession()` et
  `useSessionSnapshot()` en React pour suivre les changements.
- Angular, marque les textes `i18n` avec description et identifiant.
  Nomme les interpolations dès la source (`MESSAGE_PLACEHOLDER_UNNAMED`
  même après extraction Angular réussie) comme `{{ numero // i18n(ph="numero") }}`
  et en majuscules dans `$localize` comme `` $localize`:Numéro@@ficheNumero:Fiche ${numero}:NUMERO:` ``.
  Rejoue l’extraction du §5. React, ajoute les messages au catalogue et
  utilise `m`. Après traduction, rejoue la mise à jour du §5, puis reviens aux
  contrôles ci-dessous. Sur
  `MESSAGE_CODE_STALE`, réextrais le code courant. Pour le cadre, conserve
  connexion, déconnexion, avis de session et accès au contenu. Utilise
  `frame.anchor('section')` pour les ancres.

Garde le banc d’essai externe et ses imports (dont `esbuild`) dans `T`.
Un dossier à la racine du produit ou un import non déclaré même sous
`descriptions/` peut faire échouer `check:workspace`. Pour un essai Angular
isolé avec esbuild, charge `@angular/compiler` avant le module compilé.

Lance depuis l’atelier. Corrige chaque échec avant de poursuivre. Cherche le diagnostic exact dans les
[règles d’interface](./regles-interface.md).

```bash
(cd "$P" && bun run lint && node node_modules/nx/dist/bin/nx.js run-many -t typecheck --skipNxCache &&
  bun run test && bun run build && bun run format:check)
bun run check:frame --target-root "$P" --app "$APP" --details
```

Attends des contrôles verts et une construction de production fraîche.
`check:frame` joue le cadre avec un service simulé. S’il refuse une construction
ancienne, reconstruis après la dernière modification.

### Jouer toutes les pages dans le produit

Depuis la racine du produit, installe Chromium avec
`bunx playwright install chromium`, construis avec `bun run build`, puis lance
`bun run test:pages`. `bunx tsc -p tsconfig.e2e.json` vérifie les types des
parcours. `tmp/pages/bilan.json` indique les essais dus et terminés.
`bun run test:pages --list` affiche la découverte. Pendant l’écriture,
`bun run test:pages faq.e2e.ts --grep 'ouvrir sa réponse'` joue la sélection.
Ajoute `--headed` pour voir Chromium. Ces essais partiels ne produisent pas de
bilan. `bun run verify` et la CI requièrent la suite entière.

**Ce que l’atelier contrôle.** Le navigateur ouvre chaque page dans les langues
déclarées, à 360, 768 et 1280 pixels, en clair puis en sombre. Il vérifie la
navigation, les droits de route, les erreurs, la politique de sécurité, le
trafic, le débordement, l’accessibilité et le repère clavier. En réussite, le
simulateur prend un exemple du projet ou fabrique une réponse depuis le contrat.
S’il ne peut pas la fabriquer, il indique l’opération et le champ à renseigner.

**Ce que l’application éprouve.** Écris des essais `*.e2e.ts` sous
`libs/<app>-interface/src/`. Importe `test` et `expect` depuis
`@socle-testing/<app>`. Choisis les gestes et leurs effets visibles, par exemple
une liste filtrée, une date formatée, une liste vide ou une erreur après un
choix.

```ts
import { test, expect } from '@socle-testing/mon-app';

test('Une adhésion refusée reste à terminer', async ({
    page,
    connecter,
    ouvrir,
    servir,
    refuser,
}) => {
    await connecter({ due: 'adhesion', paths: ['/catalogue'] });
    const valider = page.getByRole('button', { name: 'Valider mon adhésion' });

    refuser('club/valider-adhesion', { statut: 422 });
    await valider.click();
    await expect(page.getByText('Adhésion refusée')).toBeVisible();

    servir('club/valider-adhesion', { exemple: 'adhesion.exemple.json' });
    await valider.click();
    await expect(page.getByRole('heading', { name: 'Bienvenue' })).toBeVisible();

    await ouvrir('page_0000000000000002');
    await expect(page.getByRole('heading', { name: 'Fiche du club' })).toBeVisible();
});
```

Sous `src/essais/`, partage une aide avec `import { remplir } from './commun';`.
Les fichiers `.ts` d’aide suivent les interdits des parcours et peuvent importer
leur socle d’essai et d’autres aides du même arbre. Déclare les tests et garde les
assertions qui comptent après la réponse dans le fichier `.e2e.ts`.

Applique les [cinq règles d’écriture des parcours](#cinq-règles-décriture-des-parcours).

Après avoir ouvert un menu, une fenêtre ou un état d’erreur, appelle
`await verifierVisuel()` depuis la fixture. Il applique les mesures de débordement
et le contrôle axe de la matrice à l’écran courant, sans déplacer le focus.

Pour préparer une déconnexion depuis une étape, utilise la fixture
`preparerDeconnexion` avant le clic. `without` peut retirer plusieurs droits et
`subject` règle les valeurs scalaires déclarées dans le sujet de la session.

```ts
await connecter({ due: 'adhesion', without: ['ajouter', 'retirer'], subject: { id: 12 } });
preparerDeconnexion();
await page.getByRole('button', { name: 'Se déconnecter' }).click();
await expect(page).toHaveURL(/\/connexion$/);
```

Dans cet exemple fictif, la page fille hérite du chemin `/catalogue`.
L’opération annonce un refus HTTP 422 et l’exemple de réussite est dans
`libs/mon-app-interface/src/essais/adhesion.exemple.json` :

```json
{
    "contrat": "club",
    "operation": "valider-adhesion",
    "statut": 200,
    "corps": { "adhesionValidee": true }
}
```

Pour un refus métier renvoyé en HTTP 200, utilise le corps attendu par le
produit. Le simulateur applique la condition de réussite déclarée dans la
liaison, si elle existe. Sinon, ajoute `issue: 'refus'` à l’appel à `servir`.
Chaque écriture utilisée doit être réellement envoyée avec les deux issues.
Une assertion doit réussir après chaque réponse, même si son attente commence
avant. Une lecture en HTTP 5xx compte comme une erreur éprouvée, même hors
contrat. Une lecture sans essai d’erreur et une liste sans essai de vide donnent
des avertissements nommés.

`servir('club/valider-adhesion', { issue: 'coupure' })` perd la réponse après
réception. Vérifie le blocage d’un nouvel envoi et le nombre de requêtes dans
`appels`. La coupure ne couvre aucun des deux résultats HTTP de l’écriture.

Garde un fichier par exemple, avec des données fictives. Le simulateur fabrique
les identifiants d’adresse et reprend ceux des exemples quand ils sont fournis.
`parametres` règle l’adresse d’une page paramétrée. `requete` et `chemin` ciblent
une requête particulière. Un ancien nom de paramètre fait échouer l’exemple.
`decodeur` peut désigner une lecture publiée, `projection` la valeur décodée
attendue et `rejet` le champ que le décodeur doit refuser.
`EXEMPLE_NON_DECODE` indique qu’aucun décodeur n’a contrôlé le corps.

Pour le test métier,
reprends `apps/$APP/proxy.local.example.json` dans un fichier **hors produit**.
Renseigne tous les services avec leurs adresses de test autorisées
(`http://hôte:port/chemin/`, barre finale obligatoire). Pour le préfixe `ob`,
utilise `OB_DEV_PROXY_FILE`. Vérifie le nom dans `apps/$APP/proxy.conf.mjs`.
Sans cette variable, aucun service n’est relayé. L’essai au-delà des plans nécessite des
services simulés pour la session et les balises. Aucun appel réel sans autorisation.

```bash
cp -n "$P/apps/$APP/proxy.local.example.json" "$T/proxy.local.json"
# Renseigne les adresses dans cette copie avant le démarrage Angular
export OB_DEV_PROXY_FILE="$T/proxy.local.json"
(cd "$P" && node node_modules/nx/dist/bin/nx.js run "$APP:serve")
```

Pour React, utilise le serveur Vite du produit depuis le dossier de la coque
(`cd "$P/apps/$APP" && ../../node_modules/.bin/vite`), avec la même variable.
Au navigateur, ouvre l’adresse affichée. Vérifie au clavier et sur écran
étroit, puis contrôle le réseau. Avec le chemin permis, l’ouverture de
`/balises` montre « Nord » si le GET répond `[{"label":"Nord"}]`. Le POST
sans corps renvoie par exemple `{"total":1}`. Un clic produit un POST puis un GET
après succès seulement. Essaie liste vide, échec, nouvelle tentative, refus
de droit et session expirée. Sans chemin permis, même l’URL directe doit
refuser l’accès. Rejoue aussi une page existante. Consigne version, scénarios,
résultats et limites. Fais essayer la page au propriétaire.

## Fautes surprises

- Nouveau module ou gros changement → 24 fautes, quatre groupes de six, chacun sur six écrans distincts.
- Droits, connexion, envoi ou suppression → 4 à 8 fautes, même pour un petit changement, sur des écrans indépendants par groupe.
- Donne le code et la fiche à un agent neuf. Dis-lui « Sans lire les essais ni leur historique, choisis des fautes plausibles, visibles ou qui changent l’envoi. »
- Couvre droits, cible, données, erreurs et reprises, listes et filtres, saisie, double envoi, sortie, vide/panne, clavier, téléphone et bornes.
- Une faute qui bloque la connexion ou le cadre rougit les autres écrans. Mets-la dans un groupe où elle ne cache rien.
- Gravité → `grave` si une donnée, une cible ou un droit est faux, montré à tort ou perdu sans que la personne le sache ; `moyenne` si elle est gênée ou mal informée mais peut s’en rendre compte ; `légère` pour le confort.
- Gèle avant de jouer un tableau JSON sous `tmp/`. `groupe` va de 1 à 4, `origine` est unique dans le fichier. Exemple →
  `[{ "numero": 1, "groupe": 1, "fichier": "libs/mon-app-interface/src/pages/page_1/page.component.ts", "origine": "ligne.id", "fautif": "lignes[0].id", "regle": "Modifier la ligne choisie", "effet": "Une autre fiche est modifiée", "gravite": "grave" }]`
- Commit propre et Chromium installé. Lance `bun run test:fautes tmp/fautes.json`. Limite de 30 min, abaissable par `--limite-minutes`.
- Lis le bilan sous `tmp/`, puis les essais. Juge chaque faute. Le premier message peut cacher la cause, garde la sortie complète. Si deux fautes ont pu se masquer, rejoue la faute seule dans un autre passage.
- Ajoute un essai par faute grave ou moyenne manquée. Pour une moyenne, la personne qui relit peut accepter une raison écrite de l’écarter.
- Suis les [cinq règles d’écriture](#cinq-règles-décriture-des-parcours). Prouve chaque essai ajouté rouge avec la faute et vert sans elle.
- Parcours existant modifié → rejoue aussi les fautes qu’il détectait déjà. En renforcer un peut en faire perdre une autre.
- Dans la PR, joins le tableau des fautes, parcours ou manques et suites données. Le pourcentage est indicatif.

## Cinq règles d’écriture des parcours

- Agis sur une ligne qui en a une avant et deux après. Exemple → modifie la deuxième de quatre lignes et vérifie son identifiant dans `appels`.
- Sélectionne au moins deux options quand l’écran le permet. Exemple → coche deux droits et vérifie que les deux partent.
- Change d’avis après un premier choix. Exemple → change de catégorie et vérifie que l’ancien sous-choix a disparu de l’envoi.
- Joue les limites. Exemple → envoie zéro, un nom de longueur maximale et un champ facultatif vidé, puis retire la dernière ligne de la dernière page.
- Fournis une donnée incomplète ou illisible et vérifie le blocage. Exemple → joins un fichier illisible, attends l’erreur et vérifie l’absence d’envoi.
