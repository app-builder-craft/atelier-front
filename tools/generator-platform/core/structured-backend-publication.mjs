import { overlayInputs } from './openapi-overlay-inputs.mjs';
import { checkProjection } from './openapi-overlay-targets.mjs';
import { inputBudget } from './input-budget-options.mjs';
import { readInputBytes, parseInputJson } from './input-limits.mjs';
import { createHash } from 'node:crypto';
import { compileRuntimeObservationBackend } from '../adapters/runtime-observation-backend-adapter.mjs';
import { loadObservedBackendInputs } from './runtime-observation-backend-inputs.mjs';
import {
    observationInputPrimitives as observationIO,
    observationDiagnostic,
    rejectObservation,
} from './runtime-observation-evidence.mjs';
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, relative, resolve, sep } from 'node:path';

import { compileOpenApiBackendContract } from '../adapters/openapi-adapter.mjs';
import {
    compileTolerantOpenApiSource,
    contractReading,
} from '../adapters/openapi-tolerant-adapter.mjs';
import { compilePostmanBackendContract } from '../adapters/postman-adapter.mjs';
import { verifyBackendContractSnapshots } from './backend-contract.mjs';
import {
    documentPlan,
    publishDocument,
    reviewedDocumentPlan,
} from './document-publication.mjs';
import {
    assertCompilationPaths,
    beginCompilationContext,
    bindCompilationContext,
    publicCompilationContext,
    publishCompilationWithContext,
} from './compilation-context.mjs';
import { parseStructuredSource } from './source-document.mjs';
import {
    assertReferenceAdoptionDefinition,
    compileReferenceBackendAdoption,
    compileStructuredBackendDefinition,
    serializeCanonicalBackendContract,
    structuredDefinitionSha256,
} from './structured-backend-adapter.mjs';

function fail(message) {
    throw new Error(`backend contract publication: ${message}`);
}

function sha256(content) {
    return createHash('sha256').update(content).digest('hex');
}

function assertInside(root, absolute, label) {
    if (absolute === root || !absolute.startsWith(`${root}${sep}`)) {
        fail(`${label} must be a file inside the workspace`);
    }
}

// Lot 2, commit 6a (A-7) : un composant absent est un refus NOMMÉ, par son
// chemin RELATIF au produit, jamais un `ENOENT` brut ni un chemin local.
async function assertPathComponents(root, absolute, includeLeaf) {
    const parts = relative(root, absolute).split(sep).filter(Boolean);
    const limit = includeLeaf ? parts.length : parts.length - 1;
    let current = root;
    for (let index = 0; index < limit; index += 1) {
        current = resolve(current, parts[index]);
        const shown = relative(root, current).split(sep).join('/');
        let metadata;
        try {
            metadata = await lstat(current);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            fail(
                includeLeaf
                    ? `definition missing: ${shown}`
                    : `output parent directory missing: ${shown}`
            );
        }
        if (metadata.isSymbolicLink())
            fail(`symbolic path component forbidden: ${current}`);
        if (index < limit - 1 && !metadata.isDirectory()) {
            fail(`non-directory path component: ${current}`);
        }
    }
}

async function readDefinition(root, path) {
    const absolute = resolve(root, path);
    assertInside(root, absolute, 'definition');
    await assertPathComponents(root, absolute, true);
    const metadata = await lstat(absolute);
    if (!metadata.isFile() || metadata.isSymbolicLink()) {
        fail('definition must be a regular non-symlink file');
    }
    const canonical = await realpath(absolute);
    assertInside(root, canonical, 'canonical definition');
    const shown = relative(root, absolute).split(sep).join('/');
    const content = await readInputBytes(canonical, shown);
    return { absolute, content, relative: shown };
}

// La lecture tolérante rend en plus ce qu'elle a toléré et exclu.
function compileSource({ tolerant, ...options }) {
    if (!tolerant) return { contract: compileStrictSource(options) };
    return compileTolerantOpenApiSource(options);
}

