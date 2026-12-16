import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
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

import { renderApplicationClient } from '../generator-platform/core/application-client.mjs';
import { bindSessionProtocols } from '../generator-platform/core/session-protocol.mjs';
import { bindApplicationTexts } from '../generator-platform/core/application-texts.mjs';
import { clientFileName } from '../generator-platform/core/client-domains.mjs';

export function compareEntities(full, small, paths) {
    const hash = createHash('sha256');
    let bytes = 0;
    for (const path of [...paths].sort()) {
        const source = small[path];
        if (
            !source ||
            !full[path] ||
            !Buffer.from(source).equals(Buffer.from(full[path]))
        )
            throw new Error('PUBLIC_ENTITY_CHANGED ' + path);
        hash.update(JSON.stringify([path, Buffer.byteLength(source)])).update(
            source
        );
        bytes += Buffer.byteLength(source);
    }
    return { bytes, digest: hash.digest('hex') };
}

import { resolveListCollection } from '../generator-platform/core/list-query-collection.mjs';

// Un même fichier de modèle peut réunir le décodeur d'une commande
// et une projection de lecture. Garder un producteur par rôle, y compris
// pour les dépendances transitives, avant de comparer le moindre octet.
export function stableSample(canonical, rendered) {
    const models = new Map(canonical.models.map((m) => [m.id, m]));
    const operations = new Map(canonical.operations.map((op) => [op.id, op]));
    const uses = new Map();
    const producers = new Map();
    for (const entry of rendered) {
        const op = operations.get(entry.operation_id);
        const ids = new Set();
        if (entry.verb === 'read') {
            const body = op.responses.find(
                (r) => r.outcome === 'success' && r.body
            )?.body;
            const model = models.get(body?.model_id);
            const item =
                model?.kind === 'object'
                    ? model
                    : resolveListCollection((id) => models.get(id), model).item;
            if (item) ids.add(item.id);
        } else {
            const pending = [
                op.request?.body,
                ...op.responses.map((r) => r.body),
            ];
            while (pending.length) {
                const ref = pending.pop();
                if (!ref) continue;
                if (ref.items) pending.push(ref.items);
                if (!ref.model_id || ids.has(ref.model_id)) continue;
                ids.add(ref.model_id);
                const model = models.get(ref.model_id);
                pending.push(
                    model?.type,
                    model?.items,
                    model?.additional_properties
                );
                for (const field of model?.fields ?? [])
                    pending.push(field.type);
            }
        }
        uses.set(entry, ids);
        for (const id of ids) {
            if (!producers.has(id)) producers.set(id, new Map());
            const roles = producers.get(id);
            if (!roles.has(entry.verb)) roles.set(entry.verb, entry);
        }
    }
    const sample = new Set(
        rendered.filter((_, i) => i % Math.ceil(rendered.length / 12) === 0)
    );
    for (const entry of sample)
        for (const id of uses.get(entry))
            for (const owner of producers.get(id).values()) sample.add(owner);
    return new Map([...sample].map((op) => [op.operation_id, op.module]));
}

// Ne changer que la liste des opérations. Les modèles et les sources de
// preuve restent ceux du contrat public, avec les mêmes identifiants.
async function stability(options, canonical, report, files, prefix) {
    const id = canonical.contract.id;
    const rendered = report.operations.filter(
        (op) => op.contract_id === id && op.status === 'rendered'
    );
    if (!rendered.length) return undefined;
    const keep = stableSample(canonical, rendered);
    const operations = canonical.operations.filter((op) => keep.has(op.id));
    const root = options.targetRoot;
    const read = (path) => readFile(join(root, path));
    const design = JSON.parse(await read(options.designPath));
    const reference = design.backend_contracts.find((item) => item.id === id);
    reference.snapshot_uri = 'publics/reduced.json';
    await writeFile(
        join(root, reference.snapshot_uri),
        JSON.stringify({ ...canonical, operations }) + '\n',
        { flag: 'wx' }
    );
    try {
        await bindSessionProtocols(design, read);
        await bindApplicationTexts(design, read);
        const reduced = await renderApplicationClient({
            ...options,
            design,
            productRoot: root,
        });
        const paths = new Set();
        for (const entry of reduced.report.operations) {
            if (entry.contract_id !== id) continue;
            if (
                entry.status !== 'rendered' ||
                keep.get(entry.operation_id) !== entry.module
            )
                throw new Error('PUBLIC_ENTITY_GROUP ' + entry.operation_id);
            keep.delete(entry.operation_id);
            paths.add(entry.module + '.ts');
            paths.add(entry.module + '.contract.spec.ts');
        }
        if (keep.size) throw new Error('PUBLIC_ENTITY_MISSING');
        const folder = 'models/' + clientFileName(id) + '/';
        const models = Object.keys(reduced.files).filter(
            (path) => path.startsWith(folder) && path !== folder + '_runtime.ts'
        );
        for (const path of models) paths.add(path);
        const full = Object.fromEntries(
            [...paths].map((path) => [path, files[prefix + path]])
        );
        return {
            small: operations.length,
            large: canonical.operations.length,
            operations: (paths.size - models.length) / 2,
            models: models.length,
            ...compareEntities(full, reduced.files, paths),
        };
    } finally {
        await unlink(join(root, reference.snapshot_uri));
    }
}

const run = promisify(execFile);
const compiler = fileURLToPath(
    new URL('../compile-backend-contract.mjs', import.meta.url)
);

export async function compileProjection(
    root,
    document,
    mark = () => undefined
) {
    mark('CONTRACT_INPUT');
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
    mark('CONTRACT_REVIEW');
    const { stdout } = await run(process.execPath, [...args, '--dry-run']);
    const plan = JSON.parse(stdout);
    if (!/^[a-f0-9]{64}$/.test(plan.plan_id))
        throw new Error('PUBLIC_PUBLICATION_PLAN');
    mark('CONTRACT_APPLY');
    await run(process.execPath, [...args, '--apply', plan.plan_id]);
    mark('CONTRACT_VERIFY');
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

export async function measureProduct(
    document,
    profile,
    mark = () => undefined
) {
    mark('FIXTURE');
    const cleanup = [];
    try {
        const fixture = await prepareFixture(
            { after: (fn) => cleanup.push(fn) },
            [profile]
        );
        await installMetadataOnly(fixture.plan);
        const product = await compileProjection(fixture.root, document, mark);
        mark('BIND');
        const options = await bindProduct(fixture.root, profile, product);
        mark('SHELL_PLAN');
        const start = performance.now();
        const plan = await planExternalApplicationShell(options);
        const elapsed = Math.round(performance.now() - start);
        mark('MEASURE_PLAN');
        return await measurePlan(options, product, plan, elapsed);
    } finally {
        for (const fn of cleanup.reverse()) await fn();
    }
}

export async function measurePlan(options, product, plan, elapsed) {
    const reports = Object.entries(plan.files).filter(([path]) =>
        path.endsWith('/client-report.json')
    );
    if (reports.length !== 1) throw new Error('PUBLIC_PRODUCT_REPORT');
    const report = JSON.parse(reports[0][1]);
    const proof = await stability(
        options,
        product.canonical,
        report,
        plan.files,
        reports[0][0].slice(0, -'client-report.json'.length)
    );
    return {
        canonical: product.canonical,
        report,
        metrics: {
            stability: proof,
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
}
