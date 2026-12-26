// Nœuds du plan d'exécution d'une page (lecture et commande), extraits de
// `page-execution-plan.mjs` sans changement de comportement (lot 2, étape C,
// commit 7a : le fichier approchait du plafond de 800 lignes).
import { plannedSource, suppliedByPage } from './action-input-source.mjs';
import {
    actionAuthorizationCapabilities,
    compileActionAuthorization,
} from './action-authorization.mjs';

const ACCESS_RANK = { public: 0, authenticated: 1, authorized: 2 };

function fail(message) {
    throw new Error(`page execution planner: ${message}`);
}

export function primitiveReference(artifact, model, operationId) {
    return {
        uri: artifact.uri,
        sha256: artifact.sha256,
        kind: model.kind,
        schema_version: model.schema_version,
        model_id: model.model_id,
        operation_id: operationId,
    };
}

export function assertPageAccess(page, operation, nodeId) {
    if (ACCESS_RANK[page.access.mode] < ACCESS_RANK[operation.access.mode]) {
        fail(`${nodeId} requires stronger access than page ${page.id}`);
    }
    const permissions = new Set(page.access.permissions);
    for (const permission of operation.access.permissions) {
        if (!permissions.has(permission))
            fail(`${nodeId} requires missing page permission ${permission}`);
    }
}

export function assertBackendReference(pageContract, model, nodeId) {
    const reference = pageContract.backend_contracts.find(
        (candidate) => candidate.id === model.backend_contract.id
    );
    if (!reference || reference.role !== 'target')
        fail(`${nodeId} references a backend absent from the page targets`);
    if (reference.sha256 !== model.backend_contract.sha256)
        fail(`${nodeId} backend contract hash differs from the page contract`);
}

function queryCapabilities(query) {
    const execution = query.controller.execution;
    const capabilities = [
        `query.cache.${execution.cache.mode}${execution.cache.scope ? `.${execution.cache.scope}` : ''}@1`,
        `query.concurrency.${execution.concurrency}@1`,
        `query.retry.${execution.retry.mode}@1`,
        `query.stale-data.reload-${execution.stale_data.on_reload}.error-${execution.stale_data.on_error}@1`,
    ];
    if (execution.cancellation.on_destroy)
        capabilities.push('query.cancellation.on-destroy@1');
    if (execution.cancellation.on_superseded)
        capabilities.push('query.cancellation.on-superseded@1');
    return capabilities;
}

function actionCapabilities(action) {
    const execution = action.controller.execution;
    return [
        `action.concurrency.${execution.concurrency}@1`,
        `action.idempotency.${execution.idempotency.mode}@1`,
        `action.invalidation.${execution.invalidation.mode}@1`,
        `action.post-success.${execution.post_success.mode}@1`,
        `action.retry.${execution.retry.mode}@1`,
        ...(action.model_graph
            ? [
                  'action.typed-result@1',
                  'action.declared-errors@1',
                  ...(action.port.input.kind === 'none'
                      ? ['action.body.none@1']
                      : []),
                  ...commandCapabilities(action),
              ]
            : []),
    ];
}

// Lot 2, commit 7 : ce qu'une commande sur une entité existante exige de sa
// composition, chaque capacité seulement si elle sert (paramètres de chemin
// ou de requête, succès sans corps, entrée typée au-delà du texte requis).
function commandCapabilities(action) {
    return [
        ...(action.transport.parameters ? ['action.parameters@1'] : []),
        ...(action.port.output.kind === 'none' ? ['action.result.none@1'] : []),
        ...(action.port.input.fields.some(
            (field) =>
                field.type.kind !== 'primitive' ||
                field.type.name !== 'string' ||
                !field.required ||
                field.nullable ||
                field.allowed_values !== undefined
        )
            ? ['action.typed-input@1']
            : []),
    ];
}

function authenticationCapabilities(operation) {
    const authentication = operation.request_policy.authentication;
    if (authentication.mode === 'omit') return ['host.authentication.omit@1'];
    return authentication.schemes.map(
        (scheme) => `host.authentication.${scheme.kind}@1`
    );
}

