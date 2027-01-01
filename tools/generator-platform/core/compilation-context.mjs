import { lstat } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

import { planCompilationWorkspace } from './application-workspace.mjs';
import { sourcesToBindLines } from './application-sources.mjs';
import {
    assertPhysicalPath,
    assertSourcePath,
    externalApplicationContext,
    readProductFile,
} from './external-application-paths.mjs';
import { SIGNATURE_FILES } from './atelier-signature.mjs';
import { reviewedDocumentPlan } from './document-publication.mjs';
import { sha256, stableStringify } from './generation-manifest.mjs';
import { withProductWriterLocks } from './generation-transaction.mjs';

const MARKER = SIGNATURE_FILES.workspaceManifest;
const COMPILATION_FILES = [
    'tools/compile-backend-contract.mjs',
    'tools/compile-application-design.mjs',
    'tools/generator-platform/core/compilation-context.mjs',
    'tools/generator-platform/core/atelier-signature.mjs',
    'tools/generator-platform/core/structured-backend-publication.mjs',
    'tools/generator-platform/core/application-design-publication.mjs',
    'tools/generator-platform/core/structured-backend-adapter.mjs',
    'tools/generator-platform/core/document-publication.mjs',
    'tools/generator-platform/core/source-document.mjs',
    'tools/generator-platform/adapters/openapi-adapter.mjs',
    'tools/generator-platform/adapters/openapi-reading.mjs',
    'tools/generator-platform/adapters/openapi-tolerant-adapter.mjs',
    'tools/generator-platform/adapters/openapi-tolerant-document.mjs',
    'tools/generator-platform/adapters/openapi-tolerant-schemas.mjs',
    'tools/generator-platform/adapters/postman-adapter.mjs',
    'tools/generator-platform/adapters/runtime-observation-adapter.mjs',
    'tools/generator-platform/adapters/runtime-observation-backend-adapter.mjs',
    'tools/generator-platform/core/runtime-observation-evidence.mjs',
    'tools/generator-platform/core/runtime-observation-backend-inputs.mjs',
    'tools/generator-platform/core/backend-contract.mjs',
    'tools/generator-platform/core/application-design.mjs',
    'tools/generator-platform/core/application-design-session.mjs',
    'tools/generator-platform/core/action-request-result-graph.mjs',
    'tools/generator-platform/validate-ir.mjs',
    'tools/generator-platform/schemas/observation-evidence.schema.json',
];

function fail(message) {
    throw new Error(`external compilation: ${message}`);
}

async function identityChain(path) {
    await assertPhysicalPath(path);
    const identities = [];
    for (let current = resolve(path); ; current = dirname(current)) {
        const metadata = await lstat(current, { bigint: true });
        identities.push({
            path: current,
            device: metadata.dev.toString(),
            inode: metadata.ino.toString(),
        });
        if (current === sep) break;
    }
    return identities.reverse();
}

// Lot 2, commit 3 (V3.2) : la commande AUTRICE de chaque genre compilé ;
// sa classe est lue dans la table des classes (`application-sources.mjs`).
const AUTHOR_COMMANDS = Object.freeze({
    design: 'compile:application-design',
    backend: 'compile:backend-contract',
});

// V3.6 point 1 : un auteur qui laisse le produit périmé imprime une ligne
// `SOURCES_A_LIER` par source à lier, sur la sortie d'erreur (la sortie
// standard du plan reste du JSON), lue dans l'état du produit à la fin de la
// commande, par la MÊME lecture que celle de son plan : l'espace d'un auteur,
// où les voisins documentaires sont admis (CI #48 sur `be7bf4e9` : lu en
// consommateur, un document hors de `descriptions/` faisait échouer la
// commande après son plan).
export async function reportSourcesToBind({
    workspaceRoot,
    targetRoot,
    repositoryRoot,
    kind,
}) {
    const context = await beginCompilationContext({
        workspaceRoot,
        targetRoot,
        repositoryRoot,
    });
    if (!context) return [];
    const workspace = await authorWorkspace(context, kind, []);
    const lines = sourcesToBindLines(workspace.stale_sources);
    for (const line of lines) process.stderr.write(`${line}\n`);
    return lines;
}

