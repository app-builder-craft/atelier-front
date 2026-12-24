import { INPUT_DEPTH_LIMIT, withInputBudget } from './input-budget-options.mjs';
import { parseInputJson } from './input-limits.mjs';
import { readFileSync } from 'node:fs';

import { validateJsonSchema } from '../validate-ir.mjs';
import { safeRelativePath } from './external-application-paths.mjs';
import { sha256 } from './generation-manifest.mjs';
import { observationInputPrimitives } from './runtime-observation-evidence.mjs';

// Le schéma livré avec l’atelier est chargé avant les options de la CLI.
// Son budget interne ne s’applique jamais au protocole du produit.
const schema = withInputBudget(
    { bytes: 512 * 1024, depth: INPUT_DEPTH_LIMIT },
    () =>
        observationInputPrimitives.parseSchema(
            readFileSync(
                new URL(
                    '../schemas/session-protocol.schema.json',
                    import.meta.url
                )
            )
        )
);
const compositions = new WeakMap();
const seal = new WeakMap();
const fail = (reason) => {
    throw new Error(reason);
};

// Le refus nomme chaque champ fautif. Le seul choix global du schéma lie la
// version au défi ; il n'est dit que s'il est seul en cause.
function schemaRefusal(path, errors) {
    const named = errors.filter((error) => !error.startsWith('$: must match'));
    return (
        'SESSION_PROTOCOL_SCHEMA ' +
        path +
        ': ' +
        (named.length
            ? named.join('; ')
            : '$.challenge: required with schema_version 1.1.0, refused with 1.0.0')
    );
}

export function protocolPaths(design) {
    return (design.experiences ?? []).flatMap((experience) => {
        if (!Object.hasOwn(experience.session ?? {}, 'protocol_ref')) return [];
        if (design.schema_version !== '1.4.0') fail('SESSION_PROTOCOL_VERSION');
        const reference = experience.session.protocol_ref;
        if (
            !reference ||
            typeof reference !== 'object' ||
            Object.keys(reference).length !== 1
        )
            fail('SESSION_PROTOCOL_REFERENCE');
        return [safeRelativePath(reference.snapshot_uri)];
    });
}

export function composeSession(design, session, protocol) {
    const linked = (binding, source) => {
        const action = design.pages
            .find((page) => page.id === binding?.page_id)
            ?.actions.find(({ id }) => id === binding.action_id);
        if (
            action?.operation_ref?.contract_id !==
                source.operation_ref.contract_id ||
            action?.operation_ref?.operation_id !==
                source.operation_ref.operation_id
        )
            fail('SESSION_PROTOCOL_OPERATION');
        return {
            ...binding,
            response_status: source.response_status,
            result_model_id: source.result_model_id,
        };
    };
    const stages = new Map(session.stages?.map((stage) => [stage.id, stage]));
    if (
        stages.size !== session.stages?.length ||
        stages.size !== protocol.stages.length
    )
        fail('SESSION_PROTOCOL_STAGES');
    const { protocol_ref: _reference, ...local } = session;
    const { schema_version: _version, kind: _kind, ...shared } = protocol;
    if (Boolean(local.challenge) !== Boolean(shared.challenge))
        fail('SESSION_PROTOCOL_OPERATION');
    const challenge = structuredClone(shared.challenge);
    if (challenge) {
        for (const name of ['verification', 'resend']) {
            const binding = {
                page_id: local.producer.page_id,
                action_id: local.challenge[name + '_action_id'],
            };
            const step = challenge[name];
            if (Boolean(step) !== Boolean(binding.action_id))
                fail('SESSION_PROTOCOL_OPERATION');
            if (step) step.producer = linked(binding, step.producer);
        }
    }
    return {
        ...(challenge ? { challenge } : {}),
        storage: shared.storage,
        producer: linked(local.producer, shared.producer),
        projection: shared.projection,
        stages: shared.stages.map((stage) => {
            const binding = stages.get(stage.id);
            if (!binding) fail('SESSION_PROTOCOL_STAGES');
            const { producer, ...completion } = stage.completion;
            return {
                id: stage.id,
                page_id: binding.page_id,
                predicate: stage.predicate,
                completion: {
                    producer: linked(binding.completion, producer),
                    ...completion,
                },
            };
        }),
        landing_page_id: local.landing_page_id,
        reconnect_page_id: local.reconnect_page_id,
        logout_label: local.logout_label,
        menu: shared.menu,
        protected_operations: shared.protected_operations,
        ...(shared.logout_operation_ref
            ? { logout_operation_ref: shared.logout_operation_ref }
            : {}),
    };
}

export async function bindSessionProtocols(design, read) {
    const paths = protocolPaths(design);
    const digests = new Map();
    for (const path of new Set(paths)) {
        const bytes = await read(path);
        let protocol;
        try {
            protocol = parseInputJson(Buffer.from(bytes), 'session');
        } catch (error) {
            if (/^INPUT_TOO_/.test(error.message)) throw error;
            fail('SESSION_PROTOCOL_JSON');
        }
        const errors = validateJsonSchema(protocol, schema);
        if (errors.length) fail(schemaRefusal(path, errors));
        digests.set(path, sha256(bytes));
        for (const { session } of design.experiences)
            if (session?.protocol_ref?.snapshot_uri === path)
                compositions.set(
                    session,
                    composeSession(design, session, protocol)
                );
    }
    seal.set(design, digests);
}

export function assertProtocolSource(design, path, bytes) {
    const recorded = seal.get(design)?.get(path);
    if (recorded !== undefined && recorded !== sha256(bytes))
        fail('SESSION_PROTOCOL_CHANGED');
}

export function composedSession(session) {
    if (!Object.hasOwn(session ?? {}, 'protocol_ref')) return session;
    const merged = compositions.get(session);
    if (!merged) fail('SESSION_PROTOCOL_UNCOMPOSED');
    return merged;
}
