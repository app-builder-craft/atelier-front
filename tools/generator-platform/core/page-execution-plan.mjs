import { createHash } from 'node:crypto';

import { validateJsonSchema } from '../validate-ir.mjs';
import { validateActionRequestV2ExecutionModel } from './action-request-v2-compiler.mjs';
import { validateCompiledActionAuthorization } from './action-authorization.mjs';
import {
    assertActionOutputBinding,
    assertQueryOutputBinding,
} from './data-binding-projection.mjs';
import { validateListQueryV2ExecutionModel } from './list-query-v2-compiler.mjs';
import {
    absentTextBindingError,
    absentTextError,
    missingAbsentTextError,
} from './absent-text.mjs';
import {
    duplicateValues,
    parsePageArtifact as parseArtifact,
    isNormalizedRelativeUri,
    compilePageSessionBinding,
    validatePageSessionBinding,
    sessionCapabilityRequirements,
    parsePageSchema,
} from './page-session-binding.mjs';
import { compileCommandNode, compileQueryNode } from './page-plan-nodes.mjs';

function fail(message) {
    throw new Error(`page execution planner: ${message}`);
}

function sha256(content) {
    return createHash('sha256').update(content).digest('hex');
}

function exactKeys(value, expected) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return false;
    const actual = Object.keys(value).sort();
    const wanted = [...expected].sort();
    return (
        actual.length === wanted.length &&
        actual.every((key, index) => key === wanted[index])
    );
}

function collectOperations(artifacts, collectionKey) {
    return artifacts.flatMap((artifact) =>
        artifact.value[collectionKey].map((operation) => ({
            artifact,
            model: artifact.value,
            operation,
            identity: `${artifact.value.backend_contract.id}:${operation.transport.operation_id}`,
        }))
    );
}

function resolveOperation(operations, reference, label) {
    const identity = `${reference.contract_id}:${reference.operation_id}`;
    const matches = operations.filter(
        (candidate) => candidate.identity === identity
    );
    if (matches.length === 0) fail(`${label} has no primitive for ${identity}`);
    if (matches.length > 1)
        fail(`${label} has ambiguous primitives for ${identity}`);
    return matches[0];
}

function compileOutputBinding(binding, producers) {
    const identity = `${binding.operation_ref.contract_id}:${binding.operation_ref.operation_id}`;
    const matches = producers.filter(
        (producer) => producer.resolved.identity === identity
    );
    if (matches.length === 0)
        fail(`${binding.id} has no producer node for ${identity}`);
    if (matches.length > 1)
        fail(
            `${binding.id} has ambiguous producer nodes for ${identity}; application-design must name producer_node_id`
        );
    const [{ kind, node, resolved }] = matches;
    const operation = resolved.operation;
    let output;
    if (kind === 'query') {
        assertQueryOutputBinding(binding, operation, fail);
        if (binding.field_names.length > 0)
            fail(
                `${binding.id} cannot select fields directly from a list response`
            );
        output = {
            // Lot 2, commit 10 (L-10-5) : une fiche lie UN enregistrement.
            kind:
                operation.transport.result.kind === 'object'
                    ? 'record'
                    : 'list',
            model_id: operation.read_model.id,
            fields: operation.read_model.fields
                .map((field) => field.name)
                .sort(),
        };
    } else {
        assertActionOutputBinding(binding, operation, fail);
        const requested =
            binding.field_names.length > 0
                ? new Set(binding.field_names)
                : new Set(
                      operation.result_model.fields.map(
                          (field) => field.source_field
                      )
                  );
        const fields = operation.result_model.fields
            .filter((field) => requested.has(field.source_field))
            .map((field) => field.name)
            .sort();
        if (fields.length !== requested.size)
            fail(`${binding.id} selects an unresolved action result field`);
        output = {
            kind: 'result',
            model_id: operation.result_model.id,
            fields,
        };
    }
    // X5 C5 (B+) : le texte d'absence entre au plan SCELLÉ, d'où la
    // composition le publie ; sa forme est jugée par `absent-text.mjs`.
    const invalid = absentTextBindingError(binding, kind);
    if (invalid) fail(invalid);
    return {
        id: binding.id,
        producer_node_id: node.id,
        output,
        presentation_state_ids: [...binding.visible_in_state_ids].sort(),
        ...(Object.hasOwn(binding, 'absent_text')
            ? { absent_text: binding.absent_text }
            : {}),
    };
}

