import { operationOrigins } from './projection-origins.mjs';
import {
    text,
    JSON_TYPE,
    isNull,
    onlyConstraint,
    mergeAllOf,
} from './project-schema.mjs';
// Projection de mesure uniquement. Les entrées brutes restent immuables.
import { SIGNATURE } from '../generator-platform/core/atelier-signature.mjs';
import {
    METHODS,
    operationKeys,
    reconcileOperations,
} from './project-variants.mjs';

export function projectContract(input, ID) {
    const doc = structuredClone(input);
    const before = operationKeys(doc);
    const affected = operationOrigins(input);
    const schemaOrigins = new Map();
    const rules = new Map();
    let origin = null;
    function count(reason, n = 1) {
        const record = rules.get(reason) ?? { count: 0, origins: new Set() };
        record.count += n;
        record.origins.add(origin ?? '#');
        rules.set(reason, record);
    }
    const ID_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
    const NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
    const PATH_RE =
        /^\/(?:[A-Za-z0-9._~-]+|\{[A-Za-z_][A-Za-z0-9_]*\})(?:\/(?:[A-Za-z0-9._~-]+|\{[A-Za-z_][A-Za-z0-9_]*\}))*$/;
    const canon = (s) =>
        s
            .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
            .replace(/[^A-Za-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase();
    const enc = (s) => s.replaceAll('~', '~0').replaceAll('/', '~1');
    const dec = (s) => s.replaceAll('~1', '/').replaceAll('~0', '~');
    const PREFIX = '#/components/schemas/';

    doc.components ??= {};
    const comps = doc.components;
    comps.schemas ??= {};
    const schemas = comps.schemas;

    // 1. Noms de schéma : identifiant canonique dérivable et sans collision
    //    (adapters/openapi-adapter.mjs:51-63, 169-183).
    const usedIds = new Set();
    const rename = new Map();
    for (const name of Object.keys(schemas).sort()) {
        origin = PREFIX + enc(name);
        let next = name;
        if (!ID_RE.test(canon(next))) {
            next = `m-${name}`;
            if (!ID_RE.test(canon(next))) next = `m-${usedIds.size}`;
            count('nom de schéma sans identifiant dérivable, préfixé');
        }
        let k = 2;
        const base = next;
        while (usedIds.has(canon(next))) {
            next = `${base}-${k++}`;
            count('nom de schéma en collision après normalisation, suffixé');
        }
        usedIds.add(canon(next));
        schemaOrigins.set(next, origin);
        if (next !== name) rename.set(name, next);
    }
    if (rename.size) {
        const renamed = {};
        for (const [name, schema] of Object.entries(schemas))
            renamed[rename.get(name) ?? name] = schema;
        comps.schemas = renamed;
        const walk = (node) => {
            if (Array.isArray(node)) node.forEach(walk);
            else if (node && typeof node === 'object') {
                if (
                    typeof node.$ref === 'string' &&
                    node.$ref.startsWith(PREFIX)
                ) {
                    const old = dec(node.$ref.slice(PREFIX.length));
                    if (rename.has(old))
                        node.$ref = PREFIX + enc(rename.get(old));
                }
                for (const v of Object.values(node)) walk(v);
            }
        };
        walk(doc);
    }
    const S = comps.schemas;

    function uniqueName(hint) {
        let base = canon(hint).slice(0, 120) || 'modele';
        if (!ID_RE.test(base)) base = `m-${base}`.replace(/-+/g, '-');
        let name = base;
        let k = 2;
        while (usedIds.has(canon(name)) || Object.hasOwn(S, name))
            name = `${base}-${k++}`;
        usedIds.add(canon(name));
        return name;
    }
    const pending = [];
    function hoist(hint, schema, rule) {
        const name = uniqueName(hint);
        S[name] = schema;
        pending.push(name);
        schemaOrigins.set(name, origin);
        count(rule);
        return { $ref: PREFIX + enc(name) };
    }
    function target(ref) {
        let node = S[dec(ref.slice(PREFIX.length))];
        const seen = new Set();
        while (
            node?.$ref &&
            node.$ref.startsWith(PREFIX) &&
            !seen.has(node.$ref)
        ) {
            seen.add(node.$ref);
            node = S[dec(node.$ref.slice(PREFIX.length))];
        }
        return node;
    }
    // Réduit un schéma à une forme que typeRef accepte (adapters/openapi-adapter.mjs:151-167).
    // ctx : 'field' | 'items' | 'param' | 'top'.
    function norm(s, hint, ctx) {
        if (
            s === true ||
            s === undefined ||
            s === null ||
            typeof s !== 'object'
        ) {
            count('schéma non objet (true, absent) → json');
            return JSON_TYPE({});
        }
        if (s.$ref) {
            if (!s.$ref.startsWith(PREFIX)) {
                count('référence non locale → json');
                return JSON_TYPE(s);
            }
            return {
                $ref: s.$ref,
                ...(text(s.description) ? { description: s.description } : {}),
                ...(s.nullable ? { nullable: true } : {}),
            };
        }
        s = { ...s };
        for (const k of ['not', 'if', 'then', 'else'])
            if (s[k] !== undefined) {
                delete s[k];
                count(`mot-clé ${k} retiré`);
            }
        if (s.allOf) {
            if (s.allOf.length === 1) {
                const only = s.allOf[0];
                delete s.allOf;
                count('allOf à un seul membre déplié');
                if (only?.$ref)
                    return norm(
                        {
                            ...only,
                            description:
                                s.description ?? target(only.$ref)?.description,
                            nullable: s.nullable,
                        },
                        hint,
                        ctx
                    );
                s = {
                    ...only,
                    ...s,
                    ...(text(s.description)
                        ? {}
                        : { description: only?.description }),
                };
            } else {
                const merged = mergeAllOf(s, target);
                if (!merged) {
                    count('allOf non fusionnable → json');
                    return JSON_TYPE(s);
                }
                count('allOf fusionné en un objet');
                s = merged;
            }
        }
        for (const key of ['anyOf', 'oneOf']) {
            if (!s[key]) continue;
            const members = s[key];
            if (members.every(onlyConstraint)) {
                delete s[key];
                count(`${key} de contraintes seules retiré`);
                continue;
            }
            const nonNull = members.filter((m) => !isNull(m));
            if (nonNull.length === 1) {
                const hadNull = nonNull.length !== members.length;
                const rest = { ...s };
                delete rest[key];
                count(
                    hadNull
                        ? `${key} [T, null] → T nullable`
                        : `${key} à un seul membre déplié`
                );
                const one = nonNull[0];
                const mergedOne = one?.$ref
                    ? {
                          $ref: one.$ref,
                          description:
                              s.description ?? target(one.$ref)?.description,
                      }
                    : {
                          ...one,
                          ...(text(s.description)
                              ? { description: s.description }
                              : {}),
                      };
                if (hadNull || s.nullable) mergedOne.nullable = true;
                if (rest.properties && !mergedOne.$ref)
                    mergedOne.properties = {
                        ...rest.properties,
                        ...mergedOne.properties,
                    };
                return norm(mergedOne, hint, ctx);
            }
            count(`${key} (union de ${nonNull.length} formes) → json`);
            return JSON_TYPE(
                s,
                members.length !== nonNull.length ? { nullable: true } : {}
            );
        }
        if (Array.isArray(s.type)) {
            const nn = s.type.filter((t) => t !== 'null');
            if (nn.length === 0) {
                count('type [null] seul → json nullable');
                return JSON_TYPE(s, { nullable: true });
            }
            if (nn.length > 1) {
                count('union de types (type: [a, b]) → json');
                return JSON_TYPE(
                    s,
                    s.type.includes('null') ? { nullable: true } : {}
                );
            }
        }
        if (s.type === 'null') {
            count("type: 'null' seul → json nullable");
            return JSON_TYPE(s, { nullable: true });
        }
        const base = Array.isArray(s.type)
            ? s.type.find((t) => t !== 'null')
            : s.type;
        if (base === undefined) {
            if (s.properties) s.type = 'object';
            else if (s.items) s.type = 'array';
            else if (Array.isArray(s.enum) && s.enum.some((v) => v !== null)) {
                const v = s.enum.find((x) => x !== null);
                s.type =
                    typeof v === 'number'
                        ? Number.isInteger(v)
                            ? 'integer'
                            : 'number'
                        : typeof v === 'boolean'
                          ? 'boolean'
                          : 'string';
                count('type absent déduit de enum');
            } else {
                count('type absent → json');
                return JSON_TYPE(s);
            }
        }
        const type = Array.isArray(s.type)
            ? s.type.find((t) => t !== 'null')
            : s.type;
        if (type === 'object') {
            const hasProps =
                s.properties && Object.keys(s.properties).length > 0;
            if (hasProps && (ctx === 'field' || ctx === 'items')) {
                const desc = s.description;
                const ref = hoist(
                    hint,
                    s,
                    'objet en ligne (champ ou élément) remonté en modèle'
                );
                return {
                    ...ref,
                    ...(text(desc) ? { description: desc } : {}),
                    ...(s.nullable ? { nullable: true } : {}),
                };
            }
            if (hasProps && ctx === 'top') return s;
            if (s.additionalProperties === false) {
                count(
                    'objet fermé sans champ (additionalProperties: false) → json'
                );
                const r = { ...s };
                delete r.additionalProperties;
                delete r.properties;
                return r;
            }
            const r = { ...s };
            delete r.properties;
            delete r.additionalProperties;
            delete r.required;
            return r;
        }
        if (type === 'array') {
            let items = s.items;
            if (!items || Array.isArray(items)) {
                count('items absent ou tuple → json');
                items = {};
            }
            // Un paramètre (ou un champ multipart) garde ses éléments objets en `json`,
            // comme l'adaptateur le fait nativement (primitiveName, :125-126).
            return {
                ...s,
                items: norm(
                    items,
                    `${hint}-item`,
                    ctx === 'param' ? 'param' : 'items'
                ),
            };
        }
        if (['string', 'integer', 'number', 'boolean'].includes(type)) {
            const r = { ...s };
            if (typeof r.pattern === 'string' && r.pattern.length > 512) {
                delete r.pattern;
                count('motif (pattern) de plus de 512 caractères retiré');
            }
            if (typeof r.pattern === 'string' && r.pattern.length === 0)
                delete r.pattern;
            return r;
        }
        count(`type inconnu ${JSON.stringify(type)} → json`);
        return JSON_TYPE(s);
    }

    // Normalise un schéma de components.schemas comme modèle (projectModels, :185-258).
    function top(name) {
        origin = schemaOrigins.get(name) ?? PREFIX + enc(name);
        let s = S[name];
        if (s?.$ref) {
            const t = target(s.$ref);
            count('alias de schéma au premier niveau → copie de la cible');
            s = structuredClone(t ?? {});
        }
        let r = norm(s, name, 'top');
        if (r.$ref) {
            count(
                'schéma de premier niveau ramené à une référence → copie de la cible'
            );
            r = norm(structuredClone(target(r.$ref) ?? {}), name, 'top');
            if (r.$ref) r = JSON_TYPE({});
        }
        if (!text(r.description)) {
            r.description = name;
            count('description de modèle absente (nom recopié)');
        }
        if (
            r.type === 'object' &&
            r.properties &&
            Object.keys(r.properties).length
        ) {
            if (r.additionalProperties && r.additionalProperties !== false) {
                delete r.additionalProperties;
                count('carte ET champs déclarés : carte retirée');
            }
            const props = {};
            const renamed = new Map();
            for (const [field, fs] of Object.entries(r.properties)) {
                let fname = field;
                if (!NAME_RE.test(fname)) {
                    fname = fname.replace(/[^A-Za-z0-9_.-]/g, '_');
                    if (!/^[A-Za-z_]/.test(fname)) fname = `_${fname}`;
                    while (
                        Object.hasOwn(props, fname) ||
                        Object.hasOwn(r.properties, fname)
                    )
                        fname = `_${fname}`;
                    renamed.set(field, fname);
                    count('nom de champ hors motif réécrit');
                }
                let n = norm(
                    fs,
                    `${name}-${field}`,
                    flat.has(name) ? 'param' : 'field'
                );
                if (
                    flat.has(name) &&
                    (n.$ref ||
                        (n.type === 'array' &&
                            (n.items?.$ref || n.items?.type === 'array')))
                ) {
                    n = JSON_TYPE(n);
                    count('champ de corps multipart non plat → json');
                }
                if (!text(n.description)) {
                    n.description = field;
                    count('description de champ absente (nom recopié)');
                }
                props[fname] = n;
            }
            r.properties = props;
            r.required = (r.required ?? [])
                .map((q) => renamed.get(q) ?? q)
                .filter((q) => Object.hasOwn(props, q));
        }
        S[name] = r;
    }

    // Paramètres (projectParameters, :335-375).
    function param(p, hint) {
        if (p.$ref) return p;
        const r = { ...p };
        if (!r.schema && r.content) {
            r.schema = Object.values(r.content)[0]?.schema ?? {};
            delete r.content;
            count('paramètre décrit par content → schema');
        }
        if (!r.schema) {
            r.schema = { type: 'string' };
            count('paramètre sans schéma → string');
        }
        if (!text(r.description)) {
            r.description = r.name ?? 'parameter';
            count('description de paramètre absente (nom recopié)');
        }
        if (typeof r.name === 'string' && !NAME_RE.test(r.name)) {
            r.name = r.name
                .replace(/[^A-Za-z0-9_.-]/g, '_')
                .replace(/^([^A-Za-z_])/, '_$1');
            count('nom de paramètre hors motif réécrit');
        }
        r.schema = norm(r.schema, hint, 'param');
        if (
            r.schema.type === 'object' &&
            r.schema.additionalProperties === false
        )
            delete r.schema.additionalProperties;
        return r;
    }
    for (const [name, p] of Object.entries(comps.parameters ?? {})) {
        origin = '#/components/parameters/' + enc(name);
        if (p.$ref) {
            comps.parameters[name] = structuredClone(
                comps.parameters[dec(p.$ref.split('/').pop())] ?? {}
            );
            count('chaîne de références de paramètre dépliée');
        }
        comps.parameters[name] = param(comps.parameters[name], `param-${name}`);
    }
    const resolveParam = (p) =>
        p.$ref ? comps.parameters?.[dec(p.$ref.split('/').pop())] : p;

    function content(map, hint, rule, prefer) {
        const entries = Object.entries(map ?? {}).filter(([, m]) => {
            if (m?.schema) return true;
            count('type de média sans schéma retiré');
            return false;
        });
        if (entries.length === 0) return undefined;
        const refs = new Set(
            entries.map(([, m]) => m.schema.$ref ?? '§en-ligne')
        );
        let kept = entries;
        if (
            entries.length > 1 &&
            (refs.size > 1 || refs.has('§en-ligne') || !prefer.many)
        ) {
            const pick =
                entries.find(([t]) => t === 'application/json') ??
                entries.find(([t]) => /json/.test(t)) ??
                entries.find(
                    ([t]) => t === 'application/x-www-form-urlencoded'
                ) ??
                entries[0];
            kept = [pick];
            count(`${prefer.label} : types de média réduits à un`);
        }
        const out = {};
        let shared;
        for (const [t, m] of kept) {
            let schema = m.schema;
            if (
                !schema.$ref ||
                !schema.$ref.startsWith(PREFIX) ||
                (Object.keys(schema).length > 1 && !schema.$ref)
            ) {
                shared ??= hoist(hint, structuredClone(schema), rule);
                schema = shared;
            } else schema = { $ref: schema.$ref };
            // core/backend-contract-files.mjs:48-62 : un corps multipart est un objet
            // FERMÉ de champs primitifs (ou tableaux de primitifs).
            if (t === 'multipart/form-data')
                flat.add(dec(schema.$ref.slice(PREFIX.length)));
            out[t] = { schema };
        }
        return out;
    }
    const flat = new Set();

    for (const [name, b] of Object.entries(comps.requestBodies ?? {})) {
        origin = '#/components/requestBodies/' + enc(name);
        if (b.$ref) {
            comps.requestBodies[name] = structuredClone(
                comps.requestBodies[dec(b.$ref.split('/').pop())]
            );
            count('chaîne de références de corps dépliée');
        }
        const c = content(
            comps.requestBodies[name].content,
            `body-${name}`,
            'corps de requête en ligne remonté en modèle',
            { many: true, label: 'corps de requête' }
        );
        if (c) comps.requestBodies[name].content = c;
    }
    function response(r, hint, status) {
        const out = { ...r };
        if (out.headers && Object.keys(out.headers).length) {
            delete out.headers;
            count('en-têtes de réponse retirés');
        }
        if (out.links && Object.keys(out.links).length) {
            delete out.links;
            count('liens de réponse retirés');
        }
        const c = content(
            out.content,
            hint,
            'corps de réponse en ligne remonté en modèle',
            { many: false, label: 'réponse' }
        );
        if (c) out.content = c;
        else delete out.content;
        if (!text(out.description)) {
            out.description = `HTTP ${status}`;
            count('description de réponse absente');
        }
        return out;
    }
    for (const [name, r] of Object.entries(comps.responses ?? {})) {
        origin = '#/components/responses/' + enc(name);
        if (r.$ref) {
            comps.responses[name] = structuredClone(
                comps.responses[dec(r.$ref.split('/').pop())]
            );
            count('chaîne de références de réponse dépliée');
        }
        comps.responses[name] = response(
            comps.responses[name],
            `response-${name}`,
            name
        );
    }

    // Schémas de sécurité (projectSecurity, :260-298).
    for (const [name, sch] of Object.entries(comps.securitySchemes ?? {}))
        if (!text(sch.description)) {
            origin = '#/components/securitySchemes/' + enc(name);
            sch.description = name;
            count('description de schéma de sécurité absente');
        }
    const bearerNames = new Set(
        Object.entries(comps.securitySchemes ?? {})
            .filter(([, v]) => v.type === 'http' && v.scheme === 'bearer')
            .map(([k]) => k)
    );

    // Opérations (projectOperations, :498-569).
    const opIds = new Set();
    let operations = 0;
    let removedOps = 0;
    const removed = new Set();
    for (const [route, item] of Object.entries(doc.paths ?? {})) {
        origin = route;
        const pathParams = (item.parameters ?? []).filter((p) => {
            if (resolveParam(p)?.in === 'cookie') {
                count('paramètre cookie retiré');
                return false;
            }
            return true;
        });
        delete item.parameters;
        for (const method of METHODS) {
            const op = item[method];
            if (!op) continue;
            operations += 1;
            origin = method.toUpperCase() + ' ' + route;
            if (!PATH_RE.test(route)) {
                delete item[method];
                removedOps += 1;
                removed.add(origin);
                count(`opération retirée : chemin hors du motif canonique`);
                continue;
            }
            const hint = op.operationId ?? `${method}-${route}`;
            if (!text(op.operationId)) {
                op.operationId = `${method}-${route}`;
                count('operationId absent (dérivé)');
            }
            let cid = canon(op.operationId);
            if (!ID_RE.test(cid)) {
                op.operationId = `op-${op.operationId}`;
                cid = canon(op.operationId);
                count('operationId sans identifiant dérivable, préfixé');
            }
            let k = 2;
            const baseId = op.operationId;
            while (opIds.has(canon(op.operationId))) {
                op.operationId = `${baseId}-${k++}`;
                count('operationId en collision après normalisation, suffixé');
            }
            opIds.add(canon(op.operationId));
            for (const key of ['callbacks', 'servers'])
                if (op[key] !== undefined) {
                    delete op[key];
                    count(`${key} d'opération retirés`);
                }
            // L'adaptateur lit `description ?? summary` (:539-541) : une description
            // VIDE (« ») ne retombe pas sur summary.
            if (!text(op.description)) {
                if (op.description !== undefined && text(op.summary)) {
                    op.description = op.summary;
                    count(
                        "description d'opération vide à côté d'un summary (summary recopié)"
                    );
                } else if (!text(op.summary)) {
                    op.description = op.operationId;
                    count("description d'opération absente");
                }
            }
            const own = (op.parameters ?? []).filter((p) => {
                if (resolveParam(p)?.in === 'cookie') {
                    count('paramètre cookie retiré');
                    return false;
                }
                return true;
            });
            const ownKeys = new Set(
                own.map(
                    (p) => `${resolveParam(p)?.in}:${resolveParam(p)?.name}`
                )
            );
            const inherited = pathParams.filter((p) => {
                const key = `${resolveParam(p)?.in}:${resolveParam(p)?.name}`;
                if (ownKeys.has(key)) {
                    count(
                        "paramètre de chemin redéfini par l'opération (règle OpenAPI) dédoublé"
                    );
                    return false;
                }
                return true;
            });
            op.parameters = [...inherited, ...own].map((p, i) =>
                param(p, `${hint}-p${i}`)
            );
            if (op.requestBody) {
                if (op.requestBody.$ref) {
                    /* composant déjà normalisé */
                } else {
                    const c = content(
                        op.requestBody.content,
                        `${hint}-request`,
                        'corps de requête en ligne remonté en modèle',
                        { many: true, label: 'corps de requête' }
                    );
                    if (c) op.requestBody.content = c;
                    else {
                        delete op.requestBody;
                        count('corps de requête sans contenu retiré');
                    }
                }
            }
            const responses = {};
            for (const [status, r] of Object.entries(op.responses ?? {})) {
                if (!/^[1-5][0-9]{2}$/.test(status)) {
                    count(
                        `statut de réponse non exact retiré (${status === 'default' ? 'default' : 'plage nXX'})`
                    );
                    continue;
                }
                responses[status] = r.$ref
                    ? r
                    : response(r, `${hint}-${status}`, status);
            }
            if (Object.keys(responses).length === 0) {
                responses['200'] = { description: 'HTTP 200' };
                count(
                    'aucune réponse exacte restante : 200 sans corps ajoutée'
                );
            }
            // Contrat canonique : au moins une réponse de succès (2xx) par opération.
            if (
                !Object.keys(responses).some((status) => status.startsWith('2'))
            ) {
                delete item[method];
                removedOps += 1;
                removed.add(origin);
                count(
                    'opération retirée : aucune réponse 2xx (redirection seule)'
                );
                continue;
            }
            op.responses = responses;
            const security = op.security ?? doc.security;
            if (Array.isArray(security) && security.length > 1) {
                const choice =
                    security.find(
                        (r) =>
                            Object.keys(r).length === 1 &&
                            bearerNames.has(Object.keys(r)[0])
                    ) ?? security[0];
                op.security = [choice];
                count(
                    'alternatives de sécurité réduites à une (bearer de préférence)'
                );
            }
        }
        if (!METHODS.some((m) => item[m])) delete doc.paths[route];
    }

    // Modèles : les schémas existants, puis ceux remontés (ils peuvent en remonter d'autres).
    origin = null;
    for (const name of Object.keys(S)) top(name);
    while (pending.length) top(pending.shift());

    origin = null;
    // Métadonnées exigées à la racine du document projeté.
    if (doc.webhooks) {
        count('webhooks (3.1) retirés', Object.keys(doc.webhooks).length);
        delete doc.webhooks;
    }
    if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(String(doc.info?.version ?? ''))) {
        count(`version d'info hors motif réécrite (${doc.info?.version})`);
        doc.info.version = '0.0.0';
    }
    if (!text(doc.info?.description)) {
        doc.info.description = doc.info?.title ?? ID;
        count("description d'info absente");
    }
    doc[SIGNATURE.openapiExtension + 'contract'] = {
        authority: 'observational',
        contract_id: ID,
        lifecycle: 'reference',
        service_id: ID,
        source_id: `${ID}-openapi`,
    };
    for (const server of doc.servers ?? [])
        server[SIGNATURE.openapiExtension + 'environment'] = 'production';
    count('convention de contrat et environnement de mesure ajoutés');
    const after = operationKeys(doc);
    reconcileOperations(before, after, removed);
    return {
        document: doc,
        report: {
            operations,
            removedOps,
            removed: [...removed].sort(),
            rules: [...rules].map(([diagnostic, record]) => ({
                diagnostic,
                count: record.count,
                origins: [...record.origins].sort(),
                operations: affected(record.origins),
            })),
        },
    };
}
