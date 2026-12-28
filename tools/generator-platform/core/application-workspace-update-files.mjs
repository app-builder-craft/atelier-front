import { posix } from 'node:path';

import { appManifestPath } from '../renderers/external-product-layout.mjs';
import { workspaceReboundManifest } from './application-ownership.mjs';
import { readOwnedWorkspace } from './application-workspace.mjs';
import { isWorkspaceOutput } from './application-workspace-update.mjs';
import { SIGNATURE_FILES } from './atelier-signature.mjs';
import { canonicalizeGeneratedFiles } from './canonicalize-generated.mjs';
import { externalFailure } from './external-application-paths.mjs';
import { sha256, stableStringify } from './generation-manifest.mjs';
import { validFilesOperation } from './product-files-operation.mjs';

const MARKER = SIGNATURE_FILES.workspaceManifest;
const LOCK = 'bun.lock';

export async function workspaceUpdateFiles(plan) {
    const removed = new Set();
    const retained = [
        ...Object.keys(plan.files),
        ...plan.workspace.sources_binding.map(({ path }) => path),
    ];
    const files = {};
    for (const { path, change } of plan.changes) {
        files[path] = change === 'removed' ? null : plan.files[path];
        if (change === 'removed')
            for (
                let dir = posix.dirname(path);
                dir !== '.';
                dir = posix.dirname(dir)
            )
                if (!retained.some((entry) => entry.startsWith(dir + '/')))
                    removed.add(dir);
    }
    if (plan.lock.before !== plan.lock.after) files[LOCK] = plan.files[LOCK];
    files[MARKER] = plan.files[MARKER];
    const manifests = Object.fromEntries(
        plan.apps.map(({ path, before }) => [
            path,
            JSON.stringify(
                workspaceReboundManifest(
                    JSON.parse(before),
                    plan.plan_id,
                    plan.workspace_id
                ),
                null,
                2
            ) + '\n',
        ])
    );
    Object.assign(files, await canonicalizeGeneratedFiles(manifests));
    return { files, removed: [...removed] };
}

export function validWorkspaceUpdateOperation(journal) {
    if (journal.trees.length || journal.operations.length !== 1) return false;
    const [operation] = journal.operations;
    if (!validFilesOperation(operation, (root) => root === '.')) return false;
    const files = new Map(operation.files.map((file) => [file.path, file]));
    if (files.size !== operation.files.length) return false;
    for (const path of [MARKER, ...journal.apps.map(appManifestPath)]) {
        const file = files.get(path);
        if (!file?.before || !file.after) return false;
        files.delete(path);
    }
    return [...files.keys()].every(isWorkspaceOutput);
}

export async function verifyWorkspaceEvolution(plan, options, internal) {
    const workspace = await readOwnedWorkspace(
        { ...options, command: 'update-app' },
        internal
    );
    if (
        workspace.manifest.workspace_id !== plan.workspace_id.after ||
        sha256(workspace.files[LOCK]) !== plan.lock.after ||
        stableStringify(workspace.sources_binding) !==
            stableStringify(plan.workspace.sources_binding)
    )
        externalFailure('workspace update inputs changed');
}