function validatePageContract(value, applicationDesignSchema) {
    const errors = [];
    if (
        !exactKeys(value, [
            'schema_version',
            'kind',
            'design_ref',
            'design',
            'experience',
            'backend_contracts',
            'page',
        ])
    )
        errors.push('$: page contract keys are not closed');
    if (!['1.0.0', '1.1.0'].includes(value?.schema_version))
        errors.push('$.schema_version: expected 1.0.0 or 1.1.0');
    if (value?.kind !== 'page-realization-contract')
        errors.push('$.kind: expected page-realization-contract');
    errors.push(
        // Lot 2, commit 10 : la page de la conception 1.3.0 (paramètres de
        // chemin) ; son schéma contient celui des versions antérieures.
        ...validateJsonSchema(
            value?.page,
            applicationDesignSchema.$defs.page13,
            applicationDesignSchema,
            '$.page'
        )
    );
    for (const [index, reference] of (value?.backend_contracts ?? []).entries())
        errors.push(
            ...validateJsonSchema(
                reference,
                applicationDesignSchema.$defs.backendContract,
                applicationDesignSchema,
                `$.backend_contracts[${index}]`
            )
        );
    for (const duplicate of duplicateValues(
        (value?.backend_contracts ?? []).map((entry) => entry?.id)
    ))
        errors.push(`$.backend_contracts: duplicate id ${duplicate}`);
    const page = value?.page;
    for (const key of [
        'states',
        'controls',
        'actions',
        'loads',
        'data_bindings',
        'regions',
    ]) {
        for (const duplicate of duplicateValues(
            (page?.[key] ?? []).map((entry) => entry?.id)
        ))
            errors.push(`$.page.${key}: duplicate id ${duplicate}`);
    }
    const states = new Map(
        (page?.states ?? []).map((entry) => [entry.id, entry.kind])
    );
    const assertState = (id, kinds, path) => {
        const kind = states.get(id);
        if (!kind) errors.push(`${path}: unresolved state ${id}`);
        else if (!kinds.includes(kind))
            errors.push(`${path}: state ${id} must be ${kinds.join(' or ')}`);
    };
    if (page?.initial_state_id)
        assertState(
            page.initial_state_id,
            [...new Set(states.values())],
            '$.page.initial_state_id'
        );
    for (const [index, load] of (page?.loads ?? []).entries()) {
        assertState(
            load.loading_state_id,
            ['loading'],
            `$.page.loads[${index}].loading_state_id`
        );
        assertState(
            load.success_state_id,
            ['ready', 'success'],
            `$.page.loads[${index}].success_state_id`
        );
        if (load.empty_state_id)
            assertState(
                load.empty_state_id,
                ['empty'],
                `$.page.loads[${index}].empty_state_id`
            );
        assertState(
            load.error_state_id,
            ['error'],
            `$.page.loads[${index}].error_state_id`
        );
    }
    for (const [index, action] of (page?.actions ?? []).entries()) {
        if (action.kind !== 'backend') continue;
        for (const stateId of action.available_in_state_ids ?? [])
            assertState(
                stateId,
                [...new Set(states.values())],
                `$.page.actions[${index}].available_in_state_ids`
            );
        assertState(
            action.success_state_id,
            ['ready', 'success'],
            `$.page.actions[${index}].success_state_id`
        );
        assertState(
            action.error_state_id,
            ['error'],
            `$.page.actions[${index}].error_state_id`
        );
    }
    for (const [index, binding] of (page?.data_bindings ?? []).entries()) {
        for (const stateId of binding.visible_in_state_ids ?? [])
            assertState(
                stateId,
                [...new Set(states.values())],
                `$.page.data_bindings[${index}].visible_in_state_ids`
            );
    }
    if (!value?.design?.id || !value?.design?.version)
        errors.push('$.design: id and version are required');
    return errors;
}

function sortedIds(entries) {
    return entries.map((entry) => entry?.id).sort();
}

function sameValues(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
}

