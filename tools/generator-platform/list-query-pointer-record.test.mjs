// Une fiche rangée sous une enveloppe (`{ refus, message, data: { … } }`) se
// lit au pointeur déclaré (`{ kind: 'object', record_pointer }`), sur les deux
// piles, et le client par opération la lit dès que la conception dit où elle
// est. Rien n'est deviné. Contrats fictifs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import {
    assertQueryOutputBinding,
    designBindingError,
} from './core/data-binding-projection.mjs';
import { contractModels } from './core/list-query-collection.mjs';
import { sampleResponse } from './core/list-query-conformance.mjs';
import {
    compileListQueryV2ExecutionModel,
    validateListQueryV2ExecutionModel,
} from './core/list-query-v2-compiler.mjs';
import { externalConformanceFixture } from './list-query-v2-targets.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderListQueryConformanceSpec } from './renderers/angular-list-query-conformance-spec.mjs';
import { renderReactExternalListQuery } from './renderers/react-external-list-query.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';

const POINTERS = {
    observatory: '/content/sheet',
    'equipment-hire': '/data',
};
const tokens = (domain) => POINTERS[domain].slice(1).split('/');

// La fiche du domaine, rangée au pointeur ; `edit` retouche le contrat.
function enveloped(domain, edit = () => undefined) {
    const backend = entityCommandContract(domain);
    const contract = structuredClone(backend.contract);
    const { inspect: record } = entityReadDefinitions(backend, domain);
    const operation = contract.operations.find(
        ({ id }) => id === record.operations[0].operation_ref.operation_id
    );
    const { body } = operation.responses.find(
        ({ outcome }) => outcome === 'success'
    );
    const base = contract.models.find(({ id }) => id === body.model_id);
    const field = (name, type) => ({
        name,
        description: base.description,
        required: true,
        nullable: false,
        type,
        evidence: structuredClone(base.evidence),
    });
    let inner = { kind: 'model', model_id: base.id };
    for (const [depth, name] of tokens(domain).toReversed().entries()) {
        const model = {
            ...structuredClone(base),
            id: `${domain}-envelope-${depth}`,
            fields: [
                field(name, inner),
                field('note', { kind: 'primitive', name: 'string' }),
            ],
        };
        contract.models.push(model);
        inner = { kind: 'model', model_id: model.id };
    }
    body.model_id = inner.model_id;
    body.envelope = { kind: 'none' };
    edit(contract, operation);
    const document = bytesOf(contract);
    record.backend_contract.sha256 = createHash('sha256')
        .update(document)
        .digest('hex');
    record.operations[0].result = {
        kind: 'object',
        record_pointer: POINTERS[domain],
    };
    return { contract, document, uri: backend.uri, record, operation, base };
}
const compile = ({ record, document, uri }) =>
    compileListQueryV2ExecutionModel({
        definition: record,
        backendContractDocument: document,
        backendContractUri: uri,
        profile: 'external',
    });

test('fiche désignée : compilée au profil extérieur, refus nommés', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = enveloped(domain);
        const model = compile(backend);
        assert.deepEqual(validateListQueryV2ExecutionModel(model), [], domain);
        const [query] = model.queries;
        assert.equal(query.transport.result.record_pointer, POINTERS[domain]);
        assert.deepEqual(query.port.output, {
            kind: 'object',
            item_model_id: query.read_model.id,
        });
        for (const change of [
            (result) => (result.record_pointer = 'data'),
            (result) => (result.extra = 1),
            (result) => delete result.page_model_id,
        ]) {
            const broken = structuredClone(model);
            change(broken.queries[0].transport.result);
            assert.ok(
                validateListQueryV2ExecutionModel(broken).some((error) =>
                    error.includes('port.output: does not match')
                ),
                String(change)
            );
        }
        for (const [pointer, reason] of [
            ['/absent', 'crosses absent, not a required object field'],
            [POINTERS[domain] + '/note', 'crosses note, not a required'],
        ]) {
            const wrong = enveloped(domain);
            wrong.record.operations[0].result.record_pointer = pointer;
            assert.throws(
                () => compile(wrong),
                (error) =>
                    error.message.includes(
                        `LIST_QUERY_EXTERNAL_RECORD_POINTER: record pointer ${pointer}: ${reason}`
                    ),
                pointer
            );
        }
    }
});

