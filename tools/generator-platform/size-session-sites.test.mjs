import { externalizeSession } from './test-support/session-protocol-fixture.mjs';
import {
    compilePageSessionBinding,
    validatePageSessionBinding,
} from './core/page-session-binding.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { rm } from 'node:fs/promises';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';
import {
    resolveApplicationSession,
    validateApplicationSessions,
} from './core/application-design-session.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import {
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';
import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import { validateJsonSchema } from './validate-ir.mjs';
import { readFile } from 'node:fs/promises';
test('T11 T13 : neuf opérations distinctes, dix échecs et dix présentations par commande', () => {
    const backend = entityCommandContract('observatory');
    const { contract } = backend;
    for (const name of ['entity-update', 'entity']) {
        const m = contract.models.find(
            (model) => model.id === 'observatory-' + name
        );
        const template = m.fields.find(
            (item) =>
                item.type.kind === 'primitive' && item.type.name === 'string'
        );
        for (let j = m.fields.length; j < 33; j++)
            m.fields.push({ ...template, name: 'extra' + j });
    }
    const operation = contract.operations.find(
        (op) => op.id === 'observatory-modify'
    );
    const invalid = operation.responses.find(
        (response) => response.status === 422
    );
    for (
        let status = 410;
        operation.responses.filter((r) => r.outcome === 'error').length < 10;
        status++
    )
        operation.responses.push({ ...invalid, status });
    const copies = Array.from({ length: 8 }, (_, i) => ({
        ...operation,
        id: 'change-' + i,
        path: '/other-' + i + operation.path,
    }));
    contract.operations.push(...copies);
    backend.document = bytesOf(contract);
    backend.sha256 = sha256(backend.document);
    const definition = entityCommandDefinitions(backend, 'observatory').modify;
    const original = definition.operations[0];
    for (const op of copies)
        definition.operations.push({
            ...original,
            id: op.id,
            operation_ref: { operation_id: op.id },
            result_model: { ...original.result_model, id: op.id + '-result' },
        });
    const model = compileActionRequestV2ExecutionModel({
        definition,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
    });
    assert.equal(model.actions.length, 9);
    assert.equal(model.actions.at(-1).id, 'change-7');
    for (const action of model.actions) {
        assert.equal(action.request_model.fields.at(-1).name, 'extra32');
        assert.equal(action.result_model.fields.at(-1).source_field, 'extra32');
        assert.equal(action.failures.http_responses.length, 10);
        assert.equal(action.error_presentations.length, 10);
        assert.deepEqual(
            action.error_presentations.map((x) => x.status).sort(),
            action.failures.http_responses.map((x) => x.status).sort()
        );
    }
});

test('T14 T15 : 65 routes, cinq étapes et toutes les opérations protégées liées', async (t) => {
    const schema = JSON.parse(
        await readFile(
            new URL('./schemas/session-protocol.schema.json', import.meta.url)
        )
    );
    const f = await createApplicationSessionFixture({
        operationCopies: 24,
        pageCommandsOnly: true,
    });
    t.after(() => rm(f.root, { recursive: true, force: true }));
    const { design, contracts, schemas } = f;
    const experience = design.experiences[0];
    const session = experience.session;
    const template = session.stages[0];
    const page = design.pages.find((p) => p.id === template.page_id);
    const dashboard = design.pages.find(
        (p) => p.id === session.landing_page_id
    );
    for (let i = design.pages.length; i < 65; i++) {
        const stage = session.stages.length < 5;
        const next = structuredClone(stage ? page : dashboard);
        next.id = 'page_' + sha256('new' + i).slice(0, 16);
        next.path = '/new-' + i;
        if (stage) {
            const clone = structuredClone(template);
            clone.id = 'review-' + i;
            clone.page_id = clone.completion.producer.page_id = next.id;
            const producer = next.actions.find(
                (a) => a.id === clone.completion.producer.action_id
            );
            producer.operation_ref.operation_id +=
                '-copy-' + (session.stages.length + 1);
            session.stages.push(clone);
        }
        experience.page_ids.push(next.id);
        design.pages.push(next);
    }
    assert.ok(session.protected_operations.length >= 65);
    assert.deepEqual(
        validateApplicationSessions(
            design,
            schemas['application-design'],
            contracts
        ),
        []
    );
    const resolved = resolveApplicationSession(design, experience, contracts);
    assert.equal(resolved.routes.length, 65);
    assert.equal(resolved.routes.at(-1).path, '/new-64');
    assert.equal(resolved.stages.at(-1).id, 'review-8');
    assert.equal(
        resolved.protected_operations.at(-1).operation_id,
        session.protected_operations.at(-1).operation_id
    );
    const entry = f.pages.get(session.producer.page_id);
    const model = f.actions.get(resolved.producer_operation.operation_id).model;
    const operation = structuredClone(model.actions[0]);
    const fields = operation.result_model.fields;
    for (let i = fields.length; i < 33; i++)
        fields.push({ name: 'additional' + i, source_field: 'wire' + i });
    const binding = compilePageSessionBinding(
        {
            schema_version: '1.0.0',
            experience: { session: resolved },
            page: entry.page,
        },
        [
            {
                source: entry.plan.command_nodes[0],
                resolved: { model, operation },
            },
        ]
    );
    const plan = { ...entry.plan, session: binding };
    assert.equal(
        binding.effects[0].canonical_fields.at(-1).source_field,
        'wire32'
    );
    assert.deepEqual(validatePageSessionBinding(plan), []);
    binding.effects[0].canonical_fields[32].name = fields[0].name;
    assert.deepEqual(validatePageSessionBinding(plan), [
        'PAGE_SESSION_BINDING',
    ]);
    const protocol = externalizeSession(
        structuredClone(design),
        'session.json'
    ).document;
    assert.deepEqual(validateJsonSchema(protocol, schema), []);
    session.protected_operations.at(-1).operation_id = 'absent';
    assert.throws(() =>
        resolveApplicationSession(design, experience, contracts)
    );
});
