// Les contrats de mesure restent dans un cache extérieur, adressé par contenu.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectContract } from './project.mjs';
import { operationKeys, projectVariant } from './project-variants.mjs';

const allowedFiles = new Map([
    [
        'github/rest-api-description',
        new Set([
            'LICENSE.md',
            'descriptions/api.github.com/api.github.com.json',
            'descriptions-next/api.github.com/api.github.com.json',
        ]),
    ],
    ['stripe/openapi', new Set(['LICENSE', 'openapi/spec3.json'])],
]);

function pinnedUrl(source, file) {
    if (
        !allowedFiles.get(source.repository)?.has(file.path) ||
        !/^[a-f0-9]{40}$/.test(source.commit) ||
        !/^[a-f0-9]{64}$/.test(file.sha256) ||
        !Number.isSafeInteger(file.bytes) ||
        file.bytes <= 0
    )
        throw new Error('PUBLIC_CONTRACT_LOCK');
    return new URL(
        [source.repository, source.commit, file.path].join('/'),
        'https://raw.githubusercontent.com/'
    );
}

async function verify(stream, file, failureCode, output) {
    const hash = createHash('sha256');
    let count = 0;
    for await (const part of stream) {
        count += part.byteLength;
        if (count > file.bytes) throw new Error('PUBLIC_CONTRACT_BYTES');
        hash.update(part);
        if (output) await output.writeFile(part);
    }
    if (count !== file.bytes) throw new Error('PUBLIC_CONTRACT_BYTES');
    if (hash.digest('hex') !== file.sha256) throw new Error(failureCode);
}

async function fetchBlob(cache, source, file, request) {
    const failureCode =
        file === source.license ? 'PUBLIC_LICENSE_SHA' : 'PUBLIC_CONTRACT_SHA';
    const url = pinnedUrl(source, file);
    const target = join(cache, file.sha256);
    let handle;
    try {
        handle = await open(target, 'r');
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    if (handle) {
        try {
            await verify(
                handle.createReadStream({ autoClose: false }),
                file,
                failureCode
            );
        } finally {
            await handle.close();
        }
        return target;
    }
    const response = await request(url, { redirect: 'error' });
    if (!response.ok || !response.body)
        throw new Error('PUBLIC_CONTRACT_FETCH');
    const temporary = join(cache, randomUUID() + '.part');
    const output = await open(temporary, 'wx', 0o600);
    try {
        try {
            await verify(response.body, file, failureCode, output);
        } finally {
            await output.close();
        }
        await rename(temporary, target);
    } finally {
        await unlink(temporary).catch((error) => {
            if (error.code !== 'ENOENT') throw error;
        });
    }
    return target;
}

export async function fetchContracts(lock, cache, request = fetch) {
    if (lock.version !== 1) throw new Error('PUBLIC_CONTRACT_VERSION');
    for (const source of Object.values(lock.sources))
        if (source.license?.spdx !== 'MIT')
            throw new Error('PUBLIC_LICENSE_SPDX');
    await mkdir(cache, { recursive: true });
    const documents = new Map();
    for (const source of Object.values(lock.sources)) {
        const license = await fetchBlob(cache, source, source.license, request);
        if (!/^(?:The )?MIT License\b/i.test(await readFile(license, 'utf8')))
            throw new Error('PUBLIC_CONTRACT_LICENSE');
        for (const [id, file] of Object.entries(source.documents)) {
            if (documents.has(id)) throw new Error('PUBLIC_CONTRACT_DUPLICATE');
            documents.set(id, await fetchBlob(cache, source, file, request));
        }
    }
    return documents;
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
    const [lockFlag, lockPath, cacheFlag, cache, ...extra] =
        process.argv.slice(2);
    if (
        lockFlag !== '--lock' ||
        !lockPath ||
        cacheFlag !== '--cache' ||
        !cache ||
        extra.length
    )
        throw new Error('Usage : fetch.mjs --lock <fichier> --cache <dossier>');
    const docs = await fetchContracts(
        JSON.parse(await readFile(lockPath, 'utf8')),
        cache
    );
    for (const [id, original, retained, variants] of [
        ['github-3.0', 1288, 1272, ['github-f', 'github-c', 'github-q']],
        [
            'stripe-3.0',
            612,
            612,
            ['stripe-c', 'stripe-g', 'stripe-q', 'stripe-j'],
        ],
    ]) {
        const raw = JSON.parse(await readFile(docs.get(id), 'utf8'));
        const { document, report } = projectContract(raw, id.split('-')[0]);
        if (
            report.operations !== original ||
            operationKeys(document).size !== retained
        )
            throw new Error('PUBLIC_PROJECTION_COUNTS: ' + id);
        console.log(JSON.stringify({ id, ...report }));
        for (const variant of variants) {
            const { rules } = projectVariant(document, variant);
            console.log(JSON.stringify({ variant, rules }));
        }
    }
}