function compileStrictSource({
    enriched,
    diagnostics,
    adapter,
    content,
    snapshotUri,
    snapshotSha256,
    backendContractSchema,
}) {
    let document;
    if (adapter === 'structured') {
        try {
            document = parseInputJson(content, 'definition');
        } catch (error) {
            fail(`definition is not valid JSON (${error.message})`);
        }
        return compileStructuredBackendDefinition({
            definition: document,
            snapshotUri,
            snapshotSha256,
            backendContractSchema,
        });
    }
    if (adapter === 'openapi') {
        document = enriched ?? parseStructuredSource(content, 'OpenAPI source');
        return compileOpenApiBackendContract({
            diagnostics,
            document,
            snapshotUri,
            snapshotSha256,
            backendContractSchema,
        });
    }
    if (adapter === 'postman') {
        document = parseStructuredSource(content, 'Postman source');
        return compilePostmanBackendContract({
            document,
            snapshotUri,
            snapshotSha256,
            backendContractSchema,
        });
    }
    fail(`unknown adapter ${adapter}`);
}

async function resolveOutput(root, path) {
    const absolute = resolve(root, path);
    assertInside(root, absolute, 'output');
    await assertPathComponents(root, absolute, false);
    const parent = dirname(absolute);
    const parentMetadata = await lstat(parent);
    if (!parentMetadata.isDirectory() || parentMetadata.isSymbolicLink()) {
        fail('output parent must be a regular directory');
    }
    const canonicalParent = await realpath(parent);
    assertInside(
        root,
        resolve(canonicalParent, basename(absolute)),
        'canonical output'
    );
    return {
        absolute,
        parent,
        relative: relative(root, absolute).split(sep).join('/'),
    };
}

export async function planStructuredBackendPublication({
    workspaceRoot,
    targetRoot,
    repositoryRoot,
    definitionPath,
    outputPath,
    backendContractSchema,
    adapter = 'structured',
    privateRoot,
    snapshotId,
    adoptReference = false,
    openApiOverlayPath,
    openApiReading,
}) {
    const overlay = openApiOverlayPath !== undefined;
    if (
        openApiReading !== undefined &&
        (openApiReading !== 'tolerant' ||
            adapter !== 'openapi' ||
            adoptReference ||
            privateRoot !== undefined ||
            snapshotId !== undefined)
    )
        fail('tolerant reading requires OpenAPI without promotion');
    if (
        overlay &&
        (!targetRoot ||
            adapter !== 'openapi' ||
            adoptReference ||
            privateRoot !== undefined ||
            snapshotId !== undefined)
    )
        fail('Overlay requires external OpenAPI without promotion');
    if (adoptReference) {
        return planAdoptedBackendPublication({
            workspaceRoot,
            targetRoot,
            repositoryRoot,
            definitionPath,
            outputPath,
            backendContractSchema,
            adapter,
            privateRoot,
            snapshotId,
        });
    }
    if (adapter === 'runtime-observation') {
        return planObservedBackendPublication({
            workspaceRoot,
            targetRoot,
            repositoryRoot,
            definitionPath,
            outputPath,
            backendContractSchema,
            privateRoot,
            snapshotId,
            adapter,
        });
    }
    const root = targetRoot ?? (await realpath(resolve(workspaceRoot)));
    try {
        return await planSourcePublication({
            workspaceRoot,
            targetRoot,
            repositoryRoot,
            definitionPath,
            outputPath,
            backendContractSchema,
            adapter,
            openApiOverlayPath,
            tolerant: openApiReading !== undefined,
        });
    } catch (error) {
        // Le système nomme un fichier par son chemin local. Le rendre relatif.
        if (!error.path?.startsWith(root + sep)) throw error;
        const shown = relative(root, error.path).split(sep).join('/');
        fail(`cannot read ${shown} (${error.code})`);
    }
}

