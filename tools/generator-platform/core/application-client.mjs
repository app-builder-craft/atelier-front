import { responseMediaRefusal } from './response-bodies.mjs';
import { operationDomains } from './client-domains.mjs';
import { clientModules } from '../renderers/client-model-modules.mjs';
import { boundApplicationTexts } from './application-texts.mjs';
import { compileChallenge } from './session-challenge.mjs';
import { canonicalOperationPath } from './application-design-session.mjs';
import { answersTwoOutcomes, TWO_OUTCOMES } from './response-outcomes.mjs';
import { composedSession } from './session-protocol.mjs';
// Lot 2, étape C, commit 11 (conception v1 § 4.4 point 1 ; v2 R2.1.5 ;
// v3 V3.9 ligne 11 ; remise de l'étape C, L-11-1 à L-11-4) : le CLIENT sur
// tout le contrat, zone du socle. Pour chaque opération des contrats CIBLES
// d'une appli Angular à session, une définition par défaut est dérivée, puis
// passe par le pipeline EXTÉRIEUR de son verbe, celui des publications
// (`computeExternalAngular…Target` : schéma, contrat, provenance,
// compilation, rendu). Aucune commande à part : `create-app` et `update-app`
// rendent cette zone (`libs/<app>-socle/src/client/`) ; une opération retirée
// du contrat voit ses fichiers retirés par `update-app`. Une opération non
// rendable est un refus NOMMÉ, écrit au rapport de la zone :
// rendues = opérations du contrat − refus nommés.
import { resolve } from 'node:path';

import {
    computeExternalAngularActionRequestTarget,
    computeExternalReactActionRequestTarget,
} from '../action-request-v2-targets.mjs';
import {
    computeExternalAngularListQueryTarget,
    computeExternalReactListQueryTarget,
} from '../list-query-v2-targets.mjs';
import {
    sessionEndpointToken,
    sessionServices,
} from '../renderers/angular-application-session-renderer.mjs';
import { parseContractGraph } from './backend-contract-reader.mjs';
import { verifyBackendContractSnapshots } from './backend-contract.mjs';
import { withContractReads } from './contract-read-cache.mjs';
import { MULTIPART } from './backend-contract-files.mjs';
import { canonicalizeGeneratedFiles } from './canonicalize-generated.mjs';
import { readProductFile } from './external-application-paths.mjs';
import { CLIENT_SESSION_MODULE } from './external-publication-paths.mjs';
import { sha256 } from './generation-manifest.mjs';
import {
    contractModels,
    resolveListCollection,
} from './list-query-collection.mjs';
import {
    EXTERNAL_READ_PRIMITIVES,
    jsonPointer,
    resolvePointerList,
    resolvePointerRecord,
} from './list-query-entity.mjs';
import { EXTERNAL_LIST_QUERY_EXECUTION } from './list-query-external-profile.mjs';
import { SOCLE_CLIENT_DIR, socleRoot } from './socle-names.mjs';

export const CLIENT_REPORT = 'client-report.json';
const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const COMMAND_EXECUTION = Object.freeze({
    concurrency: 'reject-while-pending',
    retry: { mode: 'none' },
    idempotency: { mode: 'none' },
    invalidation: { mode: 'none' },
    post_success: { mode: 'none' },
});

class ClientRefusal extends Error {}
const refuse = (code, operation, detail) => {
    throw new ClientRefusal(`${code}: ${operation.id} ${detail}`);
};

// Identifiant d'une opération dans le client : la forme des identifiants de
// définition (tirets seuls) ; son espace dans l'API publique : camelCase.
const clientId = (operationId) => operationId.replace(/[._]/g, '-');
const camel = (name) =>
    name.replace(/[._-]+([A-Za-z0-9])/g, (_match, letter) =>
        letter.toUpperCase()
    );

function fieldName(name, operation) {
    const value = camel(name);
    if (!IDENTIFIER.test(value))
        refuse(
            'CLIENT_NAME',
            operation,
            `field ${name} has no identifier form`
        );
    return value;
}

