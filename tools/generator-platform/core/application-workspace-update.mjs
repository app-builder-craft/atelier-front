import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    checkDependencies,
    groups,
    openDependencies,
} from '../product-support/dependencies.mjs';
import { resolve } from 'node:path';
import semver from 'semver';

import { appManifestPath } from '../renderers/external-product-layout.mjs';
import {
    ownedAppNames,
    workspaceOwnershipDrift,
} from './application-workspace-root.mjs';
import { workspaceId } from './application-workspace.mjs';
import { checkOpenProductLock } from './product-lock-closure.mjs';
import {
    lockDocument,
    projectProductLock,
} from './application-workspace-toolchain.mjs';
import { SIGNATURE_FILES } from './atelier-signature.mjs';
import { canonicalizeGeneratedFiles } from './canonicalize-generated.mjs';
import {
    assertPhysicalPath,
    externalFailure,
    fileArtifacts,
    pathExists,
    PRODUCT_SPACES,
    readProductFile,
    RUNTIME_ROOTS,
    safeRelativePath,
} from './external-application-paths.mjs';
import { sha256, stableStringify } from './generation-manifest.mjs';
import { inputBudget } from './input-budget-options.mjs';

const MARKER = SIGNATURE_FILES.workspaceManifest;
const LOCK = 'bun.lock';

export function isWorkspaceOutput(path) {
    safeRelativePath(path);
    return ![...PRODUCT_SPACES, ...RUNTIME_ROOTS, 'descriptions'].includes(
        path.split('/')[0]
    );
}

export function checkWorkspaceLock(workspace) {
    const bytes = workspace.files[LOCK];
    // Les anciens espaces scellent la fermeture des paquets et leur
    // package.json. Le verrou de préparation avait une forme unique.
    if (
        openDependencies(workspace.manifest) ||
        workspace.manifest.files.some(({ path }) => path === LOCK)
    )
        return lockDocument(bytes);
    try {
        const lock = lockDocument(bytes);
        const pkg = JSON.parse(workspace.files['package.json']);
        if (
            sha256(stableStringify(lock.packages)) ===
                workspace.manifest.dependency_closure_sha256 &&
            bytes ===
                projectProductLock(pkg, {
                    lockfileVersion: 1,
                    configVersion: 1,
                    records: Object.fromEntries(
                        Object.keys(lock.packages)
                            .sort()
                            .map((key) => [key, lock.packages[key]])
                    ),
                })
        )
            return lock;
    } catch {
        // Le refus garde le nom du fichier, quelle que soit la faute.
    }
    workspaceOwnershipDrift(LOCK);
}

async function changedOutputs(workspace, files) {
    const recorded = new Map(
        workspace.manifest.files.map((entry) => [entry.path, entry])
    );
    const rendered = new Map(
        fileArtifacts(files).map((entry) => [entry.path, entry])
    );
    const paths = [...new Set([...recorded.keys(), ...rendered.keys()])].sort();
    const changes = [];
    for (const path of paths) {
        if (path === LOCK) continue;
        if (path === MARKER || !isWorkspaceOutput(path))
            externalFailure(`workspace output outside its zone: ${path}`);
        const before = recorded.get(path);
        const after = rendered.get(path);
        if (!before) {
            const absolute = resolve(workspace.productRoot, path);
            await assertPhysicalPath(absolute, { missing: true });
            if (await pathExists(absolute))
                externalFailure(`UPDATE_WORKSPACE_PATH_TAKEN ${path}`);
            changes.push({ path, change: 'added' });
        } else if (!after) changes.push({ path, change: 'removed' });
        else if (before.sha256 !== after.sha256 || before.bytes !== after.bytes)
            changes.push({ path, change: 'replaced' });
    }
    return changes;
}

function versionChanges(before, after) {
    const version = (record) =>
        record?.[0].slice(record[0].lastIndexOf('@') + 1) ?? null;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .sort()
        .map((name) => ({
            package: name,
            before: version(before[name]),
            after: version(after[name]),
        }))
        .filter((entry) => entry.before !== entry.after);
}

