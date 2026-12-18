// Lot 2, commit 8 : `generate:list-query --target-root` publie, sous plan, les
// lectures étendues de l'entité (fiche, liste par chemin et requête, page
// désignée) dans le socle d'une appli à session d'un produit extérieur (deux
// produits fictifs). Le contrat du produit porte les lectures (crochet
// `edit` de la fixture, avant son empreinte) ; les définitions vivent dans le
// produit. Le runner injecté ne compile rien : le typage et le lint natifs
// sont prouvés par `list-query-entity-native.test.mjs`.
import { declareEntityGroup } from './test-support/session-client-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { compileListQueryV2ExecutionModel } from './core/list-query-v2-compiler.mjs';
import {
    LIST_QUERY_TOOL,
    planExternalListQuery,
    publishExternalListQuery,
    queryOutputRoot,
} from './core/external-list-query.mjs';
import { verifyGeneratedTree } from './core/external-application-paths.mjs';
import { hash } from './test-support/external-application-fixture.mjs';
import {
    assertProductOnlyImports,
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import {
    addEntityReads,
    entityReadDefinitions,
    READ_ROLES,
} from './test-support/session-entity-read-fixture.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

test('lectures étendues publiées sous plan dans le socle, avec leur spec de contrat, deux produits', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const product = await sessionApp(t, domain, (context) => {
            addEntityReads(context.contract, domain);
            declareEntityGroup(context, domain, READ_ROLES);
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
        const definitions = entityReadDefinitions(backend, domain);
        for (const role of READ_ROLES) {
            const definitionPath = `${base}/queries/${domain}-${role}.json`;
            await mkdir(dirname(join(product.root, definitionPath)), {
                recursive: true,
            });
            await writeFile(
                join(product.root, definitionPath),
                json(definitions[role])
            );
            const options = { ...product.base, definitionPath };
            const plan = await planExternalListQuery(options);
            const queryId = `${domain}-${role}`;
            assert.equal(plan.query_id, queryId);
            assert.deepEqual(plan.dependent_pages, []);
            const output = queryOutputRoot(product.shell.appName, queryId);
            assert.ok(
                plan.changes.length > 0 &&
                    plan.changes.every(
                        ({ path, change }) =>
                            path.startsWith(`${output}/`) && change === 'added'
                    )
            );
            // Spec de conformité de contrat, publiée avec la lecture.
            const spec =
                plan.files[`${output}/src/${queryId}.contract.spec.ts`];
            assert.ok(spec?.includes(`conformité du contrat : ${queryId}`));
            const model = JSON.parse(
                plan.files[`${output}/execution-model.json`]
            );
            assert.deepEqual(
                model,
                compileListQueryV2ExecutionModel({
                    definition: definitions[role],
                    backendContractDocument: document,
                    backendContractUri: uri,
                    profile: 'external',
                })
            );
            const result = await publishExternalListQuery(
                { ...options, expectedPlanId: plan.plan_id },
                { run: () => undefined }
            );
            assert.equal(result.replayed, false);
            for (const { root, files } of plan.roots)
                await verifyGeneratedTree(join(plan.root, root), files);
            const manifest = await readManifest(product);
            const record = manifest.ownership.publications.at(-1);
            assert.equal(record.tool, LIST_QUERY_TOOL);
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

test('refus nommé de la publication : paramètre de chemin à motif', async (t) => {
    const domain = 'observatory';
    const product = await sessionApp(t, domain, ({ contract, design }) => {
        addEntityReads(contract, domain);
        declareEntityGroup({ contract, design }, domain, READ_ROLES);
        const [parameter] = contract.operations.find(
            (entry) => entry.id === `${domain}-browse`
        ).request.parameters;
        parameter.constraints = { pattern: '^[a-z]+$' };
    });
    const base = `descriptions/session-${domain}`;
    const uri = `${base}/backend.json`;
    const document = await readFile(join(product.root, uri));
    const definitions = entityReadDefinitions(
        {
            contract: JSON.parse(document.toString('utf8')),
            document,
            uri,
            sha256: hash(document),
        },
        domain
    );
    const definitionPath = `${base}/queries/${domain}-browse.json`;
    await mkdir(dirname(join(product.root, definitionPath)), {
        recursive: true,
    });
    await writeFile(
        join(product.root, definitionPath),
        json(definitions.browse)
    );
    await assert.rejects(
        planExternalListQuery({ ...product.base, definitionPath }),
        /^Error: external application: LIST_QUERY_EXTERNAL_PATH_PARAMETER: site_code declares a pattern; no contract expression runs in a path segment$/
    );
});
