// Une identité brute reste comptée jusqu'à son issue finale. Aucune fusion
// de variantes ou de profils, même lorsque les nombres coïncident.
const variants = new Map([
    ['github-f', ['github', 1288, 16]],
    ['github-q', ['github', 1288, 16]],
    ['stripe-j', ['stripe', 612, 0]],
]);
const profiles = ['angular-pwa', 'react-spa'];
function requireProof(ok, reason) {
    if (!ok) throw new Error('PUBLIC_' + reason);
}
function index(values, key) {
    const result = new Map();
    for (const record of values) {
        const id = record[key];
        requireProof(
            typeof id === 'string' && id.trim().length && !result.has(id),
            'DUPLICATE_OR_MISSING_ID'
        );
        result.set(id, record);
    }
    return result;
}
function canonicalRefusals(rows, allowed) {
    const refusals = [];
    for (const row of rows) {
        if (row.status === 'rendered') {
            requireProof(!row.cause && !row.stage, 'INVALID_RENDERED');
            continue;
        }
        requireProof(
            row.status === 'refused' &&
                allowed.has(row.stage + ':' + row.cause),
            'UNKNOWN_CAUSE'
        );
        requireProof(
            !/^(?:INPUT_TOO_(?:LARGE|DEEP)|AR_GRAPH_(?:SCHEMA|UNSUPPORTED))$/.test(
                row.cause
            ),
            'SIZE_OR_AMBIGUOUS'
        );
        refusals.push(JSON.stringify([row.id, row.stage, row.cause]));
    }
    return refusals.sort();
}
export function checkCell(
    { profile, variant, contract, raw, removed, rows, metrics },
    allowed
) {
    requireProof(profiles.includes(profile) && variants.has(variant), 'CELL');
    const [source, count, excluded] = variants.get(variant);
    requireProof(
        source === contract &&
            raw.length === count &&
            removed.length === excluded,
        'DENOMINATOR'
    );
    const pending = index(raw, 'id');
    const outcomes = index(rows, 'id');
    for (const deletion of removed) {
        requireProof(
            deletion.rule && pending.delete(deletion.id),
            'UNEXPLAINED_REMOVAL'
        );
    }
    for (const id of outcomes.keys())
        requireProof(pending.delete(id), 'UNEXPECTED_OPERATION');
    requireProof(!pending.size, 'MISSING_OPERATION');
    const refusals = canonicalRefusals(outcomes.values(), allowed);
    const positive = (value) => Number.isSafeInteger(value) && value > 0;
    requireProof(
        metrics &&
            Number.isSafeInteger(metrics.plan_ms) &&
            metrics.plan_ms >= 0 &&
            ['contract_bytes', 'output_bytes', 'files', 'peak_rss_kib'].every(
                (k) => positive(metrics[k])
            ),
        'METRICS'
    );
    // La variante de diagnostic sans opération rendue ne produit aucun module public.
    if (variant !== 'github-f' || rows.length !== refusals.length) {
        const proof = metrics.stability;
        requireProof(
            proof &&
                ['small', 'large', 'operations', 'models', 'bytes'].every((k) =>
                    positive(proof[k])
                ) &&
                proof.large === rows.length &&
                proof.small < proof.large &&
                proof.operations === proof.small &&
                proof.operations <= rows.length - refusals.length &&
                /^[a-f0-9]{64}$/.test(proof.digest),
            'STABILITY'
        );
    }
    return {
        profile,
        variant,
        contract,
        count,
        removed: removed.map((r) => JSON.stringify([r.id, r.rule])).sort(),
        refusals,
    };
}

export function checkRatchet(cells, proposed, base, profilesToRun = profiles) {
    const current = new Map();
    for (const cell of cells) {
        const key = cell.profile + '/' + cell.variant;
        requireProof(!current.has(key), 'DUPLICATE_CELL');
        current.set(key, cell);
    }
    for (const profile of profilesToRun) {
        requireProof(profiles.includes(profile), 'PROFILE');
        for (const variant of variants.keys()) {
            const key = profile + '/' + variant;
            const result = current.get(key);
            requireProof(result && proposed[key], 'MISSING_CELL');
            requireProof(
                JSON.stringify(result) === JSON.stringify(proposed[key]),
                'STALE_LOCK'
            );
            if (base !== undefined) {
                const previous = base[key];
                requireProof(
                    previous &&
                        previous.count === result.count &&
                        previous.contract === result.contract &&
                        JSON.stringify(previous.removed) ===
                            JSON.stringify(result.removed),
                    'BASE'
                );
                // Une opération déjà refusée peut l'être plus loin, pour une
                // autre raison connue. Une opération de plus est une perte.
                const operation = (refusal) => JSON.parse(refusal)[0];
                const known = new Set(previous.refusals.map(operation));
                for (const refusal of result.refusals)
                    requireProof(
                        known.has(operation(refusal)),
                        'REGRESSION ' + key + ' ' + refusal
                    );
            }
            current.delete(key);
        }
    }
    requireProof(!current.size, 'EXTRA_CELL');
}

import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { baseCapacities } from './base.mjs';
import { allowedCauses } from './causes.mjs';
import { measurementOptions } from './measure.mjs';

export function validateMatrix(lock) {
    const required = profiles.flatMap((profile) =>
        Array.from(variants.keys(), (variant) => profile + '/' + variant)
    );
    requireProof(Object.keys(lock).length === required.length, 'LOCK_MATRIX');
    for (const key of required) {
        const cell = lock[key];
        const [profile, variant] = key.split('/');
        const [contract, count, excluded] = variants.get(variant);
        requireProof(
            cell?.profile === profile &&
                cell.variant === variant &&
                cell.contract === contract &&
                cell.count === count &&
                Array.isArray(cell.removed) &&
                cell.removed.length === excluded &&
                Array.isArray(cell.refusals),
            'LOCK_CELL'
        );
        for (const [items, size] of [
            [cell.removed, 2],
            [cell.refusals, 3],
        ]) {
            const seen = new Set();
            for (const item of items) {
                const row = JSON.parse(item);
                requireProof(
                    Array.isArray(row) &&
                        row.length === size &&
                        row.every((v) => typeof v === 'string' && v.trim()) &&
                        !seen.has(row[0]),
                    'LOCK_ROW'
                );
                seen.add(row[0]);
            }
        }
    }
}
if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
    const options = measurementOptions(process.argv.slice(2));
    const base = baseCapacities(process.env.PUBLIC_BASE);
    const proposed = JSON.parse(
        await readFile(new URL('./capacities.json', import.meta.url), 'utf8')
    );
    validateMatrix(proposed);
    if (base !== undefined) validateMatrix(base);
    const { sampleProfile } = await import('./sample.mjs');
    const cells = [];
    const report = await sampleProfile(options, (data) =>
        cells.push(checkCell(data, allowedCauses))
    );
    await writeFile(options.report, JSON.stringify(report, null, 2) + '\n', {
        flag: 'wx',
    });
    checkRatchet(cells, proposed, base, [options.profile]);
}
