import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
    addEntityCommands,
    entityCommandDefinitions,
    COMMAND_ROLES,
} from './test-support/session-command-fixture.mjs';
import {
    editSessionClientInputs,
    sessionCoverage,
} from './test-support/session-client-fixture.mjs';
import {
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';
import {
    hash,
    snapshotTree,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import {
    planExternalActionRequest,
    publishExternalActionRequest,
} from './core/external-action-request.mjs';
import { writeExternalQueryDefinition } from './test-support/external-session-fixture.mjs';
import {
    planExternalListQuery,
    queryExecutionModelPath,
    LIST_QUERY_TOOL,
} from './core/external-list-query.mjs';
import { assertRetainedOperations } from './core/published-session.mjs';
import { computeOwnershipSeal } from './core/application-ownership.mjs';
import { planApplicationUpdate } from './core/application-update.mjs';

test('update-app refuse le retrait après publication autonome avant toute mutation', async (t) => {
    const domain = 'observatory',
        role = 'relocate',
        id = domain + '-' + role;
    const product = await sessionApp(t, domain, ({ contract, design }) => {
        addEntityCommands(contract, domain);
        design.experiences[0].session.protected_operations.push(
            ...sessionCoverage(
                contract,
                COMMAND_ROLES.map((r) => domain + '-' + r)
            )
        );
    });
    const base = 'descriptions/session-' + domain,
        uri = base + '/backend.json',
        document = await readFile(join(product.root, uri));
    const definition = entityCommandDefinitions(
        {
            contract: JSON.parse(document),
            document,
            uri,
            sha256: hash(document),
        },
        domain
    )[role];
    const definitionPath = base + '/actions/' + id + '.json';
    await mkdir(dirname(join(product.root, definitionPath)), {
        recursive: true,
    });
    await writeFile(
        join(product.root, definitionPath),
        JSON.stringify(definition, null, 2) + '\n'
    );
    const options = { ...product.base, definitionPath };
    const queryOptions = {
        ...product.base,
        definitionPath: await writeExternalQueryDefinition(
            product.root,
            domain
        ),
    };
    // Simuler un produit ancien dont le protocole scellé n'accorde aucune
    // des deux opérations. Conserver inchangés le contrat et ses empreintes.
    const manifest = await readManifest(product);
    const protocol = manifest.sources.find(
        (source) => source.genre === 'protocol'
    );
    const manifestPath = join(product.root, product.manifestPath);
    const protocolPath = join(product.root, protocol.path);
    const prior = await readFile(manifestPath);
    const bytes = await readFile(protocolPath);
    const value = JSON.parse(bytes);
    value.protected_operations = value.protected_operations.filter(
        (op) => ![id, domain + '-catalogue'].includes(op.operation_id)
    );
    const next = Buffer.from(JSON.stringify(value));
    protocol.bytes = next.length;
    protocol.sha256 = hash(next);
    manifest.ownership.seal_sha256 = computeOwnershipSeal(manifest);
    await writeFile(protocolPath, next);
    await writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(
        planExternalActionRequest(options),
        /SESSION_OPERATION_UNDECLARED/
    );
    await assert.rejects(
        planExternalListQuery(queryOptions),
        /SESSION_OPERATION_UNDECLARED/
    );
    await writeFile(protocolPath, bytes);
    await writeFile(manifestPath, prior);
    const plan = await planExternalActionRequest(options);
    const source = Object.keys(plan.files).find(
        (k) => k.endsWith('.ts') && plan.files[k].includes('declareOperation(')
    );
    assert.ok(source);
    const quiet = { run: () => undefined };
    await publishExternalActionRequest(
        { ...options, expectedPlanId: plan.plan_id },
        quiet
    );
    const app = {
        manifest: await readManifest(product),
        productRoot: product.root,
    };
    const query = await planExternalListQuery(queryOptions);
    const path = queryExecutionModelPath(
        product.shell.appName,
        domain + '-catalogue'
    );
    const writers = new Map([[path, LIST_QUERY_TOOL]]);
    await assertRetainedOperations(app, query.files, writers);
    const model = JSON.parse(query.files[path]);
    model.queries[0].transport.path += '/other';
    await assert.rejects(
        assertRetainedOperations(
            app,
            { [path]: JSON.stringify(model) },
            writers
        ),
        /UPDATE_SESSION_OPERATION_UNDECLARED .*catalogue/
    );

    await editSessionClientInputs(product, domain, ({ contract, protocol }) => {
        assert.ok(
            protocol.protected_operations.some((x) => x.operation_id === id)
        );
        contract.operations = contract.operations.filter((x) => x.id !== id);
        protocol.protected_operations = protocol.protected_operations.filter(
            (x) => x.operation_id !== id
        );
    });
    const before = await snapshotTree(product.root);
    const opts = { workspaceRoot: TOOLS_ROOT, targetRoot: product.root };
    await assert.rejects(
        planApplicationUpdate(opts),
        /UPDATE_SESSION_OPERATION_UNDECLARED .*observatory-relocate/
    );
    assert.deepEqual(await snapshotTree(product.root), before);
});
