import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { parseStructuredSource } from './core/source-document.mjs';
import { CONTRACT, validDocument } from './fixtures/openapi-test-document.mjs';

const backendContractSchema = JSON.parse(
    await readFile(
        new URL('./schemas/backend-contract.schema.json', import.meta.url),
        'utf8'
    )
);

function compile(document = validDocument()) {
    return compileOpenApiBackendContract({
        document,
        snapshotUri: 'contracts/sample-app.openapi.yaml',
        snapshotSha256: 'a'.repeat(64),
        backendContractSchema,
    });
}

test('projette OpenAPI vers le contrat canonique sans fuite de format source', () => {
    const contract = compile();
    assert.equal(contract.contract.status, 'planned');
    assert.equal(contract.sources[0].kind, 'openapi');
    assert.equal(
        contract.services[0].base_urls[0].url,
        'https://api.sample-app.example/v1/'
    );
    assert.deepEqual(
        contract.security_schemes.map((scheme) => scheme.id),
        ['bearer-auth']
    );
    assert.deepEqual(
        contract.models.map((model) => model.id),
        ['create-report', 'report']
    );
    assert.deepEqual(contract.operations[0].access, {
        mode: 'authorized',
        security_scheme_ids: ['bearer-auth'],
        permissions: ['report:create'],
    });
    assert.equal(contract.operations[0].request.body.model_id, 'create-report');
    assert.deepEqual(contract.operations[0].request.body.media_types, [
        'multipart/form-data',
    ]);
    assert.equal(contract.operations[0].responses[0].body.model_id, 'report');
});

test('parse JSON et YAML strictement avec clés YAML dupliquées interdites', () => {
    assert.equal(parseStructuredSource('{"openapi":"3.1.1"}').openapi, '3.1.1');
    assert.equal(parseStructuredSource('openapi: 3.1.1\n').openapi, '3.1.1');
    assert.throws(
        () => parseStructuredSource('openapi: 3.1.1\nopenapi: 3.0.0\n'),
        /Map keys must be unique/
    );
});

test('refuse une maturité OpenAPI qui ne correspond pas à son autorité', () => {
    const document = validDocument();
    document[CONTRACT].lifecycle = 'implemented';
    assert.throws(
        () => compile(document),
        /implemented requires authoritative/
    );
});

test('refuse secrets, query et fragment dans une URL serveur', () => {
    for (const [url, message] of [
        ['https://user:secret@api.example/v1', /credentials/],
        ['https://api.example/v1?token=secret', /query or fragment/],
        ['https://api.example/v1#internal', /query or fragment/],
    ]) {
        const document = validDocument();
        document.servers[0].url = url;
        assert.throws(() => compile(document), message);
    }
});

test('refuse un binaire attendu en JSON (lot 2, commit 9)', () => {
    const document = validDocument();
    const body = document.paths['/reports'].post.requestBody.content;
    body['application/json'] = body['multipart/form-data'];
    delete body['multipart/form-data'];
    assert.throws(
        () => compile(document),
        /request\.body: CONTRACT_BINARY_IN_JSON: a JSON body cannot carry a binary value/
    );
});

test('refuse les références externes et les bodies inline', () => {
    const external = validDocument();
    external.paths['/reports'].post.responses[201].content[
        'application/json'
    ].schema.$ref = 'other.yaml#/components/schemas/Report';
    assert.throws(() => compile(external), /only local component references/);

    const inline = validDocument();
    inline.paths['/reports'].post.requestBody.content[
        'multipart/form-data'
    ].schema = { type: 'object' };
    assert.throws(() => compile(inline), /only local component references/);
});

test('refuse les alternatives de sécurité impossibles à exprimer sans perte', () => {
    const document = validDocument();
    document.paths['/reports'].post.security = [{ BearerAuth: [] }, {}];
    assert.throws(() => compile(document), /security alternatives/);
});

test('refuse union, callbacks, headers et codes de réponse génériques', () => {
    const union = validDocument();
    union.components.schemas.Report.properties.status.oneOf = [
        { type: 'string' },
        { type: 'integer' },
    ];
    assert.throws(() => compile(union), /oneOf is not representable/);

    const callback = validDocument();
    callback.paths['/reports'].post.callbacks = { done: {} };
    assert.throws(() => compile(callback), /callbacks are not represented/);

    const header = validDocument();
    header.paths['/reports'].post.responses[201].headers = { Location: {} };
    assert.throws(() => compile(header), /response headers/);

    const generic = validDocument();
    generic.paths['/reports'].post.responses['2XX'] =
        generic.paths['/reports'].post.responses[201];
    delete generic.paths['/reports'].post.responses[201];
    assert.throws(() => compile(generic), /only exact HTTP status codes/);
});

