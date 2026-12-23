import { isDeepStrictEqual } from 'node:util';
import {
    actionGraphTypeAtPointer,
    projectActionResultGraph,
} from './action-request-result-graph.mjs';

function requireBinding(ok, reason = 'OPERATION') {
    if (!ok) throw new Error('SESSION_PROTOCOL_' + reason);
}

// Une issue fermée est un raffinement du corps annoncé pour le statut.
// Chaque champ existe sur le fil. Un champ obligatoire ne peut disparaître,
// un domaine peut seulement être restreint. Les noms internes de modèles
// peuvent différer sur les objets englobants.
function covers(models, wire, branch, visited = new Set()) {
    const key = JSON.stringify([wire, branch]);
    if (visited.has(key)) return;
    visited.add(key);
    const source = models.get(wire).fields;
    const target = models.get(branch).fields;
    for (const field of source)
        requireBinding(
            !field.required ||
                target.some((f) => f.name === field.name && f.required),
            'CHALLENGE_MODEL'
        );
    for (const field of target) {
        const raw = source.find((f) => f.name === field.name);
        requireBinding(
            raw &&
                (!field.nullable || raw.nullable) &&
                isDeepStrictEqual(field.constraints, raw.constraints) &&
                (!raw.allowed_values ||
                    field.allowed_values?.every((v) =>
                        raw.allowed_values.includes(v)
                    )),
            'CHALLENGE_MODEL'
        );
        if (raw.type.kind === 'model' && field.type.kind === 'model')
            covers(models, raw.type.model_id, field.type.model_id, visited);
        else
            requireBinding(
                isDeepStrictEqual(raw.type, field.type),
                'CHALLENGE_MODEL'
            );
    }
}

function validateIssues(session, graph, login) {
    const c = session.challenge;
    const models = new Map(graph.map((m) => [m.id, m]));
    const pending = c.challenge_model_id;
    const accepted = c.session_model_id;
    const status = session.producer.response_status;
    const s = c.selection;
    requireBinding(
        (s.mode === 'status') === (status !== c.challenge_status) &&
            pending !== accepted,
        'CHALLENGE_SELECTION'
    );
    const required = (root, path, kind) => {
        requireBinding(
            !c.envelope_pointer ||
                path === c.envelope_pointer ||
                path.startsWith(c.envelope_pointer + '/'),
            'CHALLENGE_ENVELOPE'
        );
        const field = actionGraphTypeAtPointer(graph, root, path);
        requireBinding(
            field.required &&
                !field.nullable &&
                (!kind || field.type.name === kind),
            'CHALLENGE_FIELD'
        );
        return field;
    };
    const absent = (root, path) => {
        try {
            actionGraphTypeAtPointer(graph, root, path);
        } catch (error) {
            if (error.message === 'AR_GRAPH_POINTER') return;
            throw error;
        }
        requireBinding(false, 'CHALLENGE_OVERLAP');
    };
    for (const [code, root] of [
        [status, accepted],
        [c.challenge_status, pending],
    ]) {
        const wire = login.responses.find(
            (r) => r.status === code && r.outcome === 'success'
        );
        requireBinding(wire);
        covers(models, wire.model, root);
        requireBinding(
            required(root, c.envelope_pointer).type.kind === 'model',
            'CHALLENGE_ENVELOPE'
        );
    }
    required(pending, c.reference_pointer, 'string');
    absent(accepted, c.reference_pointer);
    if (c.lifetime_seconds_pointer)
        required(pending, c.lifetime_seconds_pointer, 'integer');
    for (const path of Object.values(session.projection))
        required(accepted, path);
    absent(pending, session.projection.token_pointer);
    if (s.mode === 'members') {
        for (const [root, path, other] of [
            [pending, s.challenge_pointer, accepted],
            [accepted, s.session_pointer, pending],
        ]) {
            const member = required(root, path);
            requireBinding(
                member.type.kind === 'model' ||
                    member.allowed_values?.length === 1 ||
                    (root === accepted &&
                        path === session.projection.token_pointer),
                'CHALLENGE_VALUE'
            );
            absent(other, path);
        }
    } else if (s.mode === 'literal') {
        requireBinding(
            s.session_value !== s.challenge_value,
            'CHALLENGE_SELECTION'
        );
        for (const [root, value] of [
            [pending, s.challenge_value],
            [accepted, s.session_value],
        ]) {
            const field = required(root, s.pointer);
            requireBinding(
                isDeepStrictEqual(field.allowed_values, [value]),
                'CHALLENGE_VALUE'
            );
        }
    }
}

