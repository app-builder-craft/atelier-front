#!/usr/bin/env node
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatCommandExplanation } from './command-explanations.mjs';
import {
    compileOpenApiBackendContract,
    selectedOpenApiPrimitives as api,
} from './generator-platform/adapters/openapi-adapter.mjs';
import {
    CONTRACT_EXTENSION,
    ENVIRONMENT_EXTENSION,
} from './generator-platform/adapters/openapi-identity.mjs';
import {
    compileTolerantOpenApi,
    formatReadingSummary,
    readingSummary,
} from './generator-platform/adapters/openapi-tolerant-adapter.mjs';
import { validateBackendContract } from './generator-platform/core/backend-contract.mjs';
import { publishDocument } from './generator-platform/core/document-publication.mjs';
import {
    assertPhysicalPath,
    safeRelativePath,
} from './generator-platform/core/external-application-paths.mjs';
import { withProductWriterLocks } from './generator-platform/core/generation-transaction.mjs';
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
import { observationInputPrimitives } from './generator-platform/core/runtime-observation-evidence.mjs';
import { serializeCanonicalBackendContract } from './generator-platform/core/structured-backend-adapter.mjs';
import {
    readOpenApiSessionRefresh,
    projectStrictSessionTransport,
} from './generator-platform/core/session-refresh.mjs';
import { parseStructuredSource } from './generator-platform/core/source-document.mjs';
import { loadJson } from './generator-platform/validate-ir.mjs';

function fail(message) {
    throw new Error(message);
}

function parseArgs(args) {
    const options = new Map();
    for (let index = 0; index < args.length; index += 2) {
        const flag = args[index];
        if (
            ![
                '--openapi',
                '--openapi-overlay',
                '--out',
                '--service',
                '--target-root',
                '--repository-root',
            ].includes(flag)
        )
            fail(`Argument inconnu : ${flag}`);
        if (options.has(flag)) fail('Une option ne peut pas être répétée.');
        const value = args[index + 1];
        if (!value || value.startsWith('--')) fail('Valeur d’option requise.');
        options.set(
            flag,
            ['--service', '--target-root', '--repository-root'].includes(flag)
                ? value
                : resolve(value)
        );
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

function nameService(document, service) {
    if (Object.hasOwn(document, CONTRACT_EXTENSION))
        fail(
            '--service est incompatible avec un export qui déclare déjà son identité.'
        );
    document[CONTRACT_EXTENSION] = {
        contract_id: service,
        service_id: service,
        source_id: service,
        lifecycle: 'reference',
        authority: 'observational',
    };
    const servers = document.servers;
    if (!Array.isArray(servers)) return;
    const environments = new Set();
    for (const [index, server] of servers.entries()) {
        if (server?.[ENVIRONMENT_EXTENSION] !== undefined)
            environments.add(
                api.canonicalId(
                    server[ENVIRONMENT_EXTENSION],
                    `#/servers/${index}/${ENVIRONMENT_EXTENSION}`
                )
            );
    }
    let next = 1;
    for (const server of servers) {
        if (
            !server ||
            typeof server !== 'object' ||
            server[ENVIRONMENT_EXTENSION] !== undefined
        )
            continue;
        while (environments.has(`server-${next}`)) next++;
        server[ENVIRONMENT_EXTENSION] = `server-${next++}`;
    }
}

function publishSessionRefresh(contract, refresh, schema) {
    const find = ({ path, method, operation }, role) => {
        const found = contract.operations.find(
            (entry) =>
                entry.path === path && entry.method === method.toUpperCase()
        );
        if (!found)
            fail(
                `SESSION_REFRESH_BINDING: ${role} ${operation.operationId ?? path} a été exclue du contrat canonique.`
            );
        return found;
    };
    const { relecture, signal, pollSeconds } = refresh;
    find(relecture, 'relecture').session_refresh = {
        poll_interval_seconds: pollSeconds,
        ...(signal
            ? { signal_operation_id: find(signal, 'opération de signal').id }
            : {}),
    };
    const errors = validateBackendContract(contract, schema);
    if (errors.length) fail(errors.join('\n'));
}

async function readService(options) {
    const source = options.get('--openapi');
    const overlay = options.get('--openapi-overlay');
    const output = options.get('--out');
    const service = options.get('--service');
    const targetRoot = options.get('--target-root');
    const repositoryRoot = options.get('--repository-root');
    if (repositoryRoot && !targetRoot)
        fail('--repository-root exige --target-root.');
    let marker;
    if (targetRoot)
        ({ marker } = await observationInputPrimitives.context(
            targetRoot,
            repositoryRoot
        ));
    async function productPath(path) {
        const uri = relative(targetRoot, path);
        if (!uri.startsWith('descriptions/'))
            fail('Le fichier doit se trouver sous descriptions/ du produit.');
        return observationInputPrimitives.inputPath(targetRoot, uri, marker);
    }
    const snapshotUri = marker
        ? await productPath(source)
        : basename(source).replace(/[^A-Za-z0-9._-]/g, '_');
    if (marker) await productPath(output);
    if (service && overlay)
        fail(
            '--service est incompatible avec un complément Overlay, qui déclare déjà l’identité.'
        );
    const paths = new Set([output]);
    let remaining = inputBudget().bytes;
    async function read(path) {
        await assertPhysicalPath(path);
        if (marker) await productPath(path);
        if (paths.has(path)) fail('duplicate input path');
        paths.add(path);
        if ((overlay || marker) && (await lstat(path)).nlink !== 1)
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
    const document =
        enriched?.document ?? parseStructuredSource(content, 'OpenAPI source');
    if (service) nameService(document, service);
    const refresh = readOpenApiSessionRefresh([document]);
    const diagnostics = [];
    const compilation = {
        document,
        snapshotUri,
        snapshotSha256,
        backendContractSchema: schema,
        diagnostics,
    };
    const lifecycle = document[CONTRACT_EXTENSION]?.lifecycle;
    const strict = ['planned', 'implemented'].includes(lifecycle);
    const transport =
        strict &&
        refresh &&
        projectStrictSessionTransport(document, refresh, api.canonicalId);
    const { contract, reading } = strict
        ? {
              contract: compileOpenApiBackendContract({
                  ...compilation,
                  document: transport ? transport.document : document,
              }),
          }
        : compileTolerantOpenApi({
              ...compilation,
              includeExclusions: true,
              serviceOption: true,
          });
    if (transport?.stream) {
        const { id, locator } = transport.stream;
        const model = contract.models.find((entry) => entry.id === id);
        model.evidence[0].locator = locator;
    }
    if (service)
        contract.services[0].evidence.push({
            source_id: contract.sources[0].id,
            locator: 'read:service --service',
        });
    if (enriched?.target) checkProjection(contract, enriched.target, reading);
    if (refresh) publishSessionRefresh(contract, refresh, schema);
    await writeContract(output, contract, schema);
    for (const diagnostic of diagnostics)
        console.error(`${diagnostic.code} ${diagnostic.path}`);
    if (!reading) return;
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
    await withInputBudget(budget, async () => {
        const options = parseArgs(args);
        const targetRoot = options.get('--target-root');
        if (!targetRoot) return readService(options);
        await observationInputPrimitives.context(
            targetRoot,
            options.get('--repository-root')
        );
        return withProductWriterLocks(targetRoot, [], () =>
            readService(options)
        );
    });
}

if (
    process.argv[1] &&
    pathToFileURL(process.argv[1]).href === import.meta.url
) {
    main(process.argv.slice(2)).catch((error) => {
        console.error(`❌ ${error.message}`);
        process.exitCode = 1;
    });
}
