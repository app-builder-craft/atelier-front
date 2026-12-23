import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expectedSocleSources } from './core/generated-source-ownership.mjs';
import {
    sealShellManifest,
    inventoryTreeSha,
} from './core/application-ownership.mjs';
import {
    fileArtifacts,
    assertSourceWeight,
} from './core/external-application-paths.mjs';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { inspectSchemaKeywords } from './core/schema-keywords.mjs';
import { validateJsonSchema } from './validate-ir.mjs';
import {
    projectActionResultGraph,
    projectActionGraphField,
} from './core/action-request-result-graph.mjs';
import { observationInputPrimitives as io } from './core/runtime-observation-evidence.mjs';

test('4481 modèles, 211 atteints, 105 champs et 599 valeurs traversent le graphe', () => {
    const values = Array.from({ length: 599 }, (_, i) => 'valeur-' + i);
    const field = {
        name: 'a'.repeat(257),
        type: { kind: 'primitive', name: 'string' },
        required: true,
        nullable: false,
        allowed_values: values,
    };
    const models = Array.from({ length: 4481 }, (_, i) => ({
        id: 'model-' + i,
        kind: 'object',
        fields: [],
    }));
    models[0].fields = Array.from({ length: 105 }, (_, i) => ({
        ...field,
        name: field.name + i,
    }));
    for (let i = 1; i < 211; i++)
        models[i].fields.push({
            name: 'lien',
            required: true,
            nullable: false,
            type: { kind: 'model', model_id: models[0].id },
        });
    const projected = projectActionResultGraph(
        models,
        models.slice(0, 211).map((m) => m.id)
    );
    assert.equal(projected.length, 211);
    assert.equal(
        projected
            .find((m) => m.id === 'model-0')
            .fields[104].allowed_values.at(-1),
        'valeur-598'
    );
    assert.throws(
        () => projectActionResultGraph([...models, models[0]], []),
        /AR_GRAPH_DUPLICATEMODEL/
    );
    assert.throws(
        () =>
            projectActionResultGraph(
                [{ id: '!', kind: 'object', fields: [] }],
                []
            ),
        /AR_GRAPH_INVALIDMODELID/
    );
    assert.throws(
        () => projectActionGraphField({ ...field, allowed_values: [{}] }),
        /AR_GRAPH_ENUMSCALAR/
    );
});
test('lecture des observations à 257 clés longues et 32769 nœuds', () => {
    const input = Object.fromEntries(
        Array.from({ length: 257 }, (_, i) => ['key' + i, Array(128).fill(i)])
    );
    input.final = 'x'.repeat(8193);
    const output = io.parse(Buffer.from(JSON.stringify(input)));
    assert.equal(output.key256[127], 256);
    assert.equal(output.final.length, 8193);
});
test('mots-clés contrôlés dans les positions de schéma même sans instance', async () => {
    const dir = new URL('./schemas/', import.meta.url);
    for (const path of await readdir(dir))
        if (path.endsWith('.schema.json')) {
            const schema = JSON.parse(await readFile(new URL(path, dir)));
            assert.deepEqual(inspectSchemaKeywords(schema), [], path);
        }
    const invalid = {
        type: 'array',
        items: { properties: { format: { unrecognizedAssertion: 1 } } },
    };
    assert.match(
        validateJsonSchema([], invalid).join(' '),
        /unrecognizedAssertion/
    );
    const schema = {
        type: 'object',
        minProperties: 1,
        propertyNames: { pattern: '^x' },
        additionalProperties: {
            type: 'array',
            maxItems: 2,
            items: { type: 'integer' },
        },
    };
    assert.deepEqual(validateJsonSchema({ x: [1, 2] }, schema), []);
    for (const bad of [{}, { z: [] }, { x: [1, 2, 3] }, { x: ['x'] }])
        assert.ok(validateJsonSchema(bad, schema).length);
});

test('800 lignes libres admises, 801 réservées au socle vérifié', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'ownership-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const large = 'export {};\n'.repeat(801);
    const owned = 'libs/demo-socle/src/model.ts',
        free = 'libs/demo-interface/src/custom.ts';
    const files = { [owned]: large, [free]: large };
    for (const dir of ['libs/demo-socle/src', 'libs/demo-interface/src'])
        await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, owned), large);
    await writeFile(join(root, free), large.slice(0, -11));
    const inventory = fileArtifacts(files),
        workspace = 'a'.repeat(64);
    const manifest = sealShellManifest(
        {
            app_name: 'demo',
            generated_files: inventory,
            tree_sha256: inventoryTreeSha(inventory),
        },
        workspace
    );
    const expected = expectedSocleSources(manifest, workspace, files);
    await assertSourceWeight(root, expected);
    await writeFile(join(root, free), large);
    await assert.rejects(assertSourceWeight(root, expected), /source weight/);
    await writeFile(join(root, free), 'export {};');
    await writeFile(join(root, owned), large + ' ');
    await assert.rejects(assertSourceWeight(root, expected), /drift/);
    assert.throws(
        () =>
            expectedSocleSources(manifest, workspace, {
                ...files,
                [owned]: large + ' ',
            }),
        /differs/
    );
});

test('un motif long valide demeure une contrainte, les bornes de domaine restent actives', async () => {
    const schema = JSON.parse(
        await readFile(
            new URL('./schemas/backend-contract.schema.json', import.meta.url)
        )
    );
    assert.deepEqual(
        validateJsonSchema(
            { pattern: 'a'.repeat(513) },
            schema.$defs.constraints,
            schema
        ),
        []
    );
    const theme = JSON.parse(
        await readFile(
            new URL('./schemas/theme-tokens.schema.json', import.meta.url)
        )
    );
    assert.deepEqual(
        validateJsonSchema(
            { colorSpace: 'srgb', components: [0, 0, 0], hex: '#000000' },
            theme.$defs.color,
            theme
        ),
        []
    );
    assert.ok(
        validateJsonSchema(
            { colorSpace: 'srgb', components: [0, 0, 0, 0], hex: '#000000' },
            theme.$defs.color,
            theme
        ).length
    );
    assert.ok(
        validateJsonSchema(4, {
            $ref: '#/$defs/count',
            maximum: 3,
            $defs: { count: { type: 'integer' } },
        }).length
    );
});

import { productSourceWeight } from './renderers/product-source-weight.mjs';
import { resolve } from 'node:path';
test('T16 : la zone libre est bornée en lignes dans les deux contrôles', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'source-lines-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { sources } = await import(
        'data:text/javascript;base64,' +
            Buffer.from(
                `
 import {readFile,readdir} from 'node:fs/promises';
 import {resolve} from 'node:path';
 import assert from 'node:assert/strict';
 const root=${JSON.stringify(root)}, ignored=new Set(), workingTree=()=>false;
 const drift=(message)=>{throw new Error(message);};
 export ${productSourceWeight()}
 `
            ).toString('base64')
    );
    const path = resolve(root, 'free.ts');
    for (const check of [
        () => assertSourceWeight(root, new Map()),
        () => sources(root, [], new Map()),
    ]) {
        for (const lines of [1, 800, 801]) {
            const content =
                '//' + 'é'.repeat(524288) + '\n' + '//\n'.repeat(lines - 1);
            await writeFile(path, content);
            if (lines === 801)
                await assert.rejects(
                    check,
                    /source weight|^Error: Poids source : free\.ts, 801 lignes pour 800 au plus$/
                );
            else await check();
        }
    }
});
