import { responseMediaRefusal } from './response-bodies.mjs';
import { anySignedIn } from './page-access.mjs';
import { compileChallenge } from './session-challenge.mjs';
import { inputBudget } from './input-budget-options.mjs';
import { composedSession } from './session-protocol.mjs';
import { SESSION_DESIGN_VERSIONS } from './application-design-versions.mjs';
import {
    actionGraphTypeAtPointer,
    projectActionResultGraph,
} from './action-request-result-graph.mjs';
import { observationInputPrimitives as observationIO } from './runtime-observation-evidence.mjs';
import { validateJsonSchema } from '../validate-ir.mjs';

const own = (value, key) =>
    value !== null && typeof value === 'object' && Object.hasOwn(value, key);

// Chemin d'opération d'API déclaré par la session (opérations protégées) :
// segments [A-Za-z0-9_.-]+, pour les API versionnées (`/v2.3/…`). Les
// segments `.` et `..`, le segment vide, la barre finale, `%`, `?`, `#`, `\`,
// le protocole et l'hôte restent refusés. Les chemins de page gardent
// canonicalSessionPath, plus strict.
//
// Décision T-C2, a′ (ADR 0108) : un segment ENTIER `{nom}` n'est admis que si
// `nom` est un paramètre de chemin DÉCLARÉ de l'opération (`declared`), une
// seule fois, et chaque paramètre déclaré figure au gabarit. Sans noms
// déclarés, la règle est celle d'avant (O-C5a-2 : un gabarit sans paramètre
// déclaré est refusé). Un gabarit dont le PREMIER segment est un paramètre est
// refusé (il attirerait le Bearer vers `/login`, `/health`…), y compris sous
// une base déjà versionnée (`https://api/v2.3/` puis `/{id}`) : limite écrite.
// Rend `null`, ou la raison du refus.
const PLACEHOLDER_SEGMENT = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/;
export function operationPathRefusal(value, declared = []) {
    if (typeof value !== 'string' || !value.startsWith('/'))
        return 'not-canonical';
    const names = new Set(declared);
    if (value === '/') return names.size ? 'missing-parameter' : null;
    const seen = new Set();
    for (const [index, segment] of value.slice(1).split('/').entries()) {
        const placeholder = PLACEHOLDER_SEGMENT.exec(segment);
        if (!placeholder) {
            if (
                !/^[A-Za-z0-9_.-]+$/.test(segment) ||
                segment === '.' ||
                segment === '..'
            )
                return 'not-canonical';
            continue;
        }
        if (!names.has(placeholder[1])) return 'undeclared-parameter';
        if (seen.has(placeholder[1])) return 'repeated-parameter';
        if (index === 0) return 'leading-parameter';
        seen.add(placeholder[1]);
    }
    return seen.size === names.size ? null : 'missing-parameter';
}

export function canonicalOperationPath(value, declared = []) {
    return operationPathRefusal(value, declared) === null ? value : null;
}

// Noms des paramètres de chemin déclarés d'une opération du contrat.
export const declaredPathParameters = (operation) =>
    (operation?.request?.parameters ?? [])
        .filter((parameter) => parameter.in === 'path')
        .map((parameter) => parameter.name);

// Lot 2, commit 10 (L-10-3) : route d'une page de session, segments
// littéraux canoniques ou paramètres `:<nom>` déclarés par la page (jugés
// par la conception) ; la navigation de la session, elle, ne vise que des
// chemins canoniques (`canonicalSessionPath`).
export function sessionRoutePath(value) {
    return typeof value === 'string' &&
        (value === '/' ||
            /^\/(?:(?:[A-Za-z0-9_-]+|:[a-z][A-Za-z0-9]*)\/)*(?:[A-Za-z0-9_-]+|:[a-z][A-Za-z0-9]*)$/.test(
                value
            )) &&
        canonicalSessionPath(value.replace(/:/g, '')) !== null
        ? value
        : null;
}

export function canonicalSessionPath(value) {
    return typeof value === 'string' &&
        (value === '/' || /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+$/.test(value))
        ? value
        : null;
}

