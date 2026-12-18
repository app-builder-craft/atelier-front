// Lot 2, commit 9 : `generate:action-request` et `generate:list-query
// --target-root` publient, sous plan, l'ENVOI `multipart` et le
// TÉLÉCHARGEMENT d'un fichier dans le socle d'une appli à session d'un
// produit extérieur (deux produits fictifs). Le contrat du produit porte les
// deux opérations (crochet `edit` de la fixture, avant son empreinte) et il
// est validé par la publication (formes de fichiers du contrat). Le runner
// injecté ne compile rien : le typage et le lint natifs sont prouvés par
// `action-request-command-native.test.mjs` et
// `list-query-entity-native.test.mjs`.
import { declareEntityGroup } from './test-support/session-client-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
    actionOutputRoot,
    planExternalActionRequest,
    publishExternalActionRequest,
} from './core/external-action-request.mjs';
import { verifyGeneratedTree } from './core/external-application-paths.mjs';
import {
    LIST_QUERY_TOOL,
    planExternalListQuery,
    publishExternalListQuery,
    queryOutputRoot,
} from './core/external-list-query.mjs';
import { hash } from './test-support/external-application-fixture.mjs';
import {
    assertProductOnlyImports,
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import {
    addEntityFiles,
    FILE_ROLES,
    entityFileDefinitions,
} from './test-support/session-file-fixture.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function productWithFiles(t, domain, edit = undefined) {
    const product = await sessionApp(t, domain, ({ contract, design }) => {
        addEntityFiles(contract, domain);
        edit?.(contract);
        declareEntityGroup({ contract, design }, domain, FILE_ROLES);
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
    return {
        product,
        base,
        definitions: entityFileDefinitions(backend, domain),
    };
}

async function placed(product, path, value) {
    await mkdir(dirname(join(product.root, path)), { recursive: true });
    await writeFile(join(product.root, path), json(value));
    return { ...product.base, definitionPath: path };
}

test('envoi et téléchargement publiés sous plan dans le socle, deux produits', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { product, base, definitions } = await productWithFiles(
            t,
            domain
        );
        const appName = product.shell.appName;
        const upload = await placed(
            product,
            `${base}/actions/${domain}-attach.json`,
            definitions.attach
        );
        const uploadPlan = await planExternalActionRequest(upload);
        const actionId = `${domain}-attach`;
        const actionRoot = actionOutputRoot(appName, actionId);
        const request =
            uploadPlan.files[`${actionRoot}/src/${actionId}.request.ts`];
        assert.match(request, /new FormData\(\)/);
        assert.doesNotMatch(
            uploadPlan.files[`${actionRoot}/src/${actionId}.source.ts`],
            /'Content-Type'/
        );
        assert.equal(
            JSON.parse(uploadPlan.files[`${actionRoot}/execution-model.json`])
                .actions[0].transport.request_media_type,
            'multipart/form-data'
        );
        await publishExternalActionRequest(
            { ...upload, expectedPlanId: uploadPlan.plan_id },
            { run: () => undefined }
        );
        for (const { root, files } of uploadPlan.roots)
            await verifyGeneratedTree(join(uploadPlan.root, root), files);
        const download = await placed(
            product,
            `${base}/queries/${domain}-retrieve.json`,
            definitions.retrieve
        );
        const readPlan = await planExternalListQuery(download);
        const queryId = `${domain}-retrieve`;
        const queryRoot = queryOutputRoot(appName, queryId);
        assert.ok(
            readPlan.changes.every(
                ({ path, change }) =>
                    path.startsWith(`${queryRoot}/`) && change === 'added'
            )
        );
        assert.match(
            readPlan.files[`${queryRoot}/src/${queryId}.facade.ts`],
            /export function saveDownloadedFile\(/
        );
        assert.match(
            readPlan.files[`${queryRoot}/src/${queryId}.contract.spec.ts`],
            new RegExp(`conformité du contrat : ${queryId}`)
        );
        await publishExternalListQuery(
            { ...download, expectedPlanId: readPlan.plan_id },
            { run: () => undefined }
        );
        for (const { root, files } of readPlan.roots)
            await verifyGeneratedTree(join(readPlan.root, root), files);
        const manifest = await readManifest(product);
        assert.equal(
            manifest.ownership.publications.at(-1).tool,
            LIST_QUERY_TOOL
        );
        assertProductOnlyImports(
            Object.fromEntries(
                [...uploadPlan.changes, ...readPlan.changes].map(({ path }) => [
                    path,
                    uploadPlan.files[path] ?? readPlan.files[path],
                ])
            ),
            new Set(manifest.generated_files.map((entry) => entry.path))
        );
    }
});

test('refus nommé : un produit dont le contrat porte un multipart sans fichier est refusé', async (t) => {
    const domain = 'observatory';
    await assert.rejects(
        productWithFiles(t, domain, (contract) => {
            const body = contract.operations.find(
                (entry) => entry.id === `${domain}-attach`
            ).request.body;
            const model = contract.models.find(
                (entry) => entry.id === body.model_id
            );
            model.fields = model.fields.filter(
                (field) => field.type.name !== 'binary'
            );
        }),
        (error) =>
            /product application-design rejected/.test(error?.message) &&
            JSON.stringify(error.validation ?? []).includes(
                'CONTRACT_MULTIPART: a multipart body carries at least one binary field'
            )
    );
});