// Seules les opérations publiques du producteur de cette page peuvent
// participer. Pas de chemin construit à partir des valeurs de formulaire.
export function compileChallenge(session, design, contracts, canonicalPath) {
    const c = session.challenge;
    if (!c) return undefined;
    const page = design.pages.find((p) => p.id === session.producer.page_id);
    requireBinding(
        page?.access.mode === 'public' && session.reconnect_page_id === page.id
    );
    const roots = new Set([c.session_model_id, c.challenge_model_id]);
    const paths = new Set();
    let contract, service;
    function operation(producer, fields, step) {
        const actions = page.actions.filter(
            (action) => action.id === producer.action_id
        );
        const action = actions[0];
        requireBinding(
            actions.length === 1 &&
                action.kind === 'backend' &&
                producer.page_id === page.id
        );
        const ref = action.operation_ref;
        const backend = contracts.get(ref?.contract_id);
        requireBinding(
            backend?.role === 'target' &&
                backend.contract.contract.status !== 'reference'
        );
        contract ??= backend.contract;
        const op = contract.operations.find((o) => o.id === ref.operation_id);
        requireBinding(
            contract === backend.contract &&
                op?.access.mode === 'public' &&
                !op.access.permissions.length &&
                !op.access.security_scheme_ids.length &&
                ['POST', 'PUT', 'PATCH'].includes(op.method) &&
                canonicalPath(op.path) &&
                !paths.has(op.path) &&
                !op.request.parameters.length &&
                op.request.body?.required &&
                isDeepStrictEqual(op.request.body.media_types, [
                    'application/json',
                ])
        );
        paths.add(op.path);
        service ??= op.service_id;
        requireBinding(
            op.service_id === service &&
                session.protected_operations.some(
                    (b) =>
                        b.contract_id === ref.contract_id &&
                        b.service_id === service
                )
        );
        requireBinding(
            new Set(fields).size === fields.length &&
                action.input_bindings.length === fields.length &&
                fields.every((name) =>
                    action.input_bindings.some(
                        (b) =>
                            b.target_kind === 'body-field' &&
                            b.target_name === name
                    )
                )
        );
        const input = op.request.body.model_id;
        roots.add(input);
        const responses = op.responses.map((r) => {
            requireBinding(
                r.body?.media_type === 'application/json' &&
                    r.body.envelope.kind === 'none' &&
                    (r.outcome === 'success'
                        ? r.status >= 200 && r.status < 300
                        : r.status >= 400 && r.status <= 599)
            );
            roots.add(r.body.model_id);
            return {
                status: r.status,
                outcome: r.outcome,
                model: r.body.model_id,
            };
        });
        const success = responses.filter((r) => r.outcome === 'success');
        const errors = responses.filter((r) => r.outcome === 'error');
        requireBinding(
            success.length ===
                (!step && c.selection.mode === 'status' ? 2 : 1) &&
                success.some(
                    (r) =>
                        r.status === producer.response_status &&
                        r.model === producer.result_model_id
                ) &&
                errors.length &&
                (!step?.expired_status ||
                    errors.some((r) => r.status === step.expired_status))
        );
        return { input, method: op.method, path: op.path, responses };
    }
    const v = c.verification;
    const r = c.resend;
    const login = operation(session.producer, [
        c.username_field,
        c.password_field,
    ]);
    const check = operation(v.producer, [v.reference_field, v.code_field], v);
    requireBinding(v.producer.result_model_id === c.session_model_id);
    const repeat = r
        ? operation(r.producer, [r.reference_field], r)
        : undefined;
    const graph = projectActionResultGraph(
        contract.models,
        [...roots],
        new Set(['string', 'number', 'integer', 'boolean', 'null'])
    );
    for (const m of graph)
        requireBinding(
            m.kind === 'object' &&
                !m.additional_properties &&
                m.fields.length &&
                m.fields.every((f) => !f.format),
            'CHALLENGE_MODEL'
        );
    for (const [op, fields] of [
        [login, [c.username_field, c.password_field]],
        [check, [v.reference_field, v.code_field]],
        ...(r ? [[repeat, [r.reference_field]]] : []),
    ]) {
        const body = graph.find((m) => m.id === op.input);
        requireBinding(
            body.fields.length === fields.length &&
                body.fields.every(
                    (f) =>
                        fields.includes(f.name) &&
                        f.type.name === 'string' &&
                        f.required &&
                        !f.nullable
                )
        );
    }
    const code = actionGraphTypeAtPointer(
        graph,
        check.input,
        '/' + v.code_field
    );
    requireBinding(
        !code.allowed_values &&
            (code.constraints?.min_length ?? 0) <= v.length &&
            (code.constraints?.max_length ?? Infinity) >= v.length,
        'CHALLENGE_LENGTH'
    );
    if (r?.delay_seconds_pointer) {
        const limited = repeat.responses.find((e) => e.status === 429);
        requireBinding(
            limited &&
                actionGraphTypeAtPointer(
                    graph,
                    limited.model,
                    r.delay_seconds_pointer
                ).type.name === 'integer',
            'CHALLENGE_DELAY'
        );
    }
    validateIssues(session, graph, login);
    return {
        contract_id: contract.contract.id,
        service_id: service,
        login,
        check,
        ...(repeat ? { repeat } : {}),
        graph,
        challenge: c,
    };
}
