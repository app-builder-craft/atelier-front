import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

import {
    CI_WORKFLOW,
    VERSIONED_ACTIONS as WORKFLOW_SHAPE_ACTIONS,
    ciActionVersions,
} from './runtime-version-workflow.mjs';
export const VERSIONED_ACTIONS = [
    ...WORKFLOW_SHAPE_ACTIONS,
    'actions/cache',
    'actions/upload-artifact',
    'actions/download-artifact',
    'oven-sh/setup-bun',
];

function actionUses(workflow) {
    return Object.values(workflow?.jobs ?? {}).flatMap((job) =>
        (Array.isArray(job?.steps) ? job.steps : [])
            .map((step) => step?.uses)
            .filter((uses) => typeof uses === 'string')
    );
}

export function readCiActionVersions(consumer) {
    const ci = parse(
        readFileSync(
            new URL('../.github/workflows/' + CI_WORKFLOW, import.meta.url),
            'utf8'
        )
    );
    return ciActionVersions(ci, consumer, VERSIONED_ACTIONS);
}

function workflowActionVersionErrors(entries, ci) {
    const { versions, errors } = ciActionVersions(
        ci,
        'des workflows',
        VERSIONED_ACTIONS
    );
    for (const { file, workflow } of entries) {
        for (const uses of new Set(actionUses(workflow))) {
            const action = uses.split('@')[0];
            if (Object.hasOwn(versions, action) && versions[action] !== uses)
                errors.push(
                    `${file} : ${uses}, version de ci.yml attendue : ${versions[action]}`
                );
        }
    }
    return errors;
}

export function workflowActionVersionContentErrors(workflows) {
    const entries = workflows.flatMap(({ file, content }) => {
        try {
            return [{ file, workflow: parse(content) }];
        } catch {
            return []; // Le garde des workflows fournit le diagnostic YAML.
        }
    });
    return workflowActionVersionErrors(
        entries,
        entries.find(({ file }) => file === CI_WORKFLOW)?.workflow
    );
}
