#!/usr/bin/env node
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { formatCommandExplanation } from './command-explanations.mjs';
import {
    compileTolerantOpenApiSource,
    formatReadingSummary,
    readingSummary,
} from './generator-platform/adapters/openapi-tolerant-adapter.mjs';
import { validateBackendContract } from './generator-platform/core/backend-contract.mjs';
import { publishDocument } from './generator-platform/core/document-publication.mjs';
import {
    assertPhysicalPath,
    safeRelativePath,
} from './generator-platform/core/external-application-paths.mjs';
import { sha256 } from './generator-platform/core/generation-manifest.mjs';
import {
    extractInputBudget,
    inputBudget,
    withInputBudget,
} from './generator-platform/core/input-budget-options.mjs';
import {
    parseInputJson,
    readBoundedDocument,
} from './generator-platform/core/input-limits.mjs';
import { enrichOpenApiBytes } from './generator-platform/core/openapi-overlay-inputs.mjs';
import { checkProjection } from './generator-platform/core/openapi-overlay-targets.mjs';
import { serializeCanonicalBackendContract } from './generator-platform/core/structured-backend-adapter.mjs';
import { loadJson } from './generator-platform/validate-ir.mjs';

function fail(message) {
    throw new Error(message);
}

function parseArgs(args) {
    const options = new Map();
    for (let index = 0; index < args.length; index += 2) {
        const flag = args[index];
        if (!['--openapi', '--openapi-overlay', '--out'].includes(flag))
            fail(`Argument inconnu : ${flag}`);
        if (options.has(flag)) fail('Une option ne peut pas être répétée.');
        const value = args[index + 1];
        if (!value || value.startsWith('--')) fail('Valeur d’option requise.');
        options.set(flag, resolve(value));
    }
    if (!options.has('--openapi') || !options.has('--out'))
        fail('--openapi <fichier> et --out <fichier> sont requis.');
    return options;
}

async function previousDigest(path, service, schema, content) {
    const stat = await lstat(path).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
    });
    if (!stat) return null;
    const previous = await readBoundedDocument(
        path,
        Math.max(inputBudget().bytes, content.length),
        'existing output'
    );
    if (content.equals(previous.bytes)) return previous.sha256;
    let sameService;
    try {
        const contract = parseInputJson(previous.bytes, 'existing output');
        sameService =
            contract?.services?.length === 1 &&
            contract.services[0]?.id === service &&
            validateBackendContract(contract, schema).length === 0;
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
    }
    if (!sameService)
        fail(
            'La sortie existante doit être un contrat valide du même service.'
        );
    return previous.sha256;
}

async function writeContract(outputAbsolute, contract, schema) {
    await assertPhysicalPath(outputAbsolute, { missing: true });
    const outputParent = await assertPhysicalPath(dirname(outputAbsolute));
    const content = Buffer.from(serializeCanonicalBackendContract(contract));
    const before = await previousDigest(
        outputAbsolute,
        contract.services[0].id,
        schema,
        content
    );
    const staging = await mkdtemp(join(outputParent, '.read-service-'));
    try {
        await publishDocument(
            {
                candidate: join(staging, 'contract.json'),
                content,
                outputAbsolute,
                outputParent,
                output_before_sha256: before,
                output_sha256: sha256(content),
            },
            fail
        );
    } finally {
        await rm(staging, { recursive: true, force: true });
    }
}

async function readService(options) {
    const source = options.get('--openapi');
    const overlay = options.get('--openapi-overlay');
    const output = options.get('--out');
    const paths = new Set([output]);
    let remaining = inputBudget().bytes;
    async function read(path) {
        await assertPhysicalPath(path);
        if (paths.has(path)) fail('duplicate input path');
        paths.add(path);
        if (overlay && (await lstat(path)).nlink !== 1)
            fail('OpenAPI Overlay: linked input');
        const input = await readBoundedDocument(path, remaining);
        remaining -= input.bytes.length;
        return input;
    }

    const { bytes: content, sha256: snapshotSha256 } = await read(source);
    const enriched =
        overlay &&
        (await enrichOpenApiBytes(
            content,
            (await read(overlay)).bytes,
            async (ref) =>
                (
                    await read(
                        resolve(
                            dirname(overlay),
                            safeRelativePath(ref.snapshot_uri)
                        )
                    )
                ).bytes,
            true
        ));
    const schema = await loadJson(
        new URL(
            './generator-platform/schemas/backend-contract.schema.json',
            import.meta.url
        )
    );
    const diagnostics = [];
    const { contract, reading } = compileTolerantOpenApiSource({
        content,
        enriched: enriched?.document,
        snapshotUri: basename(source).replace(/[^A-Za-z0-9._-]/g, '_'),
        snapshotSha256,
        backendContractSchema: schema,
        includeExclusions: true,
        diagnostics,
    });
    if (enriched?.target) checkProjection(contract, enriched.target, reading);
    await writeContract(output, contract, schema);
    for (const diagnostic of diagnostics)
        console.error(`${diagnostic.code} ${diagnostic.path}`);
    console.error(formatReadingSummary(readingSummary(reading)));
    for (const { operation, at, reason } of reading.excluded)
        console.error(`${operation} (${at}) : ${reason}`);
}

async function main(argv) {
    if (argv.includes('--explain')) {
        if (argv.length !== 1)
            fail('--explain doit être utilisé seul, sans autre argument.');
        process.stdout.write(formatCommandExplanation('read:service'));
        return;
    }
    const { args, budget } = extractInputBudget(argv);
    await withInputBudget(budget, () => readService(parseArgs(args)));
}

main(process.argv.slice(2)).catch((error) => {
    console.error(`❌ ${error.message}`);
    process.exitCode = 1;
});
