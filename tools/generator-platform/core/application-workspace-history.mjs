import { externalFailure } from './external-application-paths.mjs';
import { sha256, stableStringify } from './generation-manifest.mjs';
import { exactKeys } from './product-transaction.mjs';

const HEX = /^[a-f0-9]{64}$/;
export const WORKSPACE_UPDATE_TOOL = 'update-application-workspace';
export const WORKSPACE_OWNERSHIP_VERSION = '1.3.0';

const historyDigest = (records) => sha256(stableStringify(records));

export function workspaceRecord(planId, ids, previous) {
    return {
        plan_id: planId,
        tool: WORKSPACE_UPDATE_TOOL,
        workspace_id_before: ids.before,
        workspace_id_after: ids.after,
        history_before_sha256: historyDigest(previous),
        files: [],
    };
}

export function assertWorkspaceRecord(record) {
    if (
        !exactKeys(record, [
            'plan_id',
            'tool',
            'workspace_id_before',
            'workspace_id_after',
            'history_before_sha256',
            'files',
        ]) ||
        ![
            record.plan_id,
            record.workspace_id_before,
            record.workspace_id_after,
            record.history_before_sha256,
        ].every((id) => typeof id === 'string' && HEX.test(id)) ||
        record.workspace_id_before === record.workspace_id_after ||
        !Array.isArray(record.files) ||
        record.files.length !== 0
    )
        externalFailure('workspace record is invalid');
}

export function verifyWorkspaceHistory(records, workspaceId, renameTool) {
    let current;
    for (const [index, record] of records.entries()) {
        if (record.tool === WORKSPACE_UPDATE_TOOL) {
            if (
                historyDigest(records.slice(0, index)) !==
                record.history_before_sha256
            )
                externalFailure('workspace record breaks the history chain');
        } else if (record.tool !== renameTool) continue;
        // Les anciens renommages n'inscrivaient que leur point de départ.
        if (
            current !== undefined &&
            (record.workspace_id_before !== current ||
                record.workspace_id_after === undefined)
        )
            externalFailure('workspace record breaks the workspace chain');
        current = record.workspace_id_after;
    }
    if (current !== undefined && current !== workspaceId)
        externalFailure('workspace record breaks the workspace chain');
}
