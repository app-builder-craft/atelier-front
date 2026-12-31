import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { join } from 'node:path';
import { planApplicationUpdate } from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import { hash } from './test-support/external-application-fixture.mjs';
import {
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';
import { refreshOpenApi } from './test-support/session-refresh-fixture.mjs';

const type = ({ kind, items, model_id, name }) => {
    if (kind === 'model') return { $ref: '#/components/schemas/' + model_id };
    if (kind === 'array') return { type: 'array', items: type(items) };
    return { type: name };
};

async function addRefresh(product) {
    const reference = product.input.design.backend_contracts[0];
    const file = join(product.root, reference.snapshot_uri);
    const contract = JSON.parse(await readFile(file, 'utf8'));
    const producer = contract.operations.find(
        ({ id }) => id === product.input.domain + '-enter'
    );
    const modelId = producer.responses.find(({ status }) => status === 200).body
        .model_id;
    const api = refreshOpenApi();
    api.components.schemas = Object.fromEntries(
        contract.models
            .filter(({ kind }) => kind === 'object')
            .map((model) => [
                model.id,
                {
                    type: 'object',
                    required: model.fields
                        .filter(({ required }) => required)
                        .map(({ name }) => name),
                    properties: Object.fromEntries(
                        model.fields.map((field) => [
                            field.name,
                            type(field.type),
                        ])
                    ),
                },
            ])
    );
    const projection = api.components.schemas[modelId];
    const token = Object.keys(projection.properties).find(
        (name) => name === 'credential' || name === 'ticket'
    );
    delete projection.properties[token];
    // La connexion peut demander un défi sans sujet. La relecture d’un
    // jeton déjà établi renvoie toujours le sujet.
    projection.required = Object.keys(projection.properties);
    api.paths['/sessions'].get.responses[200].content[
        'application/json'
    ].schema = { $ref: '#/components/schemas/' + modelId };
    const id = 'refresh-openapi';
    const source = reference.snapshot_uri.replace(
        'backend.json',
        'refresh.openapi.json'
    );
    const bytes = JSON.stringify(api);
    await writeFile(join(product.root, source), bytes);
    contract.sources.push({
        ...contract.sources[0],
        id,
        kind: 'openapi',
        snapshot_uri: source,
        sha256: hash(bytes),
    });
    producer.evidence.push({
        source_id: id,
        locator: '#/paths//sessions/post',
    });
    await writeFile(file, JSON.stringify(contract));
    return source;
}

for (const [profile, domain] of [
    ['angular-pwa', 'observatory'],
    ['react-spa', 'equipment-hire'],
]) {
    test('update-app livre la relecture en ' + profile, async (t) => {
        const product = await sessionApp(t, domain, undefined, profile);
        const before = await readManifest(product);
        const path =
            'libs/' +
            product.shell.appName +
            '-socle/src/session/session.refresh.ts';
        assert.ok(!before.generated_files.some((file) => file.path === path));
        const source = await addRefresh(product);
        const plan = await planApplicationUpdate(product.base);
        await publishApplicationUpdate(
            { ...product.base, expectedPlanId: plan.plan_id },
            { run: () => undefined }
        );
        const after = await readManifest(product);
        assert.ok(after.sources.some((file) => file.path === source));
        assert.ok(after.generated_files.some((file) => file.path === path));
        const runtime = await readFile(join(product.root, path), 'utf8');
        assert.ok(/^\s*signalPath: '\/sessions\/signal',$/m.test(runtime));
    });
}