async function planSourcePublication({
    workspaceRoot,
    targetRoot,
    repositoryRoot,
    definitionPath,
    outputPath,
    backendContractSchema,
    adapter,
    openApiOverlayPath,
    tolerant,
}) {
    const overlay = openApiOverlayPath !== undefined;
    const context = await beginCompilationContext({
        workspaceRoot,
        targetRoot,
        repositoryRoot,
    });
    await assertCompilationPaths(context, definitionPath, outputPath);
    const root =
        context?.productRoot ?? (await realpath(resolve(workspaceRoot)));
    const definition = overlay
        ? await overlayInputs(
              context,
              definitionPath,
              openApiOverlayPath,
              outputPath,
              tolerant
          )
        : await readDefinition(root, definitionPath);
    const output = await resolveOutput(root, outputPath);
    const sourceSha256 = structuredDefinitionSha256(definition.content);
    const diagnostics = [];
    const { contract, reading } = compileSource({
        tolerant,
        enriched: definition.document,
        diagnostics,
        adapter,
        content: definition.content,
        snapshotUri: definition.relative,
        snapshotSha256: sourceSha256,
        backendContractSchema,
    });
    if (definition.target)
        checkProjection(contract, definition.target, reading);
    const receipt = {
        ...(overlay ? { overlay: definition.receipt } : {}),
        ...(reading ? { reading } : {}),
    };
    const compilationContext = await bindCompilationContext(context, {
        ...definition.binding,
        kind: 'backend',
        sourcePath: definitionPath,
        sourceContent: definition.content,
        outputPath,
        document: contract,
        schemas: { 'backend-contract': backendContractSchema },
    });
    const snapshotErrors = await verifyBackendContractSnapshots(
        contract,
        root,
        definition.readSnapshot
    );
    if (snapshotErrors.length > 0) fail(snapshotErrors.join('\n'));
    const content = Buffer.from(serializeCanonicalBackendContract(contract));
    const outputSha256 = sha256(content);
    const identity = await documentPlan(
        {
            ...receipt,
            adapter,
            definition: definition.relative,
            source_sha256: sourceSha256,
            output: output.relative,
            output_sha256: outputSha256,
            ...(compilationContext
                ? { compilation_context_sha256: compilationContext.sha256 }
                : {}),
        },
        output,
        fail
    );
    return {
        ...identity,
        ...receipt,
        ...(diagnostics.length ? { diagnostics } : {}),
        ...(compilationContext
            ? { compilation_context: compilationContext }
            : {}),
        adapter,
        definition: definition.relative,
        source_sha256: sourceSha256,
        output: output.relative,
        output_sha256: outputSha256,
        content,
        contract,
    };
}

export async function publishStructuredBackendContract(options) {
    try {
        const plan = reviewedDocumentPlan(
            await planStructuredBackendPublication(options),
            options.planId,
            fail
        );
        return await publishCompilationWithContext(
            options,
            plan,
            planStructuredBackendPublication,
            publishDocument,
            fail
        );
    } catch (error) {
        if (options.adapter === 'runtime-observation' || options.adoptReference)
            rejectObservation(observationDiagnostic(error));
        throw error;
    }
}

export function publicBackendPublicationPlan(plan) {
    return {
        ...publicCompilationContext(plan),
        ...(plan.overlay ? { overlay: plan.overlay } : {}),
        ...(plan.reading ? { reading: plan.reading } : {}),
        ...(plan.basis_reading ? { basis_reading: plan.basis_reading } : {}),
        ...(plan.diagnostics ? { diagnostics: plan.diagnostics } : {}),
        plan_id: plan.plan_id,
        adapter: plan.adapter,
        ...(plan.adopt_reference ? { adopt_reference: true } : {}),
        definition: plan.definition,
        source_sha256: plan.source_sha256,
        output: plan.output,
        output_sha256: plan.output_sha256,
        output_before_sha256: plan.output_before_sha256,
    };
}