// a′ : un gabarit refusé pour une raison propre aux paramètres est un refus
// NOMMÉ ; un chemin hors grammaire garde le refus de la session.
function operationPathRefused(binding, operation) {
    const reason = operationPathRefusal(
        binding.path,
        declaredPathParameters(operation)
    );
    if (reason && reason !== 'not-canonical')
        throw new Error(
            `APP_SESSION_OPERATION_PATH: protected operation ${binding.contract_id}:${binding.operation_id} path ${binding.path} is refused (${reason})`
        );
    return reason !== null;
}

// Un refus nomme le fichier, le champ, puis ce qu'il faut y écrire. `at` rend
// la place d'un champ de la session (`sessionPlace`).
const refuse = (place, reason) => {
    throw new Error(`APP_SESSION_BINDING ${place}: ${reason}`);
};
const check = (ok, place, reason) => ok || refuse(place, reason);

// Avec un protocole partagé, la conception ne garde que ses pages et ses
// actions. Tout le reste de ces champs vit dans le fichier du protocole.
const SHARED =
    /^(?:storage|projection|menu|protected_operations|logout_operation_ref|challenge|producer|stages\[[^\]]*\]\.(?:predicate|completion))(?![a-z_])/;
const sessionPlace = (experience) => (field) => {
    const uri = experience.session.protocol_ref?.snapshot_uri;
    return uri && SHARED.test(field) && !/\.(?:page|action)_id$/.test(field)
        ? `${uri} $.${field}`
        : `$.experiences[${experience.id}].session.${uri ? field.replace('.completion.producer.', '.completion.') : field}`;
};

function typeAt(graph, modelId, pointer, place) {
    try {
        return actionGraphTypeAtPointer(graph, modelId, pointer);
    } catch (error) {
        if (error.message !== 'AR_GRAPH_POINTER') throw error;
        return refuse(
            place,
            `the contract does not declare ${pointer} on model ${modelId}; correct the pointer or declare the field in the contract`
        );
    }
}

function primitive(field, names, place) {
    check(
        field.type.kind === 'primitive' && names.includes(field.type.name),
        place,
        `the contract field must be ${names.join(' or ')}`
    );
    return field;
}

function modelAt(graph, modelId, pointer, place) {
    const field = typeAt(graph, modelId, pointer, place);
    const model =
        field.type.kind === 'model' &&
        graph.find((entry) => entry.id === field.type.model_id);
    check(
        model?.kind === 'object',
        place,
        'the contract field must be an object'
    );
    return { field, model };
}

function stringArray(graph, modelId, pointer, place) {
    const { type } = typeAt(graph, modelId, pointer, place);
    check(
        type.kind === 'array' &&
            type.items.kind === 'primitive' &&
            type.items.name === 'string',
        place,
        'the contract field must be an array of strings'
    );
}

function producerBinding(
    producer,
    pages,
    contracts,
    allowed,
    publicProducer,
    at
) {
    const access = publicProducer ? 'public' : 'authenticated';
    const page = pages.get(producer.page_id);
    check(
        page && allowed.has(page.id),
        at('page_id'),
        `page ${producer.page_id} is not in this experience`
    );
    check(
        page.access.mode === access,
        at('page_id'),
        `page ${page.id} must have ${access} access`
    );
    const action = page.actions.find(
        (entry) => entry.id === producer.action_id
    );
    check(
        action?.kind === 'backend',
        at('action_id'),
        `page ${page.id} has no backend action ${producer.action_id}`
    );
    const reference = action.operation_ref;
    const contract = contracts.get(reference?.contract_id);
    const named = `action ${action.id} of page ${page.id}`;
    check(
        contract?.role === 'target' &&
            contract.contract.contract.status !== 'reference',
        at('action_id'),
        `${named} must use an adopted target contract`
    );
    const operation = contract.contract.operations.find(
        (entry) => entry.id === reference.operation_id
    );
    check(
        operation &&
            operation.access.mode === access &&
            !operation.access.permissions.length &&
            ['POST', 'PUT', 'PATCH', 'DELETE'].includes(operation.method),
        at('action_id'),
        `${named} must call a POST, PUT, PATCH or DELETE operation with ${access} access and no permission`
    );
    const mediaRefusal = responseMediaRefusal(operation);
    check(!mediaRefusal, at('response_status'), mediaRefusal);
    const response = operation.responses.find(
        (entry) =>
            entry.status === producer.response_status &&
            entry.outcome === 'success'
    );
    check(
        response?.body?.media_type === 'application/json',
        at('response_status'),
        `operation ${operation.id} declares no JSON success response ${producer.response_status}`
    );
    check(
        response.body.model_id === producer.result_model_id,
        at('result_model_id'),
        `operation ${operation.id} answers ${response.body.model_id}`
    );
    const graph = projectActionResultGraph(contract.contract.models, [
        producer.result_model_id,
    ]);
    check(
        graph.find((entry) => entry.id === producer.result_model_id)?.kind ===
            'object',
        at('result_model_id'),
        `model ${producer.result_model_id} must be an object`
    );
    return { page, action, contract, operation, graph };
}

