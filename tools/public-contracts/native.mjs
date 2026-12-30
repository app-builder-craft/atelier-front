import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { proofSession } from '../generator-platform/proof-support/external-application-runtime.mjs';
import { TOOLS_ROOT } from '../generator-platform/test-support/external-application-fixture.mjs';
import { createNativeProduct } from './native-product.mjs';
import { qualifyBundles } from './native-bundle.mjs';
import { measureOperations, measurementOptions } from './measure.mjs';
import { readSources } from './sample.mjs';
import { projectContract } from './project.mjs';
import { projectVariant } from './project-variants.mjs';
import { measureProduct, measurePlan } from './product.mjs';
import { explainRefusal, allowedCauses } from './causes.mjs';
import { checkCell, validateMatrix } from './plan.mjs';
import { failureDetails } from './native-diagnostic.mjs';
import assert from 'node:assert/strict';

const options = measurementOptions(process.argv.slice(2));
const { profile } = options;
const proposed = JSON.parse(
    await readFile(new URL('./capacities.json', import.meta.url))
);
validateMatrix(proposed);
const { documents, diagnostics } = await readSources(options);
const session = await proofSession({
    proofRoot: join(dirname(TOOLS_ROOT), 'public-' + randomUUID()),
});
const cells = [];
const errors = [];
for (const [contract, raw] of documents) {
    const projection = projectContract(raw, contract);
    const variants =
        contract === 'github'
            ? ['github-c', 'github-q']
            : ['stripe-c', 'stripe-g', 'stripe-q', 'stripe-j'];
    for (const variant of variants) {
        const started = performance.now();
        const native = variant === 'github-q' || variant === 'stripe-j';
        const entry = { contract, variant, native, status: 'failed' };
        cells.push(entry);
        let stage = 'PROJECTION';
        let reviewedShell;
        const mark = (name, plan) => {
            stage = name;
            reviewedShell = plan;
        };
        try {
            const transformed = projectVariant(projection.document, variant);
            let canonical, report;
            if (native) {
                const { plan, product, shell, elapsed } =
                    await createNativeProduct(
                        session,
                        profile,
                        variant,
                        transformed.document,
                        mark
                    );
                mark('MEASURE_PLAN');
                const sample = await measurePlan(shell, product, plan, elapsed);
                ({ canonical, report } = sample);
                entry.plan = sample.metrics;
                entry.contract_bytes = product.bytes;
                mark('BUNDLES');
                entry.bundles = await qualifyBundles(
                    session,
                    plan,
                    profile,
                    report,
                    contract,
                    mark
                );
            } else {
                const sample = await measureProduct(
                    transformed.document,
                    profile,
                    mark
                );
                ({ canonical, report } = sample);
                entry.plan = sample.metrics;
            }
            mark('OPERATIONS');
            const facts = measureOperations({
                raw,
                projection: projection.report,
                variant: transformed.document,
                report,
                canonical,
                explain: explainRefusal,
            });
            const refused = facts.rows.filter(
                (row) => row.status === 'refused'
            );
            entry.refused = refused.length;
            entry.rendered = facts.rows.length - refused.length;
            entry.causes = Object.fromEntries(
                Object.entries(
                    Object.groupBy(
                        refused,
                        (row) => row.stage + ':' + row.cause
                    )
                ).map(([key, rows]) => [key, rows.length])
            );
            mark('RATCHET');
            if (native)
                assert.deepEqual(
                    checkCell(
                        {
                            ...facts,
                            profile,
                            contract,
                            variant,
                            metrics: entry.plan,
                        },
                        allowedCauses
                    ),
                    proposed[profile + '/' + variant]
                );
            entry.status = 'passed';
        } catch (error) {
            errors.push(variant);
            entry.stage = stage;
            Object.assign(entry, failureDetails(stage, error, reviewedShell));
        } finally {
            entry.duration_ms = Math.round(performance.now() - started);
            entry.peak_rss_kib = process.resourceUsage().maxRSS;
            await session.save();
            await writeFile(
                options.report,
                JSON.stringify({ profile, diagnostics, cells }, null, 2) + '\n'
            );
        }
    }
}
if (errors.length) throw new Error('PUBLIC_CELLS_FAILED ' + errors.join(','));