export function validatePageExecutionPlan(plan, schema) {
    const errors = [
        ...validateJsonSchema(plan, parsePageSchema(schema)),
        ...validatePageSessionBinding(plan),
    ];
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return errors;
    const queryNodes = plan.query_nodes ?? [];
    const commandNodes = plan.command_nodes ?? [];
    const outputBindings = plan.output_bindings ?? [];
    if (!isNormalizedRelativeUri(plan?.source?.page_contract?.uri))
        errors.push(
            '$.source.page_contract.uri: must be a normalized relative path'
        );
    for (const [entries, path] of [
        [queryNodes, '$.query_nodes'],
        [commandNodes, '$.command_nodes'],
        [outputBindings, '$.output_bindings'],
    ]) {
        for (const duplicate of duplicateValues(
            entries.map((entry) => entry?.id)
        ))
            errors.push(`${path}: duplicate id ${duplicate}`);
        if (
            !sameValues(
                entries.map((entry) => entry?.id),
                sortedIds(entries)
            )
        )
            errors.push(`${path}: entries must be sorted by id`);
    }
    const allNodes = [...queryNodes, ...commandNodes];
    for (const duplicate of duplicateValues(allNodes.map((node) => node?.id)))
        errors.push(`$.nodes: duplicate id ${duplicate}`);
    const nodes = new Map(allNodes.map((node) => [node?.id, node]));
    const queryIds = new Set(queryNodes.map((node) => node?.id));
    for (const [index, node] of queryNodes.entries()) {
        const path = `$.query_nodes[${index}]`;
        if (!isNormalizedRelativeUri(node?.primitive_ref?.uri))
            errors.push(
                `${path}.primitive_ref.uri: must be a normalized relative path`
            );
        if (node?.primitive_ref?.kind !== 'list-query-execution-model')
            errors.push(
                `${path}.primitive_ref.kind: expected list-query-execution-model`
            );
        if (!node?.state?.values?.includes(node?.state?.initial))
            errors.push(`${path}.state.initial: must belong to values`);
    }
    for (const [index, node] of commandNodes.entries()) {
        const path = `$.command_nodes[${index}]`;
        errors.push(
            ...validateCompiledActionAuthorization(
                node?.authorization,
                node?.capabilities,
                path
            )
        );
        if (!isNormalizedRelativeUri(node?.primitive_ref?.uri))
            errors.push(
                `${path}.primitive_ref.uri: must be a normalized relative path`
            );
        if (node?.primitive_ref?.kind !== 'action-request-execution-model')
            errors.push(
                `${path}.primitive_ref.kind: expected action-request-execution-model`
            );
        if (!node?.state?.values?.includes(node?.state?.initial))
            errors.push(`${path}.state.initial: must belong to values`);
        if (
            !sameValues(
                node?.invalidates ?? [],
                [...(node?.invalidates ?? [])].sort()
            )
        )
            errors.push(`${path}.invalidates: entries must be sorted`);
        for (const target of node?.invalidates ?? []) {
            if (!queryIds.has(target))
                errors.push(
                    `${path}.invalidates: unresolved query node ${target}`
                );
        }
        const invalidationCapabilities = (node?.capabilities ?? []).filter(
            (capability) => capability.startsWith('action.invalidation.')
        );
        if (invalidationCapabilities.length !== 1) {
            errors.push(
                `${path}.capabilities: exactly one action invalidation capability is required`
            );
        } else if (
            invalidationCapabilities[0] === 'action.invalidation.none@1' &&
            (node?.invalidates ?? []).length > 0
        ) {
            errors.push(
                `${path}.invalidates: action.invalidation.none@1 forbids targets`
            );
        } else if (
            invalidationCapabilities[0] ===
                'action.invalidation.caller-declared@1' &&
            (node?.invalidates ?? []).length === 0
        ) {
            errors.push(
                `${path}.invalidates: action.invalidation.caller-declared@1 requires targets`
            );
        }
    }
    for (const [index, binding] of outputBindings.entries()) {
        const path = `$.output_bindings[${index}]`;
        const producer = nodes.get(binding?.producer_node_id);
        if (!producer) {
            errors.push(`${path}.producer_node_id: unresolved node`);
            continue;
        }
        const expectedKind = !queryIds.has(producer.id)
            ? 'result'
            : producer.read === 'record'
              ? 'record'
              : 'list';
        if (binding?.output?.kind !== expectedKind)
            errors.push(`${path}.output.kind: expected ${expectedKind}`);
        if (Object.hasOwn(binding, 'absent_text')) {
            if (expectedKind === 'result')
                errors.push(
                    `${path}.absent_text: PAGE_ABSENT_TEXT_INVALID: read bindings only`
                );
            const absent = absentTextError(binding.absent_text);
            if (absent) errors.push(`${path}.absent_text: ${absent}`);
        }
    }
    const expectedCapabilities = [
        'composition.independent-node-state@1',
        'composition.producer-node-binding@1',
        ...sessionCapabilityRequirements(plan),
        ...allNodes.flatMap((node) => node?.capabilities ?? []),
    ];
    const canonicalCapabilities = [...new Set(expectedCapabilities)].sort();
    if (!sameValues(plan.required_capabilities, canonicalCapabilities))
        errors.push(
            '$.required_capabilities: must equal the exact canonical union of node requirements'
        );
    return errors;
}