// Product-controlled adoption inputs never use readDefinition/readProductFile.
// These caps are selected by the CLI mode before its first definition read.
async function planAdoptedBackendPublication(options) {
    try {
        if (
            options.adapter !== 'structured' ||
            !options.targetRoot ||
            options.privateRoot ||
            options.snapshotId
        )
            rejectObservation('OBS_ARGUMENTS');
        const guarded = await observationIO.context(
            options.targetRoot,
            options.repositoryRoot
        );
        const root = options.targetRoot;
        const limits = new Map();
        const sizes = new Map();
        async function register(path, limit) {
            await observationIO.inputPath(root, path, guarded.marker);
            limits.set(path, Math.min(limits.get(path) ?? limit, limit));
        }
        async function reader(sourceRoot, path) {
            if (sourceRoot !== root || !limits.has(path))
                rejectObservation('OBS_FILE');
            const total = [...sizes.values()].reduce(
                (sum, size) => sum + size,
                0
            );
            const remaining =
                inputBudget().bytes - total + (sizes.get(path) ?? 0);
            const content = await observationIO.boundedFile(
                root,
                path,
                Math.min(limits.get(path), remaining)
            );
            sizes.set(path, content.length);
            return content;
        }
        await register(options.definitionPath, inputBudget().bytes);
        const definitionBytes = await reader(root, options.definitionPath);
        const definition = observationIO.parse(definitionBytes);
        assertReferenceAdoptionDefinition(definition);
        if (
            new Set([
                options.definitionPath,
                definition.basis.snapshot_uri,
                definition.decision.snapshot_uri,
            ]).size !== 3
        )
            rejectObservation('OBS_BINDING');
        await register(definition.basis.snapshot_uri, inputBudget().bytes);
        await register(definition.decision.snapshot_uri, inputBudget().bytes);
        const basisBytes = await reader(root, definition.basis.snapshot_uri);
        const basis = observationIO.parse(basisBytes);
        const decisionBytes = await reader(
            root,
            definition.decision.snapshot_uri
        );
        const decision = observationIO.parse(decisionBytes);
        // A decision is a versioned source document, not an inferred approval.
        // Its exact digest is enforced by the existing input collector below.
        if (
            !decision ||
            typeof decision !== 'object' ||
            Array.isArray(decision) ||
            Object.keys(decision).length === 0
        )
            rejectObservation('OBS_SCHEMA');
        const schema = observationIO.parseSchema(
            await observationIO.boundedFile(
                guarded.toolsRoot,
                'tools/generator-platform/schemas/backend-contract.schema.json',
                inputBudget().bytes
            )
        );
        if (
            serializeCanonicalBackendContract(schema) !==
            serializeCanonicalBackendContract(options.backendContractSchema)
        )
            rejectObservation('OBS_SCHEMA');
        const sourceSha256 = sha256(definitionBytes);
        const contract = compileReferenceBackendAdoption({
            definition,
            basis,
            basisSha256: sha256(basisBytes),
            snapshotUri: options.definitionPath,
            snapshotSha256: sourceSha256,
            backendContractSchema: schema,
        });
        // Une imprécision admise à la lecture ne devient pas une cible en silence.
        const reading = contractReading(basis);
        const reminder = reading ? { basis_reading: reading } : {};
        for (const source of basis.sources)
            await register(source.snapshot_uri, inputBudget().bytes);
        let readError;
        const errors = await verifyBackendContractSnapshots(
            contract,
            root,
            async (absolute) => {
                try {
                    return await reader(
                        root,
                        relative(root, absolute).split(sep).join('/')
                    );
                } catch (error) {
                    readError ??= error;
                    throw error;
                }
            }
        );
        if (readError) throw readError;
        if (errors.length) rejectObservation('OBS_HASH');
        const context = await beginCompilationContext(options);
        if (
            context.toolsRoot !== guarded.toolsRoot ||
            context.markerSha256 !== guarded.markerHash
        )
            rejectObservation('OBS_ROOT');
        await assertCompilationPaths(
            context,
            options.definitionPath,
            options.outputPath
        );
        const output = await resolveOutput(root, options.outputPath);
        const compilationContext = await bindCompilationContext(context, {
            kind: 'backend',
            sourcePath: options.definitionPath,
            sourceContent: definitionBytes,
            outputPath: options.outputPath,
            document: contract,
            schemas: { 'backend-contract': schema },
            inputReader: reader,
            additionalInputs: [definition.basis, definition.decision],
        });
        const content = Buffer.from(
            serializeCanonicalBackendContract(contract)
        );
        const outputSha256 = sha256(content);
        const identity = await documentPlan(
            {
                ...reminder,
                adapter: 'structured',
                adopt_reference: true,
                definition: options.definitionPath,
                source_sha256: sourceSha256,
                output: output.relative,
                output_sha256: outputSha256,
                compilation_context_sha256: compilationContext.sha256,
            },
            output,
            fail
        );
        return {
            ...identity,
            ...reminder,
            compilation_context: compilationContext,
            adapter: 'structured',
            adopt_reference: true,
            definition: options.definitionPath,
            source_sha256: sourceSha256,
            output: output.relative,
            output_sha256: outputSha256,
            content,
            contract,
        };
    } catch (error) {
        rejectObservation(observationDiagnostic(error));
    }
}