// Espace relu par un auteur : documents voisins admis (`planCompilationWorkspace`),
// classe de sa commande (fraîcheur rapportée, intégrité exigée).
function authorWorkspace(context, kind, inputPaths) {
    return planCompilationWorkspace({
        workspaceRoot: context.toolsRoot,
        targetRoot: context.productRoot,
        repositoryRoot: context.repositoryRoot,
        profiles: context.marker.profiles,
        githubRepository: context.marker.github_repository,
        reviewOwner: context.marker.review_owner,
        inputPaths,
        command: AUTHOR_COMMANDS[kind],
    });
}

// Without targetRoot the existing library protocol, hashes and paths are used.
export async function beginCompilationContext({
    workspaceRoot,
    targetRoot,
    repositoryRoot,
}) {
    if (targetRoot === undefined) return undefined;
    const context = await externalApplicationContext({
        workspaceRoot,
        targetRoot,
        repositoryRoot,
    });
    const markerBytes = await readProductFile(context.productRoot, MARKER);
    const marker = JSON.parse(markerBytes.toString('utf8'));
    return {
        ...context,
        marker,
        markerSha256: sha256(markerBytes),
        identities: {
            tools: await identityChain(context.toolsRoot),
            product: await identityChain(context.productRoot),
        },
    };
}

// Lot 2 (V3.1, §V4.6 point 1) : toute référence que lit ou écrit un auteur
// passe le contrôle unique `assertSourcePath` (racines réservées du produit,
// `libs` compris, et chemin physique) ; les fichiers d'espace et le verrou
// restent refusés ici en plus. Un chemin encore absent est admis : sa
// lecture, plus loin, exige le fichier.
async function inputPath(context, path) {
    await assertSourcePath(context.productRoot, path, {
        missing: true,
        label: 'document',
    });
    if (
        (context.marker.files ?? []).some((file) => file.path === path) ||
        path === 'bun.lock'
    )
        fail('document collides with a reserved workspace namespace');
    return path;
}

export async function assertCompilationPaths(context, sourcePath, outputPath) {
    if (!context) return;
    await inputPath(context, sourcePath);
    await inputPath(context, outputPath);
    if (sourcePath === outputPath) fail('output must not replace an input');
}

async function collectInputs(
    context,
    sourcePath,
    sourceContent,
    document,
    kind,
    inputReader,
    additionalInputs
) {
    const hashes = new Map([
        [await inputPath(context, sourcePath), sha256(sourceContent)],
    ]);
    const add = async (reference) => {
        if (reference?.snapshot_uri === undefined) return;
        const path = await inputPath(context, reference.snapshot_uri);
        if (!/^[a-f0-9]{64}$/.test(reference.sha256 ?? ''))
            fail('snapshot digest required');
        if (hashes.has(path) && hashes.get(path) !== reference.sha256)
            fail('conflicting snapshot digests');
        hashes.set(path, reference.sha256);
    };
    for (const source of document.sources ?? []) await add(source);
    for (const reference of additionalInputs) await add(reference);
    if (kind === 'design') {
        for (const reference of document.backend_contracts ?? []) {
            await add(reference);
            const bytes = await inputReader(
                context.productRoot,
                reference.snapshot_uri
            );
            if (sha256(bytes) !== reference.sha256)
                fail('backend snapshot drift');
            const contract = JSON.parse(bytes.toString('utf8'));
            for (const source of contract.sources ?? []) await add(source);
        }
    }
    const inputs = [];
    for (const [path, expected] of [...hashes].sort(([a], [b]) =>
        a.localeCompare(b)
    )) {
        const bytes = await inputReader(context.productRoot, path);
        if (sha256(bytes) !== expected) fail('input snapshot drift');
        inputs.push({
            path,
            sha256: expected,
            bytes: bytes.length,
            identity: await identityChain(resolve(context.productRoot, path)),
        });
    }
    return inputs;
}