function unique(fields, operation) {
    const names = fields.map((field) => field.name);
    if (new Set(names).size !== names.length)
        refuse('CLIENT_NAME', operation, 'derives two fields of one name');
    return fields;
}

// Paramètres liés : chemin et requête ; un en-tête facultatif est laissé,
// un en-tête requis n'a aucune cible dans une définition.
function parameters(operation, bind) {
    return (operation.request?.parameters ?? []).flatMap((parameter) => {
        if (parameter.in !== 'header')
            return [bind(parameter, fieldName(parameter.name, operation))];
        if (parameter.required)
            refuse(
                'CLIENT_HEADER',
                operation,
                `requires header ${parameter.name}`
            );
        return [];
    });
}

// Champ lu par le socle : un primitif à décodeur, ou une liste de textes
// énumérés (règle des lectures extérieures). Les autres sont NOMMÉS au
// rapport, jamais omis en silence.
const readable = (field) =>
    (field.type?.kind === 'primitive' &&
        EXTERNAL_READ_PRIMITIVES.has(field.type.name)) ||
    (field.type?.kind === 'array' &&
        field.type.items?.kind === 'primitive' &&
        field.type.items.name === 'string' &&
        Array.isArray(field.allowed_values) &&
        field.allowed_values.every((value) => typeof value === 'string'));

const feature = (id, contract) => ({
    id: `${id}-client`,
    name: `Client ${id}`,
    description: `Client par défaut de ${contract.contract.id}.`,
});

// Champs de la réponse que la liste désignée ne lit pas, par leur pointeur.
function besideRows(resolveModel, model, tokens) {
    const names = [];
    let level = model;
    for (const [depth, token] of tokens.entries()) {
        const base = tokens.slice(0, depth).join('/');
        for (const field of level.fields)
            if (field.name !== token)
                names.push(`/${base ? base + '/' : ''}${field.name}`);
        const next = level.fields.find((field) => field.name === token).type;
        level = next.kind === 'model' ? resolveModel(next.model_id) : undefined;
    }
    return names;
}

// GET : lecture 2.0.0 au profil extérieur. Corps binaire → fichier ; objet →
// fiche, ou ce que la conception désigne (`rows` : lignes ou fiche) ; tableau
// d'objets → liste. Champs lisibles lus, les autres nommés.
function readDefinition(operation, contract, reference, id, rows) {
    const success = operation.responses.find(
        (entry) => entry.outcome === 'success' && entry.body
    );
    if (!success)
        refuse('CLIENT_READ_RESULT', operation, 'has no success body');
    const resolveModel = contractModels(contract);
    const model = resolveModel(success.body.model_id);
    let result;
    let item;
    let beside = [];
    if (model?.kind === 'scalar' && model.type?.name === 'binary')
        result = { kind: 'file' };
    else if (model?.kind === 'object' && rows) {
        const record = resolvePointerRecord(resolveModel, model, rows);
        result = record.error
            ? { kind: 'list', items_pointer: jsonPointer(rows) }
            : { kind: 'object', record_pointer: jsonPointer(rows) };
        const found = record.error
            ? resolvePointerList(resolveModel, model, result)
            : record;
        if (found.error) refuse('CLIENT_READ_RESULT', operation, found.error);
        item = found.item;
        beside = besideRows(resolveModel, model, rows);
    } else if (model?.kind === 'object') {
        result = { kind: 'object' };
        item = model;
    } else {
        const collection = resolveListCollection(resolveModel, model);
        if (collection.error)
            refuse('CLIENT_READ_RESULT', operation, collection.error);
        item = collection.item;
    }
    const fields = (item?.fields ?? []).filter(readable);
    if (item && !fields.length)
        refuse('CLIENT_READ_FIELDS', operation, 'has no readable field');
    const input = parameters(operation, (parameter, name) => ({
        name,
        parameter_ref: { name: parameter.name, in: parameter.in },
    }));
    return {
        itemId: item?.id,
        unread: [
            ...beside,
            ...(item?.fields ?? [])
                .filter((field) => !fields.includes(field))
                .map((field) => field.name),
        ],
        definition: {
            schema_version: '2.0.0',
            kind: 'list-query',
            feature: feature(id, contract),
            backend_contract: reference,
            operations: [
                {
                    id,
                    operation_ref: { operation_id: operation.id },
                    success_response_status: success.status,
                    ...(input.length
                        ? { input: { fields: unique(input, operation) } }
                        : {}),
                    ...(result ? { result } : {}),
                    ...(item
                        ? {
                              read_model: {
                                  id: `${id}-read`,
                                  description: 'Champs lus du contrat.',
                                  fields: unique(
                                      fields.map((field) => ({
                                          name: fieldName(
                                              field.name,
                                              operation
                                          ),
                                          source_field: field.name,
                                      })),
                                      operation
                                  ),
                              },
                          }
                        : {}),
                    execution: structuredClone(EXTERNAL_LIST_QUERY_EXECUTION),
                },
            ],
        },
    };
}

