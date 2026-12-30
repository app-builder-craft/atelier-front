import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
    planApplicationWorkspace,
    planExternalApplicationShell,
} from '../generator-platform/core/application-workspace.mjs';
import {
    workspaceOptions,
    TOOLS_ROOT,
} from '../generator-platform/test-support/external-application-fixture.mjs';
import { createAppArguments } from '../generator-platform/test-support/external-session-fixture.mjs';
import {
    installRealPackages,
    verifyPlanTrees,
} from '../generator-platform/proof-support/external-application-runtime.mjs';
import { bindProduct, compileProjection } from './product.mjs';

const execute = promisify(execFile);
export async function reviewedCli(
    name,
    args,
    apply,
    expected,
    mark,
    invoke = execute
) {
    const workspace = name === 'prepare-application-workspace';
    assert.ok(workspace || name === 'create-app');
    assert.equal(apply, workspace ? '--apply' : '--expect-plan');
    const script = join(TOOLS_ROOT, 'tools', name + '.mjs');
    const call = async (flags) => {
        const { stdout } = await invoke(
            process.execPath,
            [script, ...args, ...flags],
            { cwd: TOOLS_ROOT, maxBuffer: 64 * 1024 ** 2 }
        );
        return JSON.parse(stdout);
    };
    mark(workspace ? 'WORKSPACE_REVIEW' : 'SHELL_REVIEW');
    const review = await call(['--dry-run']);
    mark(workspace ? 'WORKSPACE_COMPARE' : 'SHELL_COMPARE');
    assert.match(review.plan_id, /^[a-f0-9]{64}$/);
    assert.equal(review.plan_id, expected);
    mark(workspace ? 'WORKSPACE_APPLY' : 'SHELL_APPLY');
    const result = await call([apply, review.plan_id]);
    mark(workspace ? 'WORKSPACE_RESULT' : 'SHELL_RESULT');
    assert.equal(result.plan_id, review.plan_id);
    return result;
}

export async function createNativeProduct(
    session,
    profile,
    variant,
    document,
    mark = () => undefined
) {
    mark('WORKSPACE_PLAN');
    const root = join(session.root, variant);
    const options = workspaceOptions(root, [profile]);
    const workspace = await planApplicationWorkspace(options);
    const prepared = await reviewedCli(
        'prepare-application-workspace',
        [
            '--target-root',
            root,
            '--profiles',
            profile,
            '--github-repository',
            options.githubRepository,
            '--review-owner',
            options.reviewOwner,
        ],
        '--apply',
        workspace.plan_id,
        mark
    );
    assert.equal(prepared.status, 'prepared');
    mark('INSTALL');
    await installRealPackages(session, workspace);
    const product = await compileProjection(root, document, mark);
    mark('BIND');
    const shell = await bindProduct(root, profile, product);
    mark('SHELL_PLAN');
    const start = performance.now();
    const plan = await planExternalApplicationShell(shell);
    const elapsed = Math.round(performance.now() - start);
    const result = await reviewedCli(
        'create-app',
        createAppArguments(shell),
        '--expect-plan',
        plan.plan_id,
        (stage) => mark(stage, stage === 'SHELL_APPLY' ? plan : undefined)
    );
    assert.equal(result.status, 'created');
    mark('VERIFY_TREES');
    await verifyPlanTrees(plan);
    return { plan, product, shell, elapsed };
}
