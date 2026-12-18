// Lot 2, commit 7 : `generate:action-request --target-root` publie, sous plan,
// les commandes sur une entité existante dans le socle d'une appli à session
// d'un produit extérieur (deux produits fictifs). Le contrat du produit porte
// les trois opérations (crochet `edit` de la fixture, avant son empreinte) ;
// les définitions vivent dans le produit. Le runner injecté ne compile rien :
// le typage et le lint natifs sont prouvés par
// `action-request-command-native.test.mjs`.
import { declareEntityGroup } from './test-support/session-client-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import {
    actionOutputRoot,
    planExternalActionRequest,
    publicExternalActionRequestPlan,
    publishExternalActionRequest,
} from './core/external-action-request.mjs';
import { verifyGeneratedTree } from './core/external-application-paths.mjs';
import { hash } from './test-support/external-application-fixture.mjs';
import {
    assertProductOnlyImports,
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import {
    addEntityCommands,
    COMMAND_ROLES,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

test('commandes sur une entité existante publiées sous plan dans le socle, deux produits', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const product = await sessionApp(t, domain, (context) => {
            addEntityCommands(context.contract, domain);
            declareEntityGroup(context, domain, COMMAND_ROLES);
        });
        const base = `descriptions/session-${domain}`;
        const uri = `${base}/backend.json`;
        const document = await readFile(join(product.root, uri));
        const backend = {
            contract: JSON.parse(document.toString('utf8')),
            document,
            uri,
            sha256: hash(document),
        };
        const definitions = entityCommandDefinitions(backend, domain);
        for (const role of COMMAND_ROLES) {
            const definitionPath = `${base}/actions/${domain}-${role}.json`;
            await mkdir(dirname(join(product.root, definitionPath)), {
                recursive: true,
            });
            await writeFile(
                join(product.root, definitionPath),
                json(definitions[role])
            );
            const options = { ...product.base, definitionPath };
            const plan = await planExternalActionRequest(options);
            const visible = publicExternalActionRequestPlan(plan);
            const actionId = `${domain}-${role}`;
            assert.equal(visible.action_id, actionId);
            assert.deepEqual(visible.dependent_pages, []);
            const output = actionOutputRoot(product.shell.appName, actionId);
            assert.ok(
                plan.changes.every(
                    ({ path, change }) =>
                        path.startsWith(`${output}/`) && change === 'added'
                )
            );
            // Fonctions pures de la requête, publiées avec la commande.
            assert.ok(
                plan.changes.some(
                    ({ path }) =>
                        path === `${output}/src/${actionId}.request.ts`
                )
            );
            // Le modèle publié est celui de la définition, compilée seule.
            const model = JSON.parse(
                plan.files[`${output}/execution-model.json`]
            );
            assert.deepEqual(
                model,
                compileActionRequestV2ExecutionModel({
                    definition: definitions[role],
                    backendContractDocument: document,
                    backendContractUri: uri,
                })
            );
            const result = await publishExternalActionRequest(
                { ...options, expectedPlanId: plan.plan_id },
                { run: () => undefined }
            );
            assert.equal(result.replayed, false);
            for (const { root, files } of plan.roots)
                await verifyGeneratedTree(join(plan.root, root), files);
            const manifest = await readManifest(product);
            const record = manifest.ownership.publications.at(-1);
            assert.equal(record.tool, 'generate:action-request');
            assert.equal(record.plan_id, plan.plan_id);
            assertProductOnlyImports(
                Object.fromEntries(
                    plan.changes.map(({ path }) => [path, plan.files[path]])
                ),
                new Set(manifest.generated_files.map((entry) => entry.path))
            );
        }
    }
});