const rules = (required, email) => [
    ...(required ? [{ kind: 'required' }] : []),
    ...(email ? [{ kind: 'format', format: 'email' }] : []),
];

// POST, PUT, PATCH, DELETE : commande 2.1.0. Corps `json` ou `multipart`
// selon le contrat ; premier succès ; résultat entier ; aucune présentation
// d'erreur (le statut seul). Un champ du corps homonyme d'un paramètre prend
// le suffixe `Body`.
function commandDefinition(operation, contract, reference, id) {
    const resolveModel = contractModels(contract);
    const success = operation.responses.find(
        (entry) => entry.outcome === 'success'
    );
    if (!success)
        refuse('CLIENT_COMMAND_RESULT', operation, 'has no success response');
    if (answersTwoOutcomes(contract, operation))
        refuse('CLIENT_COMMAND_OUTCOMES', operation, TWO_OUTCOMES);
    const body = operation.request?.body;
    const bound = parameters(operation, (parameter, name) => ({
        name,
        [`${parameter.in}_parameter`]: parameter.name,
        validations: rules(parameter.required, false),
    }));
    const taken = new Set(bound.map((field) => field.name));
    const bodyFields = (
        (body && resolveModel(body.model_id)?.fields) ??
        []
    ).map((field) => {
        const name = fieldName(field.name, operation);
        return {
            name: taken.has(name) ? `${name}Body` : name,
            body_field: field.name,
            validations: rules(field.required, field.format === 'email'),
        };
    });
    const result = success.body
        ? (resolveModel(success.body.model_id)?.fields ?? [])
        : [];
    return {
        unread: [],
        definition: {
            schema_version: '2.1.0',
            kind: 'action-request',
            feature: feature(id, contract),
            backend_contract: reference,
            operations: [
                {
                    id,
                    operation_ref: { operation_id: operation.id },
                    success_response_status: success.status,
                    request_body: !body
                        ? 'none'
                        : body.media_types.includes(MULTIPART)
                          ? 'multipart'
                          : 'json',
                    input: {
                        fields: unique([...bound, ...bodyFields], operation),
                    },
                    ...(result.length
                        ? {
                              result_model: {
                                  id: `${id}-result`,
                                  description: 'Résultat du contrat.',
                                  fields: unique(
                                      result.map((field) => ({
                                          name: fieldName(
                                              field.name,
                                              operation
                                          ),
                                          source_field: field.name,
                                      })),
                                      operation
                                  ),
                              },
                          }
                        : {}),
                    error_presentations: [],
                    execution: structuredClone(COMMAND_EXECUTION),
                },
            ],
        },
    };
}