export function compilePageExecutionPlan({
    pageContract,
    sessionResolution,
    listQueryModels = [],
    actionRequestModels = [],
    applicationDesignSchema,
    pageExecutionPlanSchema,
}) {
    if (!applicationDesignSchema || !pageExecutionPlanSchema)
        fail('application design and page execution plan schemas are required');
    applicationDesignSchema = parsePageSchema(applicationDesignSchema);
    const pageArtifact = parseArtifact(pageContract, 'page contract', (value) =>
        validatePageContract(value, applicationDesignSchema)
    );
    const queryArtifacts = listQueryModels.map((artifact, index) =>
        parseArtifact(artifact, `list-query model ${index}`, (value) =>
            validateListQueryV2ExecutionModel(value)
        )
    );
    const actionArtifacts = actionRequestModels.map((artifact, index) =>
        parseArtifact(artifact, `action-request model ${index}`, (value) =>
            validateActionRequestV2ExecutionModel(value)
        )
    );
    const queryOperations = collectOperations(queryArtifacts, 'queries');
    const actionOperations = collectOperations(actionArtifacts, 'actions');
    const page = pageArtifact.value.page;
    const backendActions = page.actions.filter(
        (action) => action.kind === 'backend'
    );
    const sessionMode =
        pageArtifact.value.schema_version === '1.1.0' ||
        pageArtifact.value.experience.session !== undefined;
    if (
        sessionMode
            ? page.loads.length + backendActions.length === 0
            : page.loads.length === 0 || backendActions.length === 0
    )
        fail(
            'a composed plan requires at least one query node and one command node'
        );
    const queryPairs = page.loads.map((load) => ({
        source: load,
        resolved: resolveOperation(
            queryOperations,
            load.operation_ref,
            load.id
        ),
    }));
    // Lot 2, commit 9 : un fichier s'enregistre par la façade de sa lecture ;
    // une page ne le charge jamais.
    const fileLoad = queryPairs.find(
        ({ resolved }) => resolved.operation.transport.result.kind === 'file'
    );
    if (fileLoad)
        fail(
            `PAGE_FILE_LOAD: page load ${fileLoad.source.id} reads a file; a file is saved by its read facade, never loaded by a page`
        );
    const commandPairs = backendActions.map((action) => ({
        source: action,
        resolved: resolveOperation(
            actionOperations,
            action.operation_ref,
            action.id
        ),
    }));
    const nodeIds = [
        ...queryPairs.map(({ source }) => source.id),
        ...commandPairs.map(({ source }) => source.id),
    ];
    const duplicateNodeIds = duplicateValues(nodeIds);
    if (duplicateNodeIds.length > 0)
        fail(`duplicate node id ${duplicateNodeIds[0]}`);
    const queryNodes = queryPairs
        .map(({ source, resolved }) =>
            compileQueryNode(source, resolved, page, pageArtifact.value)
        )
        .sort((left, right) => left.id.localeCompare(right.id));
    const queryNodeIds = new Set(queryNodes.map((node) => node.id));
    const commandNodes = commandPairs
        .map(({ source, resolved }) =>
            compileCommandNode(
                source,
                resolved,
                page,
                pageArtifact.value,
                queryNodeIds
            )
        )
        .sort((left, right) => left.id.localeCompare(right.id));
    const producers = [
        ...queryPairs.map(({ source, resolved }) => ({
            kind: 'query',
            node: source,
            resolved,
        })),
        ...commandPairs.map(({ source, resolved }) => ({
            kind: 'command',
            node: source,
            resolved,
        })),
    ];
    const outputBindings = page.data_bindings
        .map((binding) => compileOutputBinding(binding, producers))
        .sort((left, right) => left.id.localeCompare(right.id));
    const missingText = missingAbsentTextError(queryPairs, outputBindings);
    if (missingText) fail(missingText);
    const session = compilePageSessionBinding(
        pageArtifact.value,
        commandPairs,
        pageArtifact.sha256,
        sessionResolution
    );
    const requiredCapabilities = [
        'composition.independent-node-state@1',
        'composition.producer-node-binding@1',
        ...queryNodes.flatMap((node) => node.capabilities),
        ...commandNodes.flatMap((node) => node.capabilities),
    ];
    const model = {
        schema_version: session ? '1.1.0' : '1.0.0',
        ...(session ? { session } : {}),
        kind: 'page-execution-plan',
        plan_id: `plan_${sha256(`${pageArtifact.value.design.id}:${page.id}`).slice(0, 16)}`,
        source: {
            page_contract: {
                uri: pageArtifact.uri,
                sha256: pageArtifact.sha256,
                design_id: pageArtifact.value.design.id,
                design_version: pageArtifact.value.design.version,
                page_id: page.id,
            },
        },
        page: {
            id: page.id,
            access: structuredClone(page.access),
            state_mode: 'independent-nodes',
        },
        required_capabilities: [
            ...new Set([
                ...requiredCapabilities,
                ...sessionCapabilityRequirements({
                    schema_version: session ? '1.1.0' : '1.0.0',
                }),
            ]),
        ].sort(),
        query_nodes: queryNodes,
        command_nodes: commandNodes,
        output_bindings: outputBindings,
    };
    const errors = validatePageExecutionPlan(model, pageExecutionPlanSchema);
    if (errors.length > 0)
        fail(`compiled plan is invalid\n${errors.join('\n')}`);
    return model;
}

export { validatePageExecutionCapabilities } from './page-session-binding.mjs';
