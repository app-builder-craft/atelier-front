import { readFile } from 'node:fs/promises';
import { fetchContracts } from './fetch.mjs';
import { rawDiagnostic, measureNulls, measureOperations } from './measure.mjs';
import { measureProduct } from './product.mjs';
import { projectContract } from './project.mjs';
import { projectVariant } from './project-variants.mjs';
import { explainRefusal } from './causes.mjs';
import { checkPublicReadings } from './reading.mjs';

export async function readSources({ lock, cache }) {
    const paths = await fetchContracts(
        JSON.parse(await readFile(lock, 'utf8')),
        cache
    );
    const diagnostics = {};
    const documents = new Map();
    const sources = new Map();
    for (const id of ['github-3.0', 'github-3.1', 'stripe-3.0']) {
        const raw = JSON.parse(await readFile(paths.get(id), 'utf8'));
        sources.set(id, raw);
        diagnostics[id] = { reason: rawDiagnostic(id, raw) };
        if (id === 'github-3.1') {
            const counts = measureNulls(raw);
            if (
                counts.pairs !== 3834 ||
                counts.unions !== 140 ||
                counts.pure !== 220
            )
                throw new Error('PUBLIC_NULL_COUNTS');
            diagnostics[id].nulls = counts;
        } else documents.set(id.split('-')[0], raw);
    }
    if (paths.size !== 3) throw new Error('PUBLIC_SOURCE_COUNT');
    checkPublicReadings(sources);
    return { diagnostics, documents };
}

export async function sampleProfile(options, consume) {
    const { diagnostics, documents } = await readSources(options);
    const measurements = { profile: options.profile, diagnostics, cells: [] };
    for (const [contract, raw] of documents) {
        const projected = projectContract(raw, contract);
        const names =
            contract === 'github'
                ? ['github-f', 'github-c', 'github-q']
                : ['stripe-c', 'stripe-g', 'stripe-q', 'stripe-j'];
        const counts = projected.report.rules.map(
            ({ diagnostic, count, operations }) => ({
                diagnostic,
                count,
                operations: operations.length,
            })
        );
        for (const variant of names) {
            const transformed = projectVariant(projected.document, variant);
            const entry = {
                contract,
                variant,
                raw: projected.report.operations,
                removed: projected.report.removed.length,
                projection: counts,
                rules: transformed.rules.map(({ diagnostic, count }) => ({
                    diagnostic,
                    count,
                })),
            };
            measurements.cells.push(entry);
            if (!['github-f', 'github-q', 'stripe-j'].includes(variant))
                continue;
            const { canonical, report, metrics } = await measureProduct(
                transformed.document,
                options.profile
            );
            const data = measureOperations({
                raw,
                projection: projected.report,
                variant: transformed.document,
                canonical,
                report,
                explain: explainRefusal,
            });
            consume({
                ...data,
                metrics,
                contract,
                variant,
                profile: options.profile,
            });
            const refusals = data.rows.filter(
                (row) => row.status === 'refused'
            );
            Object.assign(entry, metrics, {
                rendered: data.rows.length - refusals.length,
                refused: refusals.length,
                causes: Object.fromEntries(
                    Object.entries(
                        Object.groupBy(
                            refusals,
                            (row) => row.stage + ':' + row.cause
                        )
                    ).map(([cause, rows]) => [cause, rows.length])
                ),
            });
        }
    }
    return measurements;
}