function menuBinding(graph, rootId, session, at) {
    const items = (field, place) => {
        check(
            field.type.kind === 'array' && field.type.items.kind === 'model',
            place,
            'the contract field must be an array of objects'
        );
        return field.type.items.model_id;
    };
    const menu = at('projection.menu_pointer');
    let id = items(
        typeAt(graph, rootId, session.projection.menu_pointer, menu),
        menu
    );
    const models = new Map(graph.map((model) => [model.id, model]));
    const seen = new Set();
    const actions = session.menu.actions_pointer;
    let declared = false;
    while (id) {
        check(
            !seen.has(id) &&
                seen.size < inputBudget().depth &&
                models.get(id)?.kind === 'object',
            at('menu.children_pointer'),
            'menu items must be objects, nested without a cycle'
        );
        seen.add(id);
        for (const name of ['label_pointer', 'path_pointer']) {
            const place = at('menu.' + name);
            primitive(
                typeAt(graph, id, session.menu[name], place),
                ['string'],
                place
            );
        }
        if (actions !== undefined) {
            let field;
            try {
                field = actionGraphTypeAtPointer(graph, id, actions);
            } catch (error) {
                if (error.message !== 'AR_GRAPH_POINTER') throw error;
            }
            if (field) {
                stringArray(graph, id, actions, at('menu.actions_pointer'));
                declared = true;
            }
        }
        const children = session.menu.children_pointer;
        if (children === undefined) break;
        const place = at('menu.children_pointer');
        // Leaves may omit the declared children field entirely. An existing
        // field still has to be a typed array, never arbitrary JSON.
        let next;
        try {
            next = actionGraphTypeAtPointer(graph, id, children);
        } catch {
            check(
                seen.size > 1,
                place,
                `the contract does not declare ${children} on menu items (model ${id}); declare this array in the contract, or remove children_pointer for a flat menu`
            );
            break;
        }
        id = items(next, place);
    }
    check(
        actions === undefined || declared,
        at('menu.actions_pointer'),
        'expected a declared array of action names on menu entries'
    );
}

// Champs de la session qui portent ce pointeur, pour le nommer.
const pointerFields = (value, pointer, path = '') =>
    Object.entries(value).flatMap(([key, entry]) => {
        const at = Array.isArray(value)
            ? `${path}[${entry?.id ?? key}]`
            : path + (path && '.') + key;
        if (entry && typeof entry === 'object')
            return pointerFields(entry, pointer, at);
        return /pointer$/.test(key) && entry === pointer ? [at] : [];
    });

function challengeBinding(session, design, contracts, at) {
    try {
        compileChallenge(session, design, contracts, canonicalOperationPath);
    } catch (error) {
        const [field] =
            error.message === 'AR_GRAPH_POINTER'
                ? pointerFields(session, error.pointer)
                : [];
        if (!field) throw error;
        refuse(
            at(field),
            `the contract does not declare ${error.pointer} on model ${error.model_id}; correct the pointer or declare the field in the contract`
        );
    }
}

// Versions de conception qui portent une session : 1.1.0, et 1.2.0 qui ne
// fait qu'y ajouter l'identité du produit (`design.identity.prefix`).

