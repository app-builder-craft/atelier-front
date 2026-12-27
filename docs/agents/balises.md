# Balises fictives

Demande d’essai pour l’observatoire fictif du dépôt : « Montre les balises et
permets de synchroniser leur liste. »

Pour cet exercice, le produit déclare le service `balises`, la référence
`balises-ref`, la source `balises-export` et l’environnement `demo` pour
`https://balises.example/api`. La session fournit le chemin et l’entrée de menu
`/balises`. Les deux opérations exigent cette session, sans droit supplémentaire.
Lire les libellés à l’ouverture. Après « Synchroniser », relire la liste en cas
de succès uniquement. Ces faits sont inventés pour l’exercice. Aucun serveur
ne répond à cette adresse d’exemple.

## Point de départ

Depuis l’atelier, dans Bash avec les versions du dépôt, préparer uniquement les
sources d’une application à session. Le dossier temporaire doit être hors Git.
Aucune installation ni coque nécessaire pour les trois plans documentaires.

```bash
export T="$(cd "$(mktemp -d)" && pwd -P)"
export P="$T/produit" APP=session-observatory
espace=(bun run prepare:application-workspace --target-root "$P" --profiles angular-pwa
  --github-repository exemple/observatoire --review-owner relecteur --prefix ob)
"${espace[@]}" --dry-run > "$T/espace.json"
cat "$T/espace.json"
```

Après revue de la destination et des fichiers, matérialiser cet espace fictif.
La fonction de test écrit notamment six pages, leur protocole et la charte.

```bash
"${espace[@]}" --apply "$(node -p 'require(process.env.T+"/espace.json").plan_id')"
node --input-type=module <<'JS'
import {writeExternalSessionDesign} from './tools/generator-platform/test-support/external-session-fixture.mjs'
await writeExternalSessionDesign(process.env.P, 'observatory')
JS
export REV="$(git log -1 --format=%H -- docs/agents/balises.md)"
cat > "$P/descriptions/export.json" <<'JSON'
{
  "openapi":"3.0.3",
  "info":{"title":"Balises","version":"1.0.0"},
  "servers":[{"url":"https://balises.example/api"}],
  "security":[{"session":[]}],
  "components":{
    "securitySchemes":{"session":{"type":"http","scheme":"bearer"}},
    "schemas":{
      "Balise":{"type":"object","required":["label"],"properties":{"label":{"type":"string"}}},
      "Bilan":{"type":"object","required":["total"],"properties":{"total":{"type":"integer"}}}
    }
  },
  "paths":{
    "/balises":{"get":{"operationId":"lister","responses":{"200":{
      "description":"Liste","content":{"application/json":{"schema":{
        "type":"array","items":{"$ref":"#/components/schemas/Balise"}
      }}}
    }}}},
    "/balises/synchroniser":{"post":{"operationId":"synchroniser","responses":{"200":{
      "description":"Bilan","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Bilan"}}}
    }}}}
  }
}
JSON
```

Reprendre au début du parcours « Ajouter un module » dans ce terminal.
