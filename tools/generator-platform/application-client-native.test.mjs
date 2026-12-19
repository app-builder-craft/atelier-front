// Lot 2, commit 11 : preuve NATIVE du client sur tout le contrat (v1 § 4.4,
// « produit fictif à toutes les opérations » ; ADR 0111). Deux produits
// fictifs à session, à toutes les opérations de l'entité (commandes,
// lectures, fichiers), créés par `create-app` ; puis les cibles natives
// scellées du socle tournent sur les dépendances de l'atelier liées :
// `typecheck` (ngc strict), `lint` et `test` (dont la spec de conformité de
// chaque opération rendue du client) ; coque `build` de production.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { CLIENT_REPORT } from './core/application-client.mjs';
import { SOCLE_CLIENT_DIR, socleRoot } from './core/socle-names.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import { linkDependencies, nxTarget } from './test-support/native-product.mjs';
import { addAllOperations } from './test-support/session-client-fixture.mjs';

test(
    'client sur tout le contrat : cibles natives du socle et de la coque, deux domaines',
    { timeout: 1_200_000 },
    async (t) => {
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const product = await sessionApp(t, domain, (context) =>
                addAllOperations(context, domain)
            );
            const app = product.shell.appName;
            const dir = join(product.root, socleRoot(app), SOCLE_CLIENT_DIR);
            const report = JSON.parse(
                await readFile(join(dir, CLIENT_REPORT), 'utf8')
            );
            const reads = report.operations.filter(
                (entry) => entry.status === 'rendered' && entry.verb === 'read'
            );
            assert.ok(reads.length > 0 && report.rendered > reads.length);
            await linkDependencies(product.root);
            for (const [project, target] of [
                [`${app}-socle`, 'typecheck'],
                [`${app}-socle`, 'lint'],
                [`${app}-socle`, 'test'],
                [app, 'build'],
            ]) {
                const run = await nxTarget(product.root, project, target);
                assert.equal(
                    run.code,
                    0,
                    `${domain} ${project}:${target}\n${run.output.slice(-4000)}`
                );
                if (target === 'test')
                    // La spec de conformité de chaque opération rendue a tourné.
                    for (const entry of report.operations.filter(
                        (op) => op.status === 'rendered'
                    ))
                        assert.match(
                            run.output,
                            new RegExp(
                                `client/${entry.module}\\.contract\\.spec\\.ts`
                            ),
                            `${domain} ${entry.client_id}`
                        );
            }
        }
    }
);
