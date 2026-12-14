// CI #389, X5 : toute lecture de contrat backend du fil X5 passe par la lecture
// bornée (CONTRACT_GRAPH_LIMITS) : cible et compilateur list-query v2,
// validation de conception. Un contrat au-delà du budget est refusé ; les
// contrats légitimes passent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { validateApplicationDesignWithDependencies } from './core/application-design.mjs';
import {
    withInputBudget,
    resolveInputBudget,
} from './core/input-budget-options.mjs';
import { compileListQueryV2ExecutionModel } from './core/list-query-v2-compiler.mjs';
import { computeExternalAngularListQueryTarget } from './list-query-v2-targets.mjs';
import { repositoryRoot } from './validate-ir.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';

const fixture = (name) =>
    readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8').then(
        JSON.parse
    );
const sha = (text) => createHash('sha256').update(text).digest('hex');

const oversized = (contract) => JSON.stringify(contract) + ' '.repeat(65536);
const underBudget = (work) =>
    withInputBudget(resolveInputBudget({ bytes: 65536 }), work);

test('compilateur list-query v2 : contrat au-delà du budget refusé', async () => {
    const definition = await fixture('users-list.v2.definition.json');
    const text = oversized(await fixture('users-list.backend-contract.json'));
    definition.backend_contract.sha256 = sha(text);
    assert.throws(
        () =>
            underBudget(() =>
                compileListQueryV2ExecutionModel({
                    definition,
                    backendContractDocument: Buffer.from(text),
                    backendContractUri: definition.backend_contract.uri,
                })
            ),
        /INPUT_TOO_LARGE/
    );
});

test('cible list-query v2 : contrat au-delà du budget refusé', async (t) => {
    const directory = new URL(
        `./.stack-test-runtime/contract-reader-${process.pid}/`,
        import.meta.url
    );
    await mkdir(directory, { recursive: true });
    t.after(() => rm(directory, { recursive: true, force: true }));
    const definition = await fixture('users-list.v2.definition.json');
    const text = oversized(await fixture('users-list.backend-contract.json'));
    await writeFile(new URL('contract.json', directory), text);
    definition.backend_contract.uri = `tools/generator-platform/.stack-test-runtime/contract-reader-${process.pid}/contract.json`;
    definition.backend_contract.sha256 = sha(text);
    const definitionPath = new URL('definition.json', directory);
    await writeFile(definitionPath, JSON.stringify(definition));
    // Le refus vient de la lecture de la CIBLE, avant le compilateur.
    await assert.rejects(
        underBudget(() =>
            computeExternalAngularListQueryTarget({
                definitionPath: definitionPath.pathname,
                artifactRoot: repositoryRoot,
                hostBindings: () => assert.fail('aucun rendu avant la lecture'),
            })
        ),
        /INPUT_TOO_LARGE/
    );
});

test('validation de conception : contrat cible au-delà du budget refusé', async (t) => {
    const data = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const design = structuredClone(data.design);
    const reference = design.backend_contracts[0];
    const path = join(data.root, reference.snapshot_uri);
    const text = oversized(JSON.parse(await readFile(path, 'utf8')));
    await writeFile(path, text);
    reference.sha256 = sha(text);
    const errors = await underBudget(() =>
        validateApplicationDesignWithDependencies({
            design,
            workspaceRoot: data.root,
            applicationDesignSchema: data.schemas['application-design'],
            backendContractSchema: data.schemas['backend-contract'],
        })
    );
    assert.ok(
        errors.some((error) => /INPUT_TOO_LARGE/.test(error)),
        errors.join('\n')
    );
});