// Refus du pipeline : sa dernière ligne (le refus nommé), sans chemin du
// produit. Correction après les relecteurs A et B (A-4, B-2 ; ADR 0111 § 4) :
// seule une `Error` SIMPLE (prototype `Error.prototype`) sans `code` est un
// refus, la forme des refus du pipeline (schéma, contrat, compilation,
// rendu). Toute autre erreur remonte et fait échouer la commande : une
// erreur de programmation (`TypeError`, `SyntaxError`…), d'environnement
// (`EMFILE`, `ENOENT` : elles portent un `code`), une assertion. Rien n'est
// alors mémorisé : une cause passagère ne retire jamais une opération du
// client.
export function pipelineRefusal(error, operation, productRoot) {
    if (
        error === null ||
        typeof error !== 'object' ||
        Object.getPrototypeOf(error) !== Error.prototype ||
        'code' in error
    )
        throw error;
    const line =
        String(error?.message ?? '')
            .split('\n')
            .filter(Boolean)
            .at(-1) ?? 'CLIENT_PIPELINE';
    return new ClientRefusal(
        `${line.replaceAll(productRoot, '.')} (${operation.id})`
    );
}

// Mémoire du processus : la sortie du pipeline d'une opération ne dépend que
// de sa définition (qui porte l'empreinte du contrat), des sources du contrat
// (liées par cette empreinte, revérifiées à chaque rendu par la fermeture des
// entrées de l'appli) et de son jeton de service. Une demande identique (plan
// puis transaction, création puis mise à jour) relit son résultat.
const PIPELINE_MEMO = new Map();

// Lot 2, étape D, commit 12 : pipelines des publications, par profil (deux
// renderers frères, le même modèle) ; un profil absent n'a pas de client.
const PIPELINES = Object.freeze({
    'angular-pwa': Object.freeze({
        read: computeExternalAngularListQueryTarget,
        command: computeExternalAngularActionRequestTarget,
    }),
    'react-spa': Object.freeze({
        read: computeExternalReactListQueryTarget,
        command: computeExternalReactActionRequestTarget,
    }),
});

// Pipeline extérieur du verbe, pour la pile de l'appli : celui des
// publications.
async function pipeline(read, operation, token, options, profile) {
    const targets = PIPELINES[profile];
    const target = read
        ? await targets.read({
              ...options,
              hostBindings: () => ({ module: CLIENT_SESSION_MODULE, token }),
          })
        : await targets.command({
              ...options,
              clientFailureBodies: true,
              hostBindings: () => ({
                  services: {
                      [operation.service_id]: {
                          module: CLIENT_SESSION_MODULE,
                          token,
                      },
                  },
              }),
          });
    const files = { ...target.files };
    if (target.conformanceSpec)
        files[target.conformanceSpec.path] = target.conformanceSpec.content;
    return { files };
}

// Une opération : définition, puis pipeline de son verbe. Rend ses fichiers,
// relatifs à son dossier du client.
async function renderOperation(
    operation,
    backend,
    session,
    productRoot,
    id,
    profile,
    localized,
    rows
) {
    const { contract, reference } = backend;
    const read = operation.method === 'GET';
    if (!read && !MUTATIONS.has(operation.method))
        refuse('CLIENT_METHOD', operation, `uses ${operation.method}`);
    if (
        operation.access?.mode !== 'public' &&
        !session.covered.has(`${reference.id}:${operation.id}`)
    )
        refuse(
            'CLIENT_SESSION_COVERAGE',
            operation,
            'is protected and absent from session.protected_operations'
        );
    if (session.services.get(operation.service_id) !== reference.id)
        refuse(
            'CLIENT_SERVICE_ENDPOINT',
            operation,
            `service ${operation.service_id} has no session endpoint`
        );
    const token = sessionEndpointToken(operation.service_id);
    const { definition, unread, itemId } = (
        read ? readDefinition : commandDefinition
    )(operation, contract, reference, id, rows);
    const document = Buffer.from(JSON.stringify(definition));
    // Le profil est dans la clé : une même définition rendue par les deux
    // piles dans un même processus ne relit jamais la sortie de l'autre.
    const key = sha256(`${profile}\0${localized}\0${token}\0${document}`);
    if (!PIPELINE_MEMO.has(key))
        PIPELINE_MEMO.set(
            key,
            await pipeline(
                read,
                operation,
                token,
                {
                    definitionPath: resolve(productRoot, `${id}.client.json`),
                    definitionDocument: document,
                    artifactRoot: productRoot,
                    localized,
                },
                profile
            ).catch((error) => ({
                refusal: pipelineRefusal(error, operation, productRoot).message,
            }))
        );
    const { files, refusal } = PIPELINE_MEMO.get(key);
    if (refusal) throw new ClientRefusal(refusal);
    return {
        verb: read ? 'read' : 'command',
        unread,
        itemId,
        files: { ...files },
    };
}