export function compileQueryNode(load, resolved, page, pageContract) {
    const { artifact, model, operation } = resolved;
    assertBackendReference(pageContract, model, load.id);
    assertPageAccess(page, operation, load.id);
    const declared = new Map();
    for (const binding of load.parameter_bindings) {
        const key = `${binding.parameter_in}:${binding.parameter_name}`;
        if (declared.has(key)) fail(`${load.id} duplicates parameter ${key}`);
        declared.set(key, binding);
    }
    const expected = new Set(
        operation.transport.parameters.map(
            (parameter) => `${parameter.in}:${parameter.name}`
        )
    );
    for (const key of declared.keys()) {
        if (!expected.has(key))
            fail(`${load.id} binds unknown parameter ${key}`);
    }
    const inputBindings = operation.transport.parameters.map((parameter) => {
        const key = `${parameter.in}:${parameter.name}`;
        const binding = declared.get(key);
        if (parameter.required && !binding)
            fail(`${load.id} is missing required parameter ${key}`);
        return binding
            ? {
                  input_field: parameter.source_field,
                  source: {
                      kind: binding.source_kind,
                      ref: binding.source_ref,
                  },
                  target: {
                      kind: 'backend-parameter',
                      in: parameter.in,
                      name: parameter.name,
                  },
                  type: structuredClone(parameter.type),
              }
            : null;
    });
    return {
        id: load.id,
        primitive_ref: primitiveReference(artifact, model, operation.id),
        operation_ref: structuredClone(load.operation_ref),
        // Lot 2, commit 10 (L-10-5) : une fiche (lecture `object`).
        ...(operation.transport.result.kind === 'object'
            ? { read: 'record' }
            : {}),
        scope: 'page',
        trigger: 'page-enter',
        input_bindings: inputBindings.filter(Boolean),
        state: {
            initial: operation.controller.initial_state,
            values: [...operation.controller.states],
        },
        presentation: {
            loading_state_id: load.loading_state_id,
            success_state_id: load.success_state_id,
            empty_state_id: load.empty_state_id ?? null,
            error_state_id: load.error_state_id,
        },
        capabilities: [
            ...queryCapabilities(operation),
            ...authenticationCapabilities(operation),
        ].sort(),
    };
}

// Lot 2, commit 7 : `number` est le primitif du contrat (`typeRef`) ;
// `decimal` n'en est pas un.
const CONTROL_TYPES = {
    text: new Set(['string', 'uuid']),
    'multiline-text': new Set(['string']),
    password: new Set(['string']),
    number: new Set(['decimal', 'integer', 'number']),
    date: new Set(['date', 'datetime']),
    select: new Set(['string', 'uuid']),
    toggle: new Set(['boolean']),
    file: new Set(['binary']),
    photo: new Set(['binary']),
};

function assertControlType(control, field, nodeId) {
    const primitive = field.type?.kind === 'primitive' ? field.type.name : null;
    if (!CONTROL_TYPES[control.kind]?.has(primitive))
        fail(
            `${nodeId} control ${control.id} is incompatible with ${primitive ?? 'non-primitive'} input ${field.name}`
        );
    if (field.required && !control.required)
        fail(`${nodeId} required input ${field.name} needs a required control`);
}

// Provenance d'une valeur : un contrôle de type compatible, ou ce que la page
// fournit elle-même, déjà jugé par la conception.
function actionSource(action, binding, controls, inputField) {
    if (suppliedByPage(binding)) return plannedSource(binding);
    const control = controls.get(binding.control_id);
    if (!control)
        fail(`${action.id} references unknown control ${binding.control_id}`);
    assertControlType(control, inputField, action.id);
    return { kind: 'control', ref: control.id };
}

// Liaisons des paramètres d'une commande (lot 2, commit 7) : chaque paramètre
// lié par le modèle (`transport.parameters`) et requis l'est par exactement
// un contrôle, de type compatible ; un paramètre inconnu ou lié deux fois :
// refus nommé.
function commandParameterBindings(action, operation, bindings, controls) {
    const parameters = operation.transport.parameters ?? [];
    const seen = new Set();
    for (const binding of bindings) {
        const place = binding.target_kind.replace('-parameter', '');
        const key = `${place}:${binding.target_name}`;
        if (seen.has(key)) fail(`${action.id} duplicates parameter ${key}`);
        seen.add(key);
        if (
            !parameters.some(
                (parameter) =>
                    parameter.in === place &&
                    parameter.name === binding.target_name
            )
        )
            fail(`${action.id} binds unknown parameter ${key}`);
    }
    return parameters.flatMap((parameter) => {
        const binding = bindings.find(
            (candidate) =>
                candidate.target_kind === `${parameter.in}-parameter` &&
                candidate.target_name === parameter.name
        );
        if (!binding) {
            if (parameter.required)
                fail(
                    `${action.id} is missing required parameter ${parameter.in}:${parameter.name}`
                );
            return [];
        }
        const inputField = operation.port.input.fields.find(
            (field) => field.name === parameter.source_field
        );
        return [
            {
                input_field: inputField.name,
                source: actionSource(action, binding, controls, inputField),
                target: {
                    kind: 'backend-parameter',
                    in: parameter.in,
                    name: parameter.name,
                },
                type: structuredClone(inputField.type),
            },
        ];
    });
}