async function refreshLock(workspace, manifest, toolchain, owned) {
    const root = await mkdtemp(join(tmpdir(), 'mise-a-jour-web-'));
    try {
        await writeFile(join(root, 'package.json'), manifest);
        const sealChanged =
            toolchain.dependencyClosureSha256 !==
            workspace.manifest.dependency_closure_sha256;
        await writeFile(
            join(root, LOCK),
            sealChanged ? owned[LOCK] : workspace.files[LOCK]
        );
        execFileSync(
            'bun',
            ['install', '--lockfile-only', '--ignore-scripts'],
            { cwd: root, stdio: 'pipe', timeout: 120000 }
        );
        const { lock, pkg } = checkDependencies(root, {
            packages: toolchain.packages,
            overrides: toolchain.overrides,
            files: fileArtifacts(owned),
        });
        const workshop = new Set(
            Object.values(toolchain.records).map(([identity]) => identity)
        );
        for (const [identity, , metadata] of Object.values(lock.packages)) {
            if (workshop.has(identity)) continue;
            for (const [peer, range] of Object.entries(
                metadata.peerDependencies ?? {}
            )) {
                if (
                    /^(react|react-dom|@angular\/[^/]+)$/.test(peer) &&
                    pkg.dependencies[peer] &&
                    !semver.satisfies(pkg.dependencies[peer], range)
                )
                    externalFailure(
                        `${identity} exige ${peer}@${range}, atelier : ${pkg.dependencies[peer]}`
                    );
            }
        }
        return await readFile(join(root, LOCK), 'utf8');
    } catch (error) {
        externalFailure(
            'Mise à jour des dépendances du produit refusée : ' +
                (error.stderr?.toString().trim() || error.message)
        );
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}

export async function planWorkspaceEvolution(
    workspace,
    files,
    toolchain,
    destination
) {
    const previous = checkWorkspaceLock(workspace);
    const changes = await changedOutputs(workspace, files);
    let lockText = projectProductLock(
        JSON.parse(files['package.json']),
        toolchain
    );
    const owned = { ...files, [LOCK]: lockText };
    let extra;
    if (openDependencies(workspace.manifest)) {
        const dependencies = checkDependencies(
            workspace.productRoot,
            workspace.manifest
        );
        const { pkg } = dependencies;
        extra = dependencies.extra;
        const next = JSON.parse(files['package.json']);
        for (const group of groups)
            for (const [name, version] of Object.entries(pkg[group] ?? {})) {
                if (!extra.has(name)) continue;
                if (Object.hasOwn(toolchain.packages, name))
                    externalFailure(
                        `${name} : désormais scellé par l’atelier à ${toolchain.packages[name].version}. Retirez ce paquet ajouté avant update-app`
                    );
                next[group][name] = version;
            }
        if (extra.size) {
            files = {
                ...files,
                'package.json': changes.some(
                    ({ path }) => path === 'package.json'
                )
                    ? JSON.stringify(next, null, 2) + '\n'
                    : workspace.files['package.json'],
            };
            lockText = workspace.files[LOCK];
            if (
                files['package.json'] !== workspace.files['package.json'] ||
                toolchain.dependencyClosureSha256 !==
                    workspace.manifest.dependency_closure_sha256
            )
                lockText = await refreshLock(
                    workspace,
                    files['package.json'],
                    toolchain,
                    owned
                );
        }
    }
    const lock = {
        before: sha256(workspace.files[LOCK]),
        after: sha256(lockText),
    };
    const { workspace_id: before, ...oldFields } = workspace.manifest;
    const fields = {
        ...oldFields,
        github_repository: destination.githubRepository,
        review_owner: destination.reviewOwner,
        packages: toolchain.packages,
        overrides: toolchain.overrides,
        dependency_deviations: toolchain.dependencyDeviations,
        dependency_closure_sha256: toolchain.dependencyClosureSha256,
    };
    if (
        !changes.length &&
        lock.before === lock.after &&
        workspaceId(fields) === before
    )
        return null;
    if (extra?.size)
        checkOpenProductLock(
            lockDocument(lockText),
            extra,
            fields,
            toolchain.records
        );
    fields.files = fileArtifacts(owned);
    const after = workspaceId(fields);
    const manifest = { ...fields, workspace_id: after };
    const marker = (
        await canonicalizeGeneratedFiles({
            [MARKER]: JSON.stringify(manifest, null, 2) + '\n',
        })
    )[MARKER];
    const apps = [];
    for (const name of await ownedAppNames(workspace.productRoot)) {
        const path = appManifestPath(name);
        const bytes = await readProductFile(workspace.productRoot, path);
        apps.push({ name, path, before: bytes });
    }
    if (!apps.length) externalFailure('update requires at least one app');
    const binding = {
        kind: 'workspace',
        workspace_plan_id: workspace.plan_id,
        workspace_id_after: after,
        marker_sha256: sha256(marker),
        apps: apps.map(({ name, before: bytes }) => ({
            name,
            sha256: sha256(bytes),
        })),
        sources: workspace.sources_binding,
        input_budget: inputBudget(),
    };
    const versions = versionChanges(
        previous.packages,
        lockDocument(lockText).packages
    );
    const downgrades = versions.filter(
        ({ package: name, before, after }) =>
            Object.hasOwn(workspace.manifest.packages, name) &&
            Object.hasOwn(toolchain.packages, name) &&
            semver.lt(after, before)
    );
    return {
        kind: 'workspace',
        plan_id: sha256(stableStringify(binding)),
        productRoot: workspace.productRoot,
        toolsRoot: workspace.toolsRoot,
        workspace,
        apps,
        changes,
        versions,
        downgrades,
        lock,
        destination: Object.fromEntries(
            ['github_repository', 'review_owner']
                .filter((key) => fields[key] !== oldFields[key])
                .map((key) => [
                    key,
                    { before: oldFields[key], after: fields[key] },
                ])
        ),
        workspace_id: { before, after },
        files: { ...files, [MARKER]: marker, [LOCK]: lockText },
    };
}

export function publicWorkspaceEvolution(plan) {
    return {
        schema_version: '1.0.0',
        kind: plan.kind,
        plan_id: plan.plan_id,
        files: plan.changes,
        versions: plan.versions,
        downgrades: plan.downgrades,
        lock: plan.lock,
        ...(Object.keys(plan.destination).length
            ? { destination: plan.destination }
            : {}),
        workspace_id: plan.workspace_id,
        apps: plan.apps.map(({ name }) => name),
    };
}