export function resolveApplicationSession(design, experience, contracts) {
    const session = composedSession(experience.session);
    const of = (field) => `$.experiences[${experience.id}].${field}`;
    check(session, of('session'), 'this experience declares no session');
    const at = sessionPlace(experience);
    check(
        SESSION_DESIGN_VERSIONS.has(design.schema_version),
        '$.schema_version',
        `${design.schema_version} has no session`
    );
    check(experience.channel === 'web', of('channel'), 'expected web');
    check(
        experience.offline_policy === 'none',
        of('offline_policy'),
        'a session requires none'
    );
    check(session.storage === 'tab', at('storage'), 'expected tab');
    const pages = new Map(design.pages.map((page) => [page.id, page]));
    const allowed = new Set(experience.page_ids);
    check(
        allowed.size === experience.page_ids.length,
        of('page_ids'),
        'a page is listed twice'
    );
    for (const id of allowed) {
        const page = pages.get(id);
        check(page, of('page_ids'), `page ${id} is not declared`);
        check(
            sessionRoutePath(page.path),
            `$.pages[${id}].path`,
            `${page.path} is not a session route: literal segments of letters, digits, _ or -, or declared :parameters`
        );
    }
    challengeBinding(session, design, contracts, at);
    const connection = producerBinding(
        session.producer,
        pages,
        contracts,
        allowed,
        true,
        (name) => at('producer.' + name)
    );
    const root = session.producer.result_model_id;
    const projection = session.projection;
    const projected = (name) => [
        connection.graph,
        root,
        projection[name],
        at('projection.' + name),
    ];
    primitive(
        typeAt(...projected('token_pointer')),
        ['string'],
        at('projection.token_pointer')
    );
    const subject = modelAt(...projected('subject_pointer'));
    stringArray(...projected('allowed_paths_pointer'));
    if (projection.permissions_pointer !== undefined)
        stringArray(...projected('permissions_pointer'));
    menuBinding(connection.graph, root, session, at);
    const signIn = session.producer.page_id;
    check(
        experience.entry_page_id === signIn,
        of('entry_page_id'),
        `expected the sign-in page ${signIn}`
    );
    check(
        session.reconnect_page_id === signIn,
        at('reconnect_page_id'),
        `expected the sign-in page ${signIn}`
    );
    const stageIds = new Set();
    const stagePages = new Set();
    const completionOperations = new Set();
    const stages = session.stages.map((stage) => {
        const place = (field) => at(`stages[${stage.id}].${field}`);
        const { completion: declared, predicate } = stage;
        check(!stageIds.has(stage.id), place('id'), 'declared twice');
        check(
            !stagePages.has(stage.page_id) &&
                stage.page_id !== signIn &&
                stage.page_id !== session.landing_page_id,
            place('page_id'),
            `page ${stage.page_id} must be neither the sign-in page, the landing page, nor the page of another stage`
        );
        check(
            declared.producer.page_id === stage.page_id,
            place('completion.producer.page_id'),
            `expected the stage page ${stage.page_id}`
        );
        stageIds.add(stage.id);
        stagePages.add(stage.page_id);
        // A challenge may omit the subject. Establishment requires it at
        // runtime; stage fields must be required inside that decoded subject.
        const prefix = projection.subject_pointer + '/';
        const pointer = place('predicate.pointer');
        const field = predicate.pointer.startsWith(prefix)
            ? typeAt(
                  connection.graph,
                  subject.model.id,
                  predicate.pointer.slice(projection.subject_pointer.length),
                  pointer
              )
            : typeAt(connection.graph, root, predicate.pointer, pointer);
        check(field.required, pointer, 'the contract field must be required');
        if (predicate.operator === 'is-null')
            check(
                field.nullable || field.type.name === 'null',
                pointer,
                'is-null requires a nullable contract field'
            );
        else {
            check(
                predicate.operator === 'is-true',
                place('predicate.operator'),
                'expected is-null or is-true'
            );
            primitive(field, ['boolean'], pointer);
        }
        const completion = producerBinding(
            declared.producer,
            pages,
            contracts,
            allowed,
            false,
            (name) => place('completion.producer.' + name)
        );
        const key = completion.contract.id + ':' + completion.operation.id;
        check(
            !completionOperations.has(key),
            place('completion.producer.action_id'),
            `operation ${key} already completes another stage`
        );
        completionOperations.add(key);
        if (declared.result_condition) {
            const condition = place('completion.result_condition.pointer');
            const result = typeAt(
                completion.graph,
                declared.producer.result_model_id,
                declared.result_condition.pointer,
                condition
            );
            primitive(result, ['boolean'], condition);
            check(
                result.required && !result.nullable,
                condition,
                'the contract field must be required and never null'
            );
        }
        return structuredClone(stage);
    });
    const landing = pages.get(session.landing_page_id);
    check(
        allowed.has(landing?.id) && landing.access.mode === 'authenticated',
        at('landing_page_id'),
        `page ${session.landing_page_id} must belong to this experience with authenticated access`
    );
    for (const pageId of allowed)
        check(
            pages.get(pageId).access.mode !== 'authorized' ||
                projection.permissions_pointer !== undefined ||
                session.menu.actions_pointer !== undefined,
            at('projection.permissions_pointer'),
            `required, page ${pageId} declares permissions`
        );
    const covered = new Set();
    for (const [index, binding] of session.protected_operations.entries()) {
        const place = (field) =>
            at(`protected_operations[${index}]` + (field ? '.' + field : ''));
        const key = binding.contract_id + ':' + binding.operation_id;
        const entry = contracts.get(binding.contract_id);
        const operation = entry?.contract.operations.find(
            (value) => value.id === binding.operation_id
        );
        check(
            entry?.role === 'target' && operation,
            place('operation_id'),
            `the target contract has no operation ${key}`
        );
        check(
            !covered.has(key),
            place('operation_id'),
            `${key} is listed twice`
        );
        check(
            operation.access.mode !== 'public',
            place(''),
            `${key} is public; remove it from the protected operations`
        );
        for (const name of ['service_id', 'method', 'path'])
            check(
                binding[name] === operation[name],
                place(name),
                `${key} declares ${operation[name]} in the contract`
            );
        check(
            !operationPathRefused(binding, operation),
            place('path'),
            `${binding.path} is not a canonical path`
        );
        const [scheme, ...others] = operation.access.security_scheme_ids;
        check(
            !others.length && binding.security_scheme_id === scheme,
            place('security_scheme_id'),
            others.length
                ? `${key} declares several security schemes`
                : `${key} declares ${scheme} in the contract`
        );
        check(
            entry.contract.security_schemes.find(({ id }) => id === scheme)
                ?.kind === 'bearer',
            place('security_scheme_id'),
            `${scheme} must be a bearer scheme`
        );
        covered.add(key);
    }
    if (session.logout_operation_ref) {
        const { contract_id, operation_id } = session.logout_operation_ref;
        const operation = contracts
            .get(contract_id)
            ?.contract.operations.find(({ id }) => id === operation_id);
        if (
            !covered.has(contract_id + ':' + operation_id) ||
            !['POST', 'PUT', 'PATCH', 'DELETE'].includes(operation?.method) ||
            operation.parameters?.length ||
            operation.request?.body
        )
            throw new Error('SESSION_PROTOCOL_LOGOUT_OPERATION');
        const mediaRefusal = responseMediaRefusal(operation);
        if (mediaRefusal) throw new Error(mediaRefusal);
    }
    for (const pageId of allowed) {
        const page = pages.get(pageId);
        for (const trigger of [
            ...page.loads,
            ...page.actions.filter((action) => action.kind === 'backend'),
        ]) {
            const reference = trigger.operation_ref;
            const entry = contracts.get(reference.contract_id);
            const operation = entry?.contract.operations.find(
                (value) => value.id === reference.operation_id
            );
            const key = reference.contract_id + ':' + reference.operation_id;
            check(
                operation?.access.mode === 'public' || covered.has(key),
                at('protected_operations'),
                `page ${pageId} uses ${key} (${trigger.id}); add this operation, or remove it from the page`
            );
        }
    }
    return {
        ...sessionRenderConfiguration(design, experience),
        stages,
        experience_id: experience.id,
        producer_operation: {
            contract_id: connection.contract.id,
            operation_id: connection.operation.id,
        },
    };
}

