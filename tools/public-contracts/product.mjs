import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    installMetadataOnly,
    prepareFixture,
} from '../generator-platform/test-support/external-application-fixture.mjs';
import {
    writeExternalSessionDesign,
    sessionShellOptions,
} from '../generator-platform/test-support/external-session-fixture.mjs';
import { sessionCoverage } from '../generator-platform/test-support/session-client-fixture.mjs';
import { planExternalApplicationShell } from '../generator-platform/core/application-workspace.mjs';
import { createHash } from 'node:crypto';

const run = promisify(execFile);
const compiler = fileURLToPath(
    new URL('../compile-backend-contract.mjs', import.meta.url)
);

export async function compileProjection(root, document) {
    const source = 'publics/source.json';
    const snapshot = 'publics/backend.json';
    await mkdir(join(root, 'publics'));
    await writeFile(join(root, source), JSON.stringify(document) + '\n', {
        flag: 'wx',
    });
    const args = [
        compiler,
        '--target-root',
        root,
        '--adapter',
        'openapi',
        '--definition',
        source,
        '--out',
        snapshot,
    ];
    const { stdout } = await run(process.execPath, [...args, '--dry-run']);
    const plan = JSON.parse(stdout);
    if (!/^[a-f0-9]{64}$/.test(plan.plan_id))
        throw new Error('PUBLIC_PUBLICATION_PLAN');
    await run(process.execPath, [...args, '--apply', plan.plan_id]);
    const bytes = await readFile(join(root, snapshot));
    if (createHash('sha256').update(bytes).digest('hex') !== plan.output_sha256)
        throw new Error('PUBLIC_PUBLICATION_DIGEST');
    return { canonical: JSON.parse(bytes), snapshot, bytes: bytes.length };
}

export async function bindProduct(root, profile, { canonical, snapshot }) {
    const input = await writeExternalSessionDesign(
        root,
        'observatory',
        ({ design }) => {
            design.backend_contracts.push({
                id: canonical.contract.id,
                role: 'target',
                snapshot_uri: snapshot,
            });
            const protectedIds = canonical.operations
                .filter((op) => op.access.mode !== 'public')
                .map((op) => op.id);
            const session = design.experiences[0].session;
            session.protected_operations = session.protected_operations.concat(
                sessionCoverage(canonical, protectedIds)
            );
        }
    );
    return sessionShellOptions(input, profile);
}

export async function measureProduct(document, profile) {
    const cleanup = [];
    try {
        const fixture = await prepareFixture(
            { after: (fn) => cleanup.push(fn) },
            [profile]
        );
        await installMetadataOnly(fixture.plan);
        const product = await compileProjection(fixture.root, document);
        const options = await bindProduct(fixture.root, profile, product);
        const start = performance.now();
        const plan = await planExternalApplicationShell(options);
        const elapsed = Math.round(performance.now() - start);
        const reports = Object.entries(plan.files).filter(([path]) =>
            path.endsWith('/client-report.json')
        );
        if (reports.length !== 1) throw new Error('PUBLIC_PRODUCT_REPORT');
        return {
            canonical: product.canonical,
            report: JSON.parse(reports[0][1]),
            metrics: {
                plan_ms: elapsed,
                contract_bytes: product.bytes,
                files: Object.keys(plan.files).length,
                output_bytes: Object.values(plan.files).reduce(
                    (sum, file) => sum + Buffer.byteLength(file),
                    0
                ),
                peak_rss_kib: process.resourceUsage().maxRSS,
            },
        };
    } finally {
        for (const fn of cleanup.reverse()) await fn();
    }
}