// Contrats cibles de la conception, triés par identifiant : octets lus dans
// le produit, empreinte calculée sur ces octets.
async function targetContracts(productRoot, design) {
    const backends = [];
    for (const entry of design.backend_contracts ?? []) {
        if (entry.role !== 'target') continue;
        const bytes = await readProductFile(productRoot, entry.snapshot_uri);
        const digest = sha256(bytes);
        if (Object.hasOwn(entry, 'sha256') && entry.sha256 !== digest)
            throw new Error(
                `backend contract digest mismatch: ${entry.snapshot_uri}`
            );
        const contract = parseContractGraph(bytes, productRoot);
        const errors = await verifyBackendContractSnapshots(
            contract,
            productRoot
        );
        if (errors.length) throw new Error(errors.join('\n'));
        backends.push({
            contract,
            reference: {
                uri: entry.snapshot_uri,
                id: contract.contract.id,
                version: contract.contract.version,
                sha256: digest,
            },
        });
    }
    return backends.sort((left, right) =>
        left.reference.id < right.reference.id ? -1 : 1
    );
}

const byId = (left, right) => (left.id < right.id ? -1 : 1);

// Où la CONCEPTION dit que sont les lignes d'une opération : le `source_path`
// de ses liaisons (jugées à la compilation de la conception). Rien n'est
// deviné : sans liaison, ou si deux liaisons se contredisent, l'opération
// reste lue comme une fiche et le rapport nomme ce qui n'est pas lu.
function designRows(design) {
    const paths = new Map();
    for (const { data_bindings: bindings = [] } of design.pages ?? [])
        for (const { operation_ref: ref, source_path: path } of bindings) {
            const key = `${ref.contract_id}:${ref.operation_id}`;
            const known = paths.get(key);
            const same = JSON.stringify(known) === JSON.stringify(path ?? []);
            paths.set(key, !known || same ? (path ?? []) : []);
        }
    return new Map([...paths].filter(([, path]) => path.length));
}