export function compileCommandNode(
    action,
    resolved,
    page,
    pageContract,
    availableQueryIds
) {
    const { artifact, model, operation } = resolved;
    assertBackendReference(pageContract, model, action.id);
    assertPageAccess(page, operation, action.id);
    const controls = new Map(
        page.controls.map((control) => [control.id, control])
    );
    const declared = new Map();
    const parameterBindings = [];
    for (const binding of action.input_bindings) {
        // Lot 2, commit 7 (L-7-6) : un paramètre de chemin ou de requête se
        // lie depuis un contrôle ; un en-tête reste refusé, nommé.
        if (
            binding.target_kind === 'path-parameter' ||
            binding.target_kind === 'query-parameter'
        ) {
            parameterBindings.push(binding);
            continue;
        }
        if (binding.target_kind === 'header-parameter')
            fail(
                `${action.id} cannot bind header parameter ${binding.target_name}: header parameters are not supported`
            );
        if (binding.target_kind !== 'body-field')
            fail(
                `${action.id} only supports body-field bindings in action-request v2`
            );
        if (declared.has(binding.target_name))
            fail(`${action.id} duplicates body field ${binding.target_name}`);
        declared.set(binding.target_name, binding);
    }
    const parameterInputs = commandParameterBindings(
        action,
        operation,
        parameterBindings,
        controls
    );
    const inputBindings = operation.request_model.fields.map((requestField) => {
        const binding = declared.get(requestField.name);
        if (requestField.required && !binding)
            fail(
                `${action.id} is missing required body field ${requestField.name}`
            );
        if (!binding) return null;
        const inputField = operation.port.input.fields.find(
            (field) => field.name === requestField.source_field
        );
        if (!inputField)
            fail(
                `${action.id} cannot resolve primitive input ${requestField.source_field}`
            );
        return {
            input_field: inputField.name,
            source: actionSource(action, binding, controls, inputField),
            target: { kind: 'body-field', name: requestField.name },
            type: structuredClone(inputField.type),
        };
    });
    for (const target of declared.keys()) {
        if (
            !operation.request_model.fields.some(
                (field) => field.name === target
            )
        )
            fail(`${action.id} binds unknown body field ${target}`);
    }
    const invalidationMode = operation.controller.execution.invalidation.mode;
    const invalidates = [...(action.invalidates_load_ids ?? [])].sort();
    if (invalidationMode === 'none' && invalidates.length > 0)
        fail(
            `${action.id} declares invalidation targets but its action-request policy is none`
        );
    if (invalidationMode === 'caller-declared' && invalidates.length === 0)
        fail(`${action.id} requires at least one invalidation target`);
    for (const targetId of invalidates) {
        if (!availableQueryIds.has(targetId))
            fail(`${action.id} invalidates unknown page query ${targetId}`);
    }
    return {
        id: action.id,
        primitive_ref: primitiveReference(artifact, model, operation.id),
        operation_ref: structuredClone(action.operation_ref),
        scope: 'page',
        trigger: 'user',
        input_bindings: [...inputBindings.filter(Boolean), ...parameterInputs],
        state: {
            initial: operation.controller.initial_state,
            values: [...operation.controller.states],
        },
        presentation: {
            available_in_state_ids: [...action.available_in_state_ids].sort(),
            success_state_id: action.success_state_id,
            error_state_id: action.error_state_id,
        },
        authorization: compileActionAuthorization(action.authorization),
        invalidates,
        capabilities: [
            ...actionCapabilities(operation),
            ...actionAuthorizationCapabilities(action.authorization),
            ...authenticationCapabilities(operation),
        ].sort(),
    };
}