// Each source capsule uses the existing single-document publication protocol.
// The backend plan is consumable only after all exact capsules exist. No
// directory transaction, network proof or target status promotion is implied.
async function planObservedBackendPublication(options) {
    try {
        if (!options.targetRoot || !options.privateRoot)
            rejectObservation('OBS_ROOT');
        const input = options.snapshotId
            ? await loadObservedBackendInputs(options)
            : await compileRuntimeObservationBackend(options);
        const context = await beginCompilationContext(options);
        if (sha256(context.toolsRoot) !== input.toolsRootHash)
            rejectObservation('OBS_ROOT');
        await assertCompilationPaths(
            context,
            options.definitionPath,
            options.outputPath
        );
        const root = context.productRoot;
        const output = await resolveOutput(root, options.outputPath);
        let content;
        let document;
        if (options.snapshotId) {
            const snapshot = input.snapshots.find(
                (entry) => entry.id === options.snapshotId
            );
            if (!snapshot || snapshot.path !== output.relative)
                rejectObservation('OBS_BINDING');
            content = snapshot.content;
            document = { sources: [] };
            for (const other of input.snapshots) {
                if (other.id === options.snapshotId) continue;
                try {
                    await lstat(resolve(root, other.path));
                } catch (error) {
                    if (error.code === 'ENOENT') continue;
                    throw error;
                }
                const bytes = await observationIO.boundedFile(
                    root,
                    other.path,
                    inputBudget().bytes
                );
                if (sha256(bytes) !== other.sha256)
                    rejectObservation('OBS_HASH');
                document.sources.push({
                    snapshot_uri: other.path,
                    sha256: other.sha256,
                });
            }
        } else {
            document = input.contract;
            const errors = await verifyBackendContractSnapshots(
                document,
                root,
                (absolute) =>
                    observationIO.boundedFile(
                        root,
                        relative(root, absolute).split(sep).join('/'),
                        inputBudget().bytes
                    )
            );
            if (errors.length) rejectObservation('OBS_HASH');
            content = Buffer.from(serializeCanonicalBackendContract(document));
        }
        const compilationContext = await bindCompilationContext(context, {
            kind: 'backend',
            sourcePath: options.definitionPath,
            sourceContent: input.definitionBytes,
            outputPath: options.outputPath,
            document,
            schemas: { 'backend-contract': options.backendContractSchema },
            inputReader: (sourceRoot, path) =>
                observationIO.boundedFile(
                    sourceRoot,
                    path,
                    inputBudget().bytes
                ),
            privateDigest: input.privateDigest,
        });
        const outputSha256 = sha256(content);
        const sourceSha256 = sha256(input.definitionBytes);
        const identity = await documentPlan(
            {
                adapter: options.adapter,
                snapshot_id: options.snapshotId ?? null,
                definition: options.definitionPath,
                source_sha256: sourceSha256,
                output: output.relative,
                output_sha256: outputSha256,
                compilation_context_sha256: compilationContext.sha256,
            },
            output,
            fail
        );
        return {
            ...identity,
            compilation_context: compilationContext,
            adapter: options.adapter,
            definition: options.definitionPath,
            source_sha256: sourceSha256,
            output: output.relative,
            output_sha256: outputSha256,
            content,
            contract: input.contract,
        };
    } catch (error) {
        rejectObservation(observationDiagnostic(error));
    }
}