export async function bindCompilationContext(
    context,
    {
        kind,
        sourcePath,
        sourceContent,
        outputPath,
        document,
        schemas,
        inputReader = readProductFile,
        privateDigest,
        additionalInputs = [],
    }
) {
    if (!context) return undefined;
    await assertCompilationPaths(context, sourcePath, outputPath);
    const inputs = await collectInputs(
        context,
        sourcePath,
        sourceContent,
        document,
        kind,
        inputReader,
        additionalInputs
    );
    if (inputs.some((input) => input.path === outputPath))
        fail('output must not replace a dependency');
    const outputParent = resolve(context.productRoot, dirname(outputPath));
    await assertPhysicalPath(outputParent);
    if (!(await lstat(outputParent)).isDirectory())
        fail('output parent is not a directory');
    const outputAbsolute = resolve(context.productRoot, outputPath);
    await assertPhysicalPath(outputAbsolute, { missing: true });
    try {
        if (!(await lstat(outputAbsolute)).isFile())
            fail('output is not a regular file');
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    const workspace = await authorWorkspace(context, kind, [
        ...inputs.map((input) => input.path),
        outputPath,
    ]);
    if (sha256(workspace.files[MARKER]) !== context.markerSha256)
        fail('workspace marker changed during planning');
    const code = {};
    for (const path of COMPILATION_FILES)
        code[path] = sha256(await readProductFile(context.toolsRoot, path));
    const schemaHashes = {};
    for (const [name, supplied] of Object.entries(schemas)) {
        const path = `tools/generator-platform/schemas/${name}.schema.json`;
        const bytes = await readProductFile(context.toolsRoot, path);
        if (
            stableStringify(JSON.parse(bytes.toString('utf8'))) !==
            stableStringify(supplied)
        )
            fail('schema argument differs from the workshop schema');
        schemaHashes[path] = sha256(bytes);
    }
    const identities = {
        tools: await identityChain(context.toolsRoot),
        product: await identityChain(context.productRoot),
    };
    if (stableStringify(identities) !== stableStringify(context.identities))
        fail('physical workspace changed during planning');
    const binding = {
        mode: 'external',
        ...(privateDigest ? { private_input_sha256: privateDigest } : {}),
        kind,
        workspace_id: workspace.manifest.workspace_id,
        workspace_plan_id: workspace.plan_id,
        marker_sha256: context.markerSha256,
        identities,
        output_parent_identity: await identityChain(outputParent),
        inputs,
        compiler_sources: code,
        schemas: schemaHashes,
    };
    return {
        ...binding,
        sha256: sha256(stableStringify(binding)),
        // EXT-01 already recognises working locks inside apps. Keeping this
        // control path there avoids adopting arbitrary files as document inputs.
        lock_output: resolve(
            context.productRoot,
            'apps',
            `document-${sha256(outputPath)}`
        ),
        // Racine du produit, hors liaison : verrou de l'écrivain du produit.
        lock_product: context.productRoot,
    };
}

export function publicCompilationContext(plan) {
    const context = plan.compilation_context;
    return context
        ? {
              mode: 'external',
              workspace_id: context.workspace_id,
              context_sha256: context.sha256,
          }
        : { mode: 'workshop' };
}

export async function publishCompilationWithContext(
    options,
    plan,
    replan,
    publish,
    failPlan
) {
    if (!plan.compilation_context) return publish(plan, failPlan);
    return withProductWriterLocks(
        plan.compilation_context.lock_product,
        [plan.compilation_context.lock_output],
        async () => {
            // Lot 2, commit 6a (L-21) : le plan relu est retrouvé sur l'état
            // observé SOUS verrou (`reviewedDocumentPlan`) ; après la
            // publication, la sortie a changé par construction, et seule
            // l'identité du plan hors état de sortie (`creation_plan_id`)
            // doit être restée la même.
            const current = await replan(options);
            if (current.creation_plan_id !== plan.creation_plan_id)
                fail('reviewed plan changed under lock');
            const reviewed = reviewedDocumentPlan(current, options.planId, () =>
                fail('reviewed plan changed under lock')
            );
            const result = await publish(reviewed, failPlan);
            const after = await replan(options);
            if (
                current.overlay &&
                after.output_before_sha256 !== current.output_sha256
            )
                fail('overlay output changed during publication');
            if (after.creation_plan_id !== current.creation_plan_id)
                fail(
                    'context changed during publication; inspect the preserved output'
                );
            return result;
        }
    );
}
