import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { validateBackendContract } from './core/backend-contract.mjs';
import {
    planStructuredBackendPublication,
    publicBackendPublicationPlan,
} from './core/structured-backend-publication.mjs';
import { validDocument } from './fixtures/openapi-test-document.mjs';

const backendContractSchema = JSON.parse(
    await readFile(
        new URL('./schemas/backend-contract.schema.json', import.meta.url)
    )
);
const useful = { type: 'string', minLength: 2, enum: ['ok', 'ko'] };
function source(schema, dialect = '3.1.1') {
    const document = validDocument();
    document.openapi = dialect;
    document.components.schemas.Note = {
        type: 'string',
        description: 'Note publique.',
    };
    document.components.schemas.Report.properties.status = {
        description: 'État.',
        ...schema,
    };
    return document;
}
function compile(schema, dialect, diagnostics = []) {
    return compileOpenApiBackendContract({
        document: source(schema, dialect),
        backendContractSchema,
        snapshotUri: 'api.json',
        snapshotSha256: 'a'.repeat(64),
        diagnostics,
    });
}
function field(contract) {
    return contract.models
        .find((m) => m.id === 'report')
        .fields.find((f) => f.name === 'status');
}

test('les écritures équivalentes produisent les mêmes octets à provenance égale', () => {
    const base = compile({ ...useful, nullable: true });
    assert.equal(base.schema_version, '1.0.0');
    assert.equal(field(base).nullable, true);
    assert.deepEqual(field(base).allowed_values, ['ok', 'ko']);
    assert.deepEqual(field(base).constraints, { min_length: 2 });
    for (const variant of [
        { ...useful, type: ['null', 'string'], enum: ['ok', 'ko', null] },
        { ...useful, type: ['string', 'null'], enum: ['ok', 'ko', null] },
        { oneOf: [useful, { enum: [null] }] },
        { anyOf: [{ type: 'null' }, useful], default: null },
    ])
        assert.equal(JSON.stringify(compile(variant)), JSON.stringify(base));
});
test('format et référence de la branche utile sont conservés', () => {
    assert.equal(
        field(
            compile({
                oneOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
            })
        ).type.name,
        'uuid'
    );
    assert.deepEqual(
        field(
            compile({
                oneOf: [
                    { enum: [null] },
                    { $ref: '#/components/schemas/Note' },
                ],
            })
        ).type,
        { kind: 'model', model_id: 'note' }
    );
});
test('null pur impose 1.1 et un diagnostic de tolérance en 3.0', () => {
    const diagnostics = [];
    const contract = compile({ type: 'null' }, '3.0.3', diagnostics);
    assert.equal(contract.schema_version, '1.1.0');
    assert.equal(field(contract).type.name, 'null');
    assert.equal(field(contract).nullable, true);
    assert.deepEqual(diagnostics, [
        {
            code: 'OPENAPI_30_NULL_TYPE',
            path: '#/components/schemas/Report/properties/status',
        },
    ]);
    assert.deepEqual(contract, compile({ type: 'null' }));
    assert.match(
        validateBackendContract(
            { ...contract, schema_version: '1.0.0' },
            backendContractSchema
        ).join(' '),
        /require backend-contract 1.1.0/
    );
});
test('refuse les unions et contraintes non représentables', () => {
    for (const invalid of [
        { oneOf: [useful, { type: 'integer' }] },
        { anyOf: [useful, { type: 'null' }], type: 'integer' },
        { oneOf: [useful, { type: 'string', enum: [null] }] },
        { type: 'null', enum: ['ok'] },
    ])
        assert.throws(() => compile(invalid), /not representable|incompatible/);
});
test('le rapport public porte le diagnostic et conserve les empreintes propres aux sources', async () => {
    const root = await mkdtemp(join(tmpdir(), 'openapi-null-'));
    try {
        async function plan(version) {
            await writeFile(
                join(root, 'api.json'),
                JSON.stringify(source({ type: 'null' }, version))
            );
            return planStructuredBackendPublication({
                workspaceRoot: root,
                definitionPath: 'api.json',
                outputPath: 'contract.json',
                adapter: 'openapi',
                backendContractSchema,
            });
        }
        const first = await plan('3.0.3');
        const second = await plan('3.1.1');
        assert.notEqual(first.source_sha256, second.source_sha256);
        assert.equal(
            publicBackendPublicationPlan(first).diagnostics[0].code,
            'OPENAPI_30_NULL_TYPE'
        );
        assert.equal(
            publicBackendPublicationPlan(second).diagnostics,
            undefined
        );
        assert.equal(first.content.includes('OPENAPI_30_NULL_TYPE'), false);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('oneOf refuse précisément deux branches utiles avec leur description', () => {
    const branch = { type: 'string', description: 'État.' };
    assert.throws(
        () =>
            compile({
                oneOf: [branch, { type: 'integer', description: 'Compteur.' }],
            }),
        {
            message:
                'OpenAPI #/components/schemas/Report/properties/status: oneOf is not representable without loss',
        }
    );
});
