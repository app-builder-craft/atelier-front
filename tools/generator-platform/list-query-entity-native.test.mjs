// Lot 2, commit 8 : preuve native LÉGÈRE des lectures étendues. Les trois
// lectures de l'entité de chaque domaine (fiche, liste par chemin et requête,
// page désignée), rendues comme le fait la publication extérieure, avec leur
// spec de conformité de contrat, sont posées dans le socle d'un produit
// fictif Angular à session (outils installés de l'atelier, dépendances
// liées) ; ses cibles natives scellées `typecheck` (ngc, `strictTemplates`)
// et `lint` doivent passer.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { canonicalizeGeneratedFiles } from './core/canonicalize-generated.mjs';
import {
    queryOutputRoot,
    SESSION_MODULE,
} from './core/external-publication-paths.mjs';
import { compileListQueryV2ExecutionModel } from './core/list-query-v2-compiler.mjs';
import { externalConformanceFixture } from './list-query-v2-targets.mjs';
import { renderListQueryConformanceSpec } from './renderers/angular-list-query-conformance-spec.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { sessionEndpointToken } from './renderers/angular-application-session-renderer.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { nativeProduct, nxTarget } from './test-support/native-product.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import {
    entityReadDefinitions,
    READ_ROLES,
} from './test-support/session-entity-read-fixture.mjs';
import { entityFileDefinitions } from './test-support/session-file-fixture.mjs';

test(
    'lectures étendues : typecheck et lint natifs du socle, deux domaines',
    { timeout: 900_000 },
    async (t) => {
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const { root } = await nativeProduct(t, 'angular-pwa', { domain });
            const backend = entityCommandContract(domain);
            const definitions = entityReadDefinitions(backend, domain);
            // Commit 9 : la lecture de fichier de chaque domaine aussi.
            for (const definition of [
                ...READ_ROLES.map((role) => definitions[role]),
                entityFileDefinitions(backend, domain).retrieve,
            ]) {
                const model = compileListQueryV2ExecutionModel({
                    definition,
                    backendContractDocument: backend.document,
                    backendContractUri: backend.uri,
                    profile: 'external',
                });
                const [query] = model.queries;
                const rendered = renderAngularExternalListQuery(model, {
                    module: SESSION_MODULE,
                    token: sessionEndpointToken(query.transport.service_id),
                });
                const files = await canonicalizeGeneratedFiles({
                    ...rendered.files,
                    [`src/${rendered.queryId}.contract.spec.ts`]:
                        renderListQueryConformanceSpec(
                            query,
                            externalConformanceFixture(query, backend.contract)
                        ),
                });
                for (const [path, content] of Object.entries(files)) {
                    const target = join(
                        root,
                        queryOutputRoot('app', rendered.queryId),
                        path
                    );
                    await mkdir(dirname(target), { recursive: true });
                    await writeFile(target, content);
                }
            }
            for (const target of ['typecheck', 'lint']) {
                const run = await nxTarget(root, 'app-socle', target);
                assert.equal(
                    run.code,
                    0,
                    `${domain} app-socle:${target}\n${run.output.slice(-4000)}`
                );
            }
        }
    }
);