async function decoder(t, files) {
    const dir = await mkdtemp(join(tmpdir(), 'pointer-record-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const [, source] = Object.entries(files).find(([path]) =>
        path.endsWith('.decoder.ts')
    );
    const output = ts
        .transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ES2022,
            },
        })
        .outputText.replace(
            /^import .*InvalidPayloadError.*$/m,
            'class InvalidPayloadError extends Error {} class ServerResponseError extends Error {}'
        );
    const path = join(dir, 'decoder.mjs');
    await writeFile(path, output);
    const module = await import(pathToFileURL(path).href);
    return Object.values(module).find((value) => typeof value === 'function');
}

test('fiche désignée : le décodeur rendu lit la fiche et elle seule, deux piles', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = enveloped(domain);
        const model = compile(backend);
        const [query] = model.queries;
        const path = tokens(domain);
        const sample = sampleResponse(query);
        const wire = path.reduce((node, key) => node[key], sample);
        const parent = (body) =>
            path.slice(0, -1).reduce((node, key) => node[key], body);
        for (const render of [
            renderAngularExternalListQuery,
            renderReactExternalListQuery,
        ]) {
            const decode = await decoder(
                t,
                render(model, { module: '@fixture/session', token: 'SERVICE' })
                    .files
            );
            const record = decode(sample);
            assert.ok(Object.isFrozen(record), domain);
            assert.deepEqual(
                { ...record },
                Object.fromEntries(
                    query.read_model.fields.map((entry) => [
                        entry.name,
                        wire[entry.source_field],
                    ])
                )
            );
            // Un champ que le contrat ne déclare pas, à chaque étage.
            const wider = structuredClone(sample);
            wider.ajout = 1;
            parent(wider)[path.at(-1)].carte = { type: 'Polygon' };
            assert.deepEqual(decode(wider), record);
            for (const value of [undefined, null, [], 'texte']) {
                const other = structuredClone(sample);
                parent(other)[path.at(-1)] = value;
                assert.throws(() => decode(other), undefined, String(value));
            }
        }
        const spec = renderListQueryConformanceSpec(
            query,
            externalConformanceFixture(query, backend.contract)
        );
        assert.match(spec, /const PAGE = \{/);
        assert.ok(
            spec.includes(`atPointer(PAGE, "${POINTERS[domain]}", item)`)
        );
    }
});

test('fiche désignée : la conception et le plan demandent le même chemin', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { contract, operation, base, ...rest } = enveloped(domain);
        const [query] = compile({ contract, ...rest }).queries;
        const operation_ref = {
            contract_id: contract.contract.id,
            operation_id: operation.id,
        };
        const binding = {
            id: 'fiche',
            operation_ref,
            response_status: query.transport.success_response_status,
            model_id: base.id,
            source_path: tokens(domain),
            field_names: [],
        };
        const refuse = (message) => {
            throw new Error(message);
        };
        const design = (change) =>
            designBindingError({
                binding: { ...binding, ...change },
                operation,
                producers: [
                    {
                        kind: 'query',
                        identity: `${operation_ref.contract_id}:${operation.id}`,
                    },
                ],
                resolveModel: contractModels(contract),
            });
        assert.equal(design({}), undefined, domain);
        assertQueryOutputBinding(binding, query, refuse);
        assert.match(design({ source_path: ['absent'] }), /or a record/);
        assert.throws(
            () =>
                assertQueryOutputBinding(
                    { ...binding, source_path: [] },
                    query,
                    refuse
                ),
            /write source_path/
        );
    }
});