// Renderers consume this explicit transport declaration after native design
// validation. No hidden cache or implicit transfer of dependency state.
export function sessionRenderConfiguration(design, experience) {
    const pages = new Map(design.pages.map((page) => [page.id, page]));
    return {
        ...structuredClone(composedSession(experience.session)),
        routes: experience.page_ids.map((id) => {
            const page = pages.get(id);
            check(
                page && sessionRoutePath(page.path),
                `$.experiences[${experience.id}].page_ids`,
                `page ${id} has no session route`
            );
            return {
                page_id: id,
                path: page.path,
                access: structuredClone(page.access),
            };
        }),
    };
}

export function validateApplicationSessions(design, schema, contracts) {
    const sessions = (design.experiences ?? []).filter((experience) =>
        own(experience, 'session')
    );
    if (!SESSION_DESIGN_VERSIONS.has(design.schema_version))
        return sessions.length ? ['APP_SESSION_VERSION'] : [];
    try {
        // Reuse the own-only native schema parser: inherited properties must
        // never become an alternative to a closed session declaration.
        const bytes = Buffer.from(JSON.stringify(schema));
        if (
            bytes.length > 524288 ||
            validateJsonSchema(design, observationIO.parseSchema(bytes)).length
        )
            return ['APP_SESSION_SCHEMA'];
        if (sessions.length > 1) return ['APP_SESSION_UNSUPPORTED'];
        for (const experience of sessions)
            resolveApplicationSession(design, experience, contracts);
        return [];
    } catch (error) {
        return [
            /^(?:APP_SESSION_(?:OPERATION_PATH:|BINDING )|SESSION_PROTOCOL_)/.test(
                String(error?.message)
            )
                ? error.message
                : 'APP_SESSION_BINDING $.experiences: the session does not match its contract' +
                  (/^AR_[A-Z_]+$/.test(String(error?.message))
                      ? ` (${error.message})`
                      : ''),
        ];
    }
}