// These cases exercise the new bounded path, leaving the legacy compiler tests above intact.
test('R1 selected requests require explicit security and reject value-bearing schemas', async (t) => {
    const { observationModelFixture } =
        await import('./test-support/observation-evidence-fixture.mjs');
    const { compileRuntimeObservationModels } =
        await import('./adapters/runtime-observation-adapter.mjs');
    const { observationDiagnostic } =
        await import('./core/runtime-observation-evidence.mjs');
    const fixture = await observationModelFixture(t);
    const input = {
        targetRoot: fixture.root,
        mappingPath: fixture.mappingPath,
    };
    const operation = fixture.documents.openapi.paths['/parcels'].post;
    const field =
        fixture.documents.openapi.components.schemas.ParcelInput.properties
            .label;
    async function refused(change, restore) {
        change();
        await fixture.write();
        await assert.rejects(
            compileRuntimeObservationModels(input),
            (error) => observationDiagnostic(error) === 'OBS_OPENAPI'
        );
        restore();
    }
    await t.test('security omitted stays unknown', () =>
        refused(
            () => delete operation.security,
            () => {
                operation.security = [];
            }
        )
    );
    await t.test('undefined scheme is not authenticated proof', () =>
        refused(
            () => {
                operation.security = [{ Unspecified: [] }];
            },
            () => {
                operation.security = [];
            }
        )
    );
    await t.test('enum is not silently dropped', () =>
        refused(
            () => {
                field.enum = ['not-captured'];
            },
            () => delete field.enum
        )
    );
    await t.test('pattern needs a separate output policy', () =>
        refused(
            () => {
                field.pattern = 'PRIVATE_PATTERN';
            },
            () => delete field.pattern
        )
    );
    await t.test(
        'unrepresented email format is refused rather than erased',
        () =>
            refused(
                () => {
                    field.format = 'email';
                },
                () => delete field.format
            )
    );
    await t.test('unknown numeric constraint is refused', () =>
        refused(
            () => {
                field.exclusiveMinimum = 0;
            },
            () => delete field.exclusiveMinimum
        )
    );
    await t.test('contradictory numeric constraints are refused', () =>
        refused(
            () => {
                field.maxLength = 1;
            },
            () => delete field.maxLength
        )
    );
    await t.test('wrong method cannot be rebound', async () => {
        fixture.documents.mapping.bindings[0].request.method = 'PUT';
        await fixture.write();
        await assert.rejects(
            compileRuntimeObservationModels(input),
            (error) => observationDiagnostic(error) === 'OBS_BINDING'
        );
        fixture.documents.mapping.bindings[0].request.method = 'POST';
    });
    await t.test(
        'shared selected component keeps its native constraints',
        async () => {
            await fixture.write();
            const result = await compileRuntimeObservationModels(input);
            assert.equal(
                result.request_models[0].fields[0].constraints.min_length,
                2
            );
            assert.equal(result.requests[0].access.mode, 'public');
            assert.equal(result.network_verified, false);
        }
    );
});

test('le premier tag OpenAPI reste le premier après projection', () => {
    const doc = validDocument();
    const tags = ['Zèbre', 'A'];
    for (const path of Object.values(doc.paths))
        for (const op of Object.values(path))
            if (op.operationId) op.tags = tags;
    const result = compile(doc);
    assert.equal(result.schema_version, '1.2.0');
    assert.deepEqual(result.operations[0].tags, tags);
});

test('multipart : même champ pour une énumération locale ou référencée', () => {
    const doc = validDocument();
    const schemas = doc.components.schemas;
    const choice = {
        description: 'Size',
        type: 'string',
        enum: ['small', 'large'],
    };
    schemas.Size = choice;
    const form = schemas.CreateReport.properties;
    const read = (schema) => {
        form.size = { anyOf: [schema, { type: 'null' }] };
        return compile(doc)
            .models.find((m) => m.id === 'create-report')
            .fields.find((f) => f.name === 'size');
    };
    const inline = read(choice);
    assert.equal(inline.nullable, true);
    assert.deepEqual(
        read({ $ref: '#/components/schemas/Size', description: 'Size' }),
        inline
    );
});
