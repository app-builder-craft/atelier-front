// Lot 2, commit 7 : preuve native LÉGÈRE des commandes sur une entité
// existante. Les trois commandes de chaque domaine, rendues comme le fait la
// publication extérieure (adresse résolue à l'exécution, session du socle),
// sont posées dans le socle d'un produit fictif Angular à session (outils
// installés de l'atelier, dépendances liées), avec l'envoi `multipart` de
// chaque domaine (commit 9) ; ses cibles natives scellées `typecheck` (ngc,
// `strictTemplates`) et `lint` doivent passer.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import { canonicalizeGeneratedFiles } from './core/canonicalize-generated.mjs';
import {
    actionOutputRoot,
    SESSION_MODULE,
} from './core/external-publication-paths.mjs';
import { EXTERNAL_COMPOSITION_COMMAND_OPTIONS } from './page-composition-targets.mjs';
import { sessionEndpointToken } from './renderers/angular-application-session-renderer.mjs';
import { renderAngularActionRequestV2 } from './renderers/angular-action-request-v2-renderer.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { nativeProduct, nxTarget } from './test-support/native-product.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { entityFileDefinitions } from './test-support/session-file-fixture.mjs';

test(
    'commandes étendues : typecheck et lint natifs du socle, deux domaines',
    { timeout: 900_000 },
    async (t) => {
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const { root } = await nativeProduct(t, 'angular-pwa', { domain });
            const backend = entityCommandContract(domain);
            const definitions = entityCommandDefinitions(backend, domain);
            for (const definition of [
                ...COMMAND_ROLES.map((role) => definitions[role]),
                entityFileDefinitions(backend, domain).attach,
            ]) {
                const model = compileActionRequestV2ExecutionModel({
                    definition,
                    backendContractDocument: backend.document,
                    backendContractUri: backend.uri,
                });
                const serviceId = model.actions[0].transport.service_id;
                const rendered = renderAngularActionRequestV2(
                    model,
                    {
                        services: {
                            [serviceId]: {
                                module: SESSION_MODULE,
                                token: sessionEndpointToken(serviceId),
                            },
                        },
                    },
                    EXTERNAL_COMPOSITION_COMMAND_OPTIONS
                );
                const files = await canonicalizeGeneratedFiles(rendered.files);
                assert.ok(files[`src/${rendered.actionId}.request.ts`]);
                for (const [path, content] of Object.entries(files)) {
                    const target = join(
                        root,
                        actionOutputRoot('app', rendered.actionId),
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