// Le menu du service peut mener à chaque page fixe qui attend son chemin.
// Une fille reste atteignable par sa source, une étape par la session.
export function validateExperienceGraph(experience, pages, errors) {
    const allowed = new Set(experience.page_ids ?? []);
    // La déclaration ajoute un arc depuis la liste, sans créer de point d’entrée.
    const children = new Map();
    for (const id of allowed) {
        const source = pages.get(id)?.access?.path_from_page_id;
        if (!allowed.has(source)) continue;
        if (!children.has(source)) children.set(source, []);
        children.get(source).push(id);
    }
    const visited = new Set([experience.entry_page_id]);
    const session = experience.session;
    if (session) {
        for (const id of allowed) {
            const page = pages.get(id);
            if (
                canonicalSessionPath(page?.path) &&
                ['authenticated', 'authorized'].includes(page.access?.mode) &&
                !anySignedIn(page) &&
                page.access.path_from_page_id === undefined &&
                !session.stages.some((stage) => stage.page_id === id)
            )
                visited.add(id);
        }
    }
    const queue = [...visited];
    while (queue.length > 0) {
        const page = pages.get(queue.shift());
        const destinations = (page?.actions ?? [])
            .filter((action) => action.kind === 'navigate')
            .map((action) => action.destination_page_id);
        if (
            experience.session &&
            page?.id === experience.session.producer.page_id
        )
            destinations.push(
                ...experience.session.stages.map((stage) => stage.page_id),
                experience.session.landing_page_id
            );
        destinations.push(...(children.get(page?.id) ?? []));
        for (const destination of destinations) {
            if (allowed.has(destination) && !visited.has(destination)) {
                visited.add(destination);
                queue.push(destination);
            }
        }
    }
    for (const pageId of allowed) {
        if (!visited.has(pageId))
            errors.push(
                `$.experiences[${experience.id}]: unreachable page ${pageId}`
            );
        const page = pages.get(pageId);
        if (
            experience.offline_policy !== 'none' &&
            (page?.loads?.length > 0 ||
                page?.actions?.some((action) => action.kind === 'backend')) &&
            !page.states.some((state) => state.kind === 'offline')
        )
            errors.push(
                `$.experiences[${experience.id}]: page ${pageId} needs an offline state`
            );
    }
}