// Client d'une appli extérieure à session, des deux piles (React depuis
// l'étape D, commit 12) ; sans session, aucun point d'accès lié.
// Rend `{ files, report }`, chemins relatifs au dossier du client, ou
// `undefined`.
export async function renderApplicationClient(options) {
    return withContractReads(() => renderClient(options));
}
async function renderClient({
    productRoot,
    appName,
    design,
    experienceId,
    profile,
}) {
    const experience = design.experiences?.find(
        (entry) => entry.id === experienceId
    );
    if (!Object.hasOwn(PIPELINES, profile) || !experience?.session)
        return undefined;
    const config = composedSession(experience.session);
    const session = {
        services: sessionServices(config),
        covered: new Set(
            config.protected_operations.map(
                (entry) => `${entry.contract_id}:${entry.operation_id}`
            )
        ),
    };
    const lines = designRows(design);
    const files = {};
    const operations = [];
    const owners = new Map();
    const groups = new Map();
    const targets = await targetContracts(productRoot, design);
    const challenge = compileChallenge(
        config,
        design,
        new Map(
            targets.map(({ reference, contract }) => [
                reference.id,
                { role: 'target', contract },
            ])
        ),
        canonicalOperationPath
    );
    for (const backend of targets) {
        const domains = operationDomains(
            backend.contract.operations.filter(
                (operation) => !responseMediaRefusal(operation)
            )
        );
        const modules = clientModules(backend.contract);
        for (const operation of [...backend.contract.operations].sort(byId)) {
            const id = clientId(operation.id);
            const entry = {
                contract_id: backend.reference.id,
                operation_id: operation.id,
                client_id: id,
            };
            try {
                const mediaRefusal = responseMediaRefusal(operation);
                if (mediaRefusal) throw new ClientRefusal(mediaRefusal);
                const domain = domains.get(operation.id);
                if (domain.refusal)
                    refuse(domain.refusal, operation, 'cannot derive group');
                if (owners.has(id))
                    refuse(
                        'CLIENT_ID_COLLISION',
                        operation,
                        `has the client id of ${owners.get(id)}`
                    );
                owners.set(id, `${entry.contract_id}:${operation.id}`);
                const rendered = await renderOperation(
                    operation,
                    backend,
                    session,
                    productRoot,
                    id,
                    profile,
                    Boolean(boundApplicationTexts(design)),
                    lines.get(`${entry.contract_id}:${operation.id}`)
                );
                const location = modules.add(
                    id,
                    domain.name,
                    rendered.files,
                    rendered.itemId
                );
                if (!groups.has(domain.name)) groups.set(domain.name, []);
                groups.get(domain.name).push({ id, location });
                entry.module = location;
                operations.push({
                    ...entry,
                    verb: rendered.verb,
                    status: 'rendered',
                    ...(rendered.unread.length
                        ? { unread_fields: rendered.unread }
                        : {}),
                });
            } catch (error) {
                if (!(error instanceof ClientRefusal)) throw error;
                operations.push({
                    ...entry,
                    status: 'refused',
                    reason: error.message,
                });
            }
        }
        for (const [path, content] of Object.entries(modules.finish())) {
            if (Object.hasOwn(files, path))
                throw new Error('CLIENT_MODULE_COLLISION ' + path);
            files[path] = content;
        }
    }
    for (const [group, entries] of groups) {
        files[group + '/index.ts'] = entries
            .map(
                ({ id, location }) =>
                    'export * as ' +
                    camel(id) +
                    " from './" +
                    location.slice(group.length + 1) +
                    "';\n"
            )
            .join('');
    }
    const rendered = operations.filter((entry) => entry.status === 'rendered');
    if (
        config.logout_operation_ref &&
        !rendered.some(
            (entry) =>
                entry.contract_id === config.logout_operation_ref.contract_id &&
                entry.operation_id ===
                    config.logout_operation_ref.operation_id &&
                entry.verb === 'command'
        )
    )
        throw new Error('SESSION_PROTOCOL_LOGOUT_CLIENT');
    const report = {
        schema_version: '1.0.0',
        kind: 'socle-client-report',
        contract_operations: operations.length,
        rendered: rendered.length,
        refused: operations.length - rendered.length,
        operations,
    };
    files[CLIENT_REPORT] = `${JSON.stringify(report, null, 2)}\n`;
    return {
        ...(challenge ? { challenge } : {}),
        files: await canonicalClient(appName, files),
        report,
    };
}

// Forme canonique des fichiers du client, à leur chemin du PRODUIT (même
// configuration que la disposition du socle, qui ne les reformate pas) ;
// gardée en mémoire du processus sous ce chemin et l'empreinte du contenu :
// une coque rendue plusieurs fois par commande ne les reformate qu'une fois.
const CANONICAL_MEMO = new Map();
async function canonicalClient(appName, files) {
    const base = `${socleRoot(appName)}/${SOCLE_CLIENT_DIR}/`;
    const key = (path, content) => `${base}${path}\0${sha256(content)}`;
    const missing = Object.entries(files).filter(
        ([path, content]) => !CANONICAL_MEMO.has(key(path, content))
    );
    const formatted = await canonicalizeGeneratedFiles(
        Object.fromEntries(
            missing.map(([path, content]) => [`${base}${path}`, content])
        )
    );
    for (const [path, content] of missing)
        CANONICAL_MEMO.set(key(path, content), formatted[`${base}${path}`]);
    return Object.fromEntries(
        Object.entries(files).map(([path, content]) => [
            path,
            CANONICAL_MEMO.get(key(path, content)),
        ])
    );
}
