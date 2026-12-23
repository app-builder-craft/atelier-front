// Lecture tolérante des contrats publics. Chaque opération est compilée ou
// exclue avec sa raison, et le nombre est verrouillé. Le verrou est vérifié ici
// sur les documents épinglés, et sans réseau par les tests, sur leur version
// réduite : les mêmes schémas, sans textes, exemples ni extensions.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { readTolerantOpenApi } from '../generator-platform/adapters/openapi-tolerant-adapter.mjs';
import { SIGNATURE } from '../generator-platform/core/atelier-signature.mjs';

const beside = (name) => new URL(name, import.meta.url);
const LOCK = beside('./readings.json');
const REDUCED = beside('./reading-sources.json.br');
const schema = JSON.parse(
    readFileSync(
        beside('../generator-platform/schemas/backend-contract.schema.json'),
        'utf8'
    )
);

const dropped = new Set([
    'default',
    'example',
    'examples',
    'externalDocs',
    'tags',
    'title',
]);
// Sous ces clés, un nom choisi par l'auteur ne se confond pas avec un mot-clé.
const named = new Set([
    'content',
    'parameters',
    'paths',
    'properties',
    'requestBodies',
    'responses',
    'schemas',
    'securitySchemes',
    'webhooks',
]);

export function reduceDocument(raw) {
    function visit(node, names) {
        if (Array.isArray(node)) return node.map((item) => visit(item, false));
        if (!node || typeof node !== 'object') return node;
        const entries = [];
        for (const [key, value] of Object.entries(node)) {
            if (!names && (dropped.has(key) || key.startsWith('x-'))) continue;
            const prose = !names && /^(?:description|summary)$/.test(key);
            entries.push([
                key,
                prose && typeof value === 'string'
                    ? value.trim() && '-'
                    : visit(value, !names && named.has(key)),
            ]);
        }
        return Object.fromEntries(entries);
    }
    const document = visit(raw, false);
    document.info.title = '-';
    return document;
}

export function reducedDocuments() {
    return JSON.parse(brotliDecompressSync(readFileSync(REDUCED)));
}

export function readPublicDocument(id, raw) {
    const contract = SIGNATURE.openapiExtension + 'contract';
    const environment = SIGNATURE.openapiExtension + 'environment';
    const name = id.split('-')[0];
    return readTolerantOpenApi({
        document: {
            ...raw,
            servers: raw.servers.map((server) => ({
                ...server,
                [environment]: 'production',
            })),
            [contract]: {
                authority: 'observational',
                contract_id: name,
                lifecycle: 'reference',
                service_id: name,
                source_id: name + '-openapi',
            },
        },
        snapshotUri: 'descriptions/' + name + '.json',
        snapshotSha256: '0'.repeat(64),
        backendContractSchema: schema,
    });
}

// Une ligne par opération : son issue, puis l'empreinte de toutes les lignes.
export function readingRecord({ contract, reading }) {
    const rows = [
        ...(contract?.operations ?? []).map(
            ({ method, path }) => method + ' ' + path + '\tcompiled'
        ),
        ...reading.excluded.map(
            ({ operation, reason }) => operation + '\t' + reason
        ),
    ].sort();
    if (rows.length !== reading.operations.declared)
        throw new Error('PUBLIC_READING_OPERATION');
    const reasons = Map.groupBy(reading.excluded, ({ reason }) => reason);
    return {
        declared: rows.length,
        compiled: rows.length - reading.excluded.length,
        excluded: Object.fromEntries(
            [...reasons]
                .map(([reason, found]) => [reason, found.length])
                .sort(([a], [b]) => (a < b ? -1 : 1))
        ),
        operations_sha256: createHash('sha256')
            .update(rows.join('\n'))
            .digest('hex'),
    };
}

export const readingLock = () => JSON.parse(readFileSync(LOCK, 'utf8'));

export function checkReading(id, record, lock = readingLock()) {
    if (!isDeepStrictEqual(record, lock[id]))
        throw new Error(
            'PUBLIC_READING_LOCK ' + id + '\n' + JSON.stringify(record, null, 2)
        );
}

// `documents` : les documents épinglés, déjà vérifiés par leur empreinte.
export function checkPublicReadings(documents) {
    const reduced = reducedDocuments();
    const lock = readingLock();
    if (
        !isDeepStrictEqual(
            Object.keys(lock).sort(),
            [...documents.keys()].sort()
        )
    )
        throw new Error('PUBLIC_READING_SOURCES');
    for (const [id, raw] of documents) {
        if (!isDeepStrictEqual(reduceDocument(raw), reduced[id]))
            throw new Error('PUBLIC_READING_REDUCED ' + id);
        checkReading(id, readingRecord(readPublicDocument(id, raw)), lock);
    }
}

// Réécrit la version réduite et le verrou, après un changement voulu.
if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
    const [flag, cache, ...extra] = process.argv.slice(2);
    if (flag !== '--cache' || !cache || extra.length)
        throw new Error('Usage : reading.mjs --cache <dossier>');
    const { fetchContracts } = await import('./fetch.mjs');
    const sources = JSON.parse(readFileSync(beside('./lock.json'), 'utf8'));
    const reduced = {};
    const lock = {};
    for (const [id, path] of await fetchContracts(sources, cache)) {
        const raw = JSON.parse(readFileSync(path, 'utf8'));
        reduced[id] = reduceDocument(raw);
        lock[id] = readingRecord(readPublicDocument(id, raw));
    }
    writeFileSync(
        REDUCED,
        brotliCompressSync(JSON.stringify(reduced), {
            params: {
                [constants.BROTLI_PARAM_QUALITY]: 11,
                [constants.BROTLI_PARAM_LGWIN]: 24,
            },
        })
    );
    writeFileSync(LOCK, JSON.stringify(lock, null, 2) + '\n');
}
