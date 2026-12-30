// Lecture tolérante d'un export OpenAPI imparfait, au statut `reference`
// seulement. Le document est préparé, puis compilé par l'import strict, et le
// contrat obtenu est complété de ce que cet import ne sait pas lire. Une
// opération qui ne se représente pas est exclue nommément.
import { SIGNATURE } from '../core/atelier-signature.mjs';
import { backendContractVersion } from '../core/backend-contract-version.mjs';
import { validateBackendContract } from '../core/backend-contract.mjs';
import { parseStructuredSource } from '../core/source-document.mjs';
import {
    compileOpenApiBackendContract,
    selectedOpenApiPrimitives as api,
} from './openapi-adapter.mjs';
import { identityHelp } from './openapi-identity.mjs';
import { unionKey } from './openapi-outcomes.mjs';
import { readDocument } from './openapi-tolerant-document.mjs';
import { record, SCHEMAS } from './openapi-tolerant-schemas.mjs';

const READING = SIGNATURE.openapiExtension + 'reading ';
const SECURITY = '#/components/securitySchemes/';
const list = (value) => (Array.isArray(value) ? value : []);

function fail(message) {
    throw new Error('OpenAPI ' + message);
}

function references(root) {
    const found = new Set();
    const pending = [root];
    while (pending.length) {
        const node = pending.pop();
        if (!node || typeof node !== 'object') continue;
        if (typeof node.$ref === 'string') found.add(node.$ref);
        pending.push(...Object.values(node));
    }
    return found;
}

// `#/components/<section>/<nom>` vers son composant. Une référence d'une autre
// forme reste à l'import strict, qui la refuse.
function component(document, reference) {
    const [root, components, section, name, ...rest] = reference.split('/');
    if (root !== '#' || components !== 'components' || rest.length)
        return undefined;
    const key = (name ?? '').replaceAll('~1', '/').replaceAll('~0', '~');
    const group = document.components?.[section];
    return record(group) && Object.hasOwn(group, key)
        ? { section, name: key, node: group[key] }
        : undefined;
}

function closure(document, roots, edges) {
    const reached = new Set();
    const pending = [...roots];
    while (pending.length) {
        const reference = pending.pop();
        const found = component(document, reference);
        if (!found) continue;
        const id = '#/components/' + found.section + '/' + found.name;
        if (reached.has(id)) continue;
        reached.add(id);
        if (!edges.has(id)) edges.set(id, references(found.node));
        pending.push(...edges.get(id));
    }
    return reached;
}

function pick(document, ids) {
    const sections = new Map();
    for (const id of ids) {
        const [, , section, ...name] = id.split('/');
        const key = name.join('/');
        if (!sections.has(section)) sections.set(section, []);
        sections.get(section).push([key, document.components[section][key]]);
    }
    return Object.fromEntries(
        [...sections].map(([section, entries]) => [
            section,
            Object.fromEntries(entries),
        ])
    );
}

const place = (owner) =>
    typeof owner === 'string' ? owner : SCHEMAS + owner.name;

function compiler({ reader, inline }, options) {
    const maps = new Map(
        reader.maps.map((map) => [place(map.owner).slice(SCHEMAS.length), map])
    );
    const origins = new Map(
        [...inline].map(([name, { at }]) => [SCHEMAS + name, at])
    );
    // Un schéma en ligne se retrouve dans la source à sa vraie place.
    const origin = (locator) => {
        const [root, components, section, name, ...rest] = locator.split('/');
        const at = origins.get([root, components, section, name].join('/'));
        return at ? [at, ...rest].join('/') : locator;
    };

    // L'import strict ignore les cartes typées et cite les schémas nommés ici.
    function complete(contract, document) {
        const ids = new Map(
            Object.keys(document.components.schemas ?? {}).map((name) => [
                name,
                api.canonicalId(name, SCHEMAS + name),
            ])
        );
        const names = new Map([...ids].map(([name, id]) => [id, name]));
        for (const model of contract.models) {
            const name = names.get(model.id);
            const map = maps.get(name);
            if (map && document.components.schemas[name] !== STAND_IN) {
                // Un modèle du fil réunit deux objets : il cite leur preuve.
                const [{ locator }] = model.evidence;
                if (
                    contract.models.some(
                        ({ id, evidence }) =>
                            id !== model.id &&
                            evidence.some((e) => e.locator === locator)
                    )
                )
                    fail(map.at + ': two outcomes require closed objects');
                model.additional_properties = api.typeRef(
                    map.values,
                    ids,
                    map.at
                );
            }
            for (const entity of [model, ...(model.fields ?? [])]) {
                const places = new Map(
                    entity.evidence.map((proof) => {
                        const locator = origin(proof.locator);
                        return [locator, { ...proof, locator }];
                    })
                );
                entity.evidence = [...places.values()];
            }
        }
        contract.schema_version = backendContractVersion(contract);
        return validated(contract);
    }
    function validated(contract) {
        const errors = validateBackendContract(
            contract,
            options.backendContractSchema
        );
        if (errors.length)
            fail('#: canonical projection rejected:\n' + errors.join('\n'));
        return contract;
    }
    const compile = (document) =>
        complete(
            compileOpenApiBackendContract({
                ...options,
                document,
                diagnostics: [],
            }),
            document
        );

    // Le premier refus donne la place et la raison. Les rangs du contrat
    // d'essai n'ont pas de sens pour le lecteur : la place les remplace.
    function explain(error, document, at) {
        const text = error.message.replace(/^OpenAPI /, '');
        const canonical = text.match(
            /^#: canonical projection rejected:\n(\$[^\n]*?): ([^\n]*)/
        );
        if (!canonical) {
            const [, where, reason] = text.match(/^(#.*?): ([^]*)$/) ?? [];
            return { at: where ? origin(where) : at, reason: reason ?? text };
        }
        const [, path, reason] = canonical;
        const [, rank, field] =
            path.match(/^\$\.models\[(\d+)\](?:\.fields\[(\d+)\])?/) ?? [];
        if (rank === undefined)
            return {
                at:
                    at +
                    path
                        .replace('$.operations[0]', '')
                        .replace('.request.body', '.requestBody')
                        .replace('.request.', '.')
                        .replace(/[.[]/g, '/')
                        .replaceAll(']', ''),
                reason,
            };
        const sorted = (value) =>
            Object.keys(value ?? {}).sort((a, b) => a.localeCompare(b));
        const { schemas } = document.components;
        const name = sorted(schemas)[rank];
        // Un objet commun à deux issues s'ajoute après les composants.
        if (name === undefined) return { at, reason };
        const fields = sorted(schemas[name].properties);
        return {
            at: origin(
                SCHEMAS +
                    name +
                    (field === undefined ? '' : '/properties/' + fields[field])
            ),
            reason,
        };
    }
    return { compile, explain, validated };
}

// Deux noms qui se réduisent au même identifiant : aucun des deux n'est sûr.
function collisions(names, prefix) {
    const groups = Map.groupBy(names, (name) => {
        try {
            return api.canonicalId(name, prefix);
        } catch {
            return prefix + name;
        }
    });
    return new Map(
        [...groups.values()]
            .filter((group) => group.length > 1)
            .flatMap((group) =>
                group.map((name) => [
                    prefix + name,
                    'names normalize to the same id: ' +
                        group.sort().join(', '),
                ])
            )
    );
}

// Un défaut du document entier n'est pas celui de chaque opération, et un modèle
// illisible l'est pour toutes : ce témoin les juge à part.
const PROBE = {
    '/probe': {
        get: {
            operationId: 'probe',
            description: 'probe',
            security: [],
            responses: { 200: { description: 'probe' } },
        },
    },
};
const STAND_IN = { type: 'string', description: 'probe' };

// Rend la raison d'exclusion d'une opération, ou rien si elle se compile.
function judge(document, { edges, blocked, limits }, { compile, explain }) {
    function attempt(paths, components, at) {
        const alone = { ...document, paths, components };
        try {
            compile(alone);
            return undefined;
        } catch (error) {
            return explain(error, alone, at);
        }
    }
    const defects = new Map();
    // Le modèle seul, ses voisins remplacés : son défaut ne dépend ni de
    // l'opération qui l'atteint, ni de l'ordre des routes.
    function defect(id) {
        if (!defects.has(id)) {
            const name = id.slice(SCHEMAS.length);
            const schema = document.components.schemas[name];
            // Deux issues ne se jugent qu'avec leurs vrais modèles.
            const union = unionKey(schema);
            const near = union ? closure(document, [id], edges) : edges.get(id);
            const schemas = Object.fromEntries(
                [...near]
                    .map((reference) => component(document, reference))
                    .filter((found) => found?.section === 'schemas')
                    .map((found) => [found.name, union ? found.node : STAND_IN])
            );
            schemas[name] = schema;
            defects.set(id, attempt(PROBE, { schemas }, id));
        }
        return defects.get(id);
    }
    return (entry) => {
        const { at, reached, sent, answered, route, method } = entry;
        const ids = [...reached].sort();
        // Deux issues se reconnaissent à leurs champs : aucun n'y est de trop.
        const whole = ids.some((id) => unionKey(component(document, id)?.node));
        const applies = (limit, id) =>
            limit.sent
                ? sent.has(id) || whole
                : limit.always || answered.has(id);
        for (const id of ids) {
            if (blocked.has(id)) return { at: id, reason: blocked.get(id) };
            for (const limit of limits.get(id) ?? [])
                if (applies(limit, id))
                    return { at: limit.at, reason: limit.reason };
        }
        for (const id of ids) {
            const found = id.startsWith(SCHEMAS) ? defect(id) : undefined;
            if (found) return found;
        }
        return attempt(
            { [route]: { [method]: merged(entry) } },
            pick(document, ids.filter(isComponent)),
            at
        );
    };
}
const isComponent = (id) => id.startsWith('#/components/');
const merged = ({ parameters, operation }) =>
    parameters === undefined
        ? operation
        : {
              ...operation,
              parameters: [...list(parameters), ...list(operation.parameters)],
          };

function reach(document, entry, edges) {
    const { operation, parameters, at, route } = entry;
    const security = operation.security ?? document.security;
    const sent = closure(
        document,
        references([parameters, operation.parameters, operation.requestBody]),
        edges
    );
    const answered = closure(document, references(operation.responses), edges);
    for (const status of Object.keys(operation.responses ?? {}))
        answered.add(at + '/responses/' + status);
    const schemes = list(security)
        .flatMap((requirement) => Object.keys(requirement ?? {}))
        .filter((name) =>
            Object.hasOwn(document.components.securitySchemes ?? {}, name)
        )
        .map((name) => SECURITY + name);
    return {
        ...entry,
        sent,
        answered,
        reached: new Set([
            ...sent,
            ...answered,
            ...schemes,
            at,
            '#/paths/' + route,
        ]),
    };
}

const grouped = (entries, reached) =>
    Object.fromEntries(
        [
            ...Map.groupBy(
                entries.filter(({ owner }) => reached.has(place(owner))),
                ({ rule }) => rule
            ),
        ]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([rule, found]) => [
                rule,
                [...new Set(found.map(({ at }) => at))].sort(),
            ])
    );

// Les nombres que rappellent la commande, le contrat et son adoption.
export function readingSummary(reading) {
    const count = (groups) =>
        Object.fromEntries(
            Object.entries(groups).map(([rule, places]) => [
                rule,
                places.length,
            ])
        );
    const { undescribed, undescribed_with_401: announced } = reading.access;
    return {
        mode: reading.mode,
        operations: reading.operations,
        rules: count(reading.rules),
        ignored_keywords: count(reading.ignored_keywords),
        unused_models: reading.unused_models.length,
        access_undescribed: undescribed.length + announced.length,
    };
}

export function formatReadingSummary(summary, basis = false) {
    const counted = (groups) =>
        Object.entries(groups)
            .map(([name, count]) => `${name} ${count}`)
            .join(', ') || 'aucun';
    const { declared, compiled, excluded } = summary.operations;
    return [
        `${basis ? 'Référence issue d’une lecture tolérante' : 'Lecture tolérante'} : ${compiled} opérations lues sur ${declared}. Exclues : ${excluded}.`,
        `Tolérances : ${counted(summary.rules)}.`,
        `Mots-clés ignorés : ${counted(summary.ignored_keywords)}.`,
        `Accès non décrit : ${summary.access_undescribed}. Modèles inutilisés : ${summary.unused_models}.`,
    ].join('\n');
}

// Le contrat garde la trace de sa lecture : son adoption la rappelle.
export function contractReading(contract) {
    for (const service of contract?.services ?? [])
        for (const { locator } of service.evidence ?? [])
            if (locator?.startsWith(READING))
                return JSON.parse(locator.slice(READING.length));
    return undefined;
}

// Lit tout le document. `contract` manque si aucune opération n'est lisible.
export function readTolerantOpenApi({
    document: raw,
    diagnostics,
    includeExclusions = false,
    ...options
}) {
    const read = readDocument(raw);
    const { document, reader } = read;
    const compilation = compiler(read, options);
    const { compile, validated } = compilation;
    compile({ ...document, paths: PROBE, components: {} });
    // Les valeurs d'une carte typée ont quitté le document. Leurs références
    // comptent toujours.
    const edges = new Map(
        reader.maps.map(({ owner, values }) => {
            const id = place(owner);
            const node = document.components.schemas[id.slice(SCHEMAS.length)];
            return [id, references([node, values])];
        })
    );
    const entries = read.operations.map((entry) =>
        reach(document, entry, edges)
    );
    const repeated = collisions(
        entries.map(({ operation }) => operation.operationId),
        ''
    );
    const blocked = new Map([
        ...collisions(Object.keys(raw.components?.schemas ?? {}), SCHEMAS),
        ...collisions(
            Object.keys(raw.components?.securitySchemes ?? {}),
            SECURITY
        ),
    ]);
    const limits = Map.groupBy(reader.limits, ({ owner }) => place(owner));
    const refusal = judge(document, { edges, blocked, limits }, compilation);
    const excluded = [...read.excluded];
    const kept = [];
    for (const entry of entries) {
        const twin = repeated.get(entry.operation.operationId);
        const reason = twin
            ? { at: entry.at + '/operationId', reason: twin }
            : refusal(entry);
        if (reason) excluded.push({ operation: entry.key, ...reason });
        else kept.push(entry);
    }
    excluded.sort((a, b) => (a.operation < b.operation ? -1 : 1));
    const reached = new Set(['#', ...kept.flatMap((e) => [...e.reached])]);
    const unlisted = (e) =>
        e.source.security === undefined && document.security === undefined;
    const announced = (e) => Object.hasOwn(e.operation.responses ?? {}, '401');
    const silent = kept.filter(unlisted);
    const paths = {};
    for (const entry of kept)
        (paths[entry.route] ??= {})[entry.method] = merged(entry);
    const contract = kept.length
        ? compile({
              ...document,
              paths,
              components: pick(document, [...reached].filter(isComponent)),
          })
        : undefined;
    // Une constante qui départage deux issues est au contrat, donc pas perdue.
    const constants = new Set(
        (contract?.models ?? []).flatMap(({ fields = [] }) =>
            fields
                .filter((field) => field.allowed_values?.length === 1)
                .flatMap(({ evidence }) => evidence.map((e) => e.locator))
        )
    );
    // Le format d'une adresse envoyée est au contrat aussi.
    const formats = new Set(
        (contract?.models ?? []).flatMap(({ fields = [] }) =>
            fields
                .filter((field) => Object.hasOwn(field, 'format'))
                .flatMap(({ evidence }) => evidence.map((e) => e.locator))
        )
    );
    const told = { const: constants, format: formats };
    const reading = {
        mode: 'tolerant',
        operations: {
            declared: kept.length + excluded.length,
            compiled: kept.length,
            excluded: excluded.length,
        },
        excluded,
        rules: grouped(
            [
                ...reader.notes,
                // Aucune réponse compilée n'atteint une limite.
                ...reader.limits.filter(({ rule }) => rule),
            ],
            reached
        ),
        ignored_keywords: grouped(
            reader.ignored.filter(({ rule, at }) => !told[rule]?.has(at)),
            reached
        ),
        unused_models: Object.keys(raw.components?.schemas ?? {})
            .filter((name) => !reached.has(SCHEMAS + name))
            .sort(),
        access: {
            undescribed: silent.filter((e) => !announced(e)).map((e) => e.key),
            undescribed_with_401: silent.filter(announced).map((e) => e.key),
        },
    };
    if (!contract) return { reading };
    for (const { at, owner } of reader.nulls)
        if (reached.has(place(owner)))
            diagnostics?.push({ code: 'OPENAPI_30_NULL_TYPE', path: at });
    contract.services[0].evidence.push({
        source_id: contract.sources[0].id,
        locator:
            READING +
            JSON.stringify({
                ...readingSummary(reading),
                ...(includeExclusions ? { excluded: reading.excluded } : {}),
            }),
    });
    return { contract: validated(contract), reading };
}

export function compileTolerantOpenApi(options) {
    const lifecycle =
        options.document?.[SIGNATURE.openapiExtension + 'contract']?.lifecycle;
    if (lifecycle !== 'reference')
        fail(
            '#/' +
                SIGNATURE.openapiExtension +
                'contract/lifecycle: tolerant reading requires reference' +
                identityHelp(options.document, options.serviceOption)
        );
    const { contract, reading } = readTolerantOpenApi(options);
    if (contract) return { contract, reading };
    const reasons = [
        ...Map.groupBy(reading.excluded, ({ reason }) => reason),
    ].sort(([, a], [, b]) => b.length - a.length);
    return fail(
        '#/paths: no operation can be read. Excluded: ' +
            (reasons
                .slice(0, 5)
                .map(([reason, found]) => found.length + ' × ' + reason)
                .join('; ') || 'none declared')
    );
}

export function compileTolerantOpenApiSource({
    content,
    enriched,
    ...options
}) {
    return compileTolerantOpenApi({
        ...options,
        document: enriched ?? parseStructuredSource(content, 'OpenAPI source'),
    });
}
