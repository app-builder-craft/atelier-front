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
async function reviewedCli(name, args, apply, expected) {
    const script = join(TOOLS_ROOT, 'tools', name + '.mjs');
    const call = async (flags) => {
        const { stdout } = await execute(
            process.execPath,
            [script, ...args, ...flags],
            { cwd: TOOLS_ROOT, maxBuffer: 64 * 1024 ** 2 }
        );
        return JSON.parse(stdout);
    };
    const review = await call(['--dry-run']);
    assert.match(review.plan_id, /^[a-f0-9]{64}$/);
    assert.equal(review.plan_id, expected);
    return call([apply, review.plan_id]);
}

export async function createNativeProduct(session, profile, variant, document) {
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
        workspace.plan_id
    );
    assert.equal(prepared.status, 'prepared');
    await installRealPackages(session, workspace);
    const product = await compileProjection(root, document);
    const shell = await bindProduct(root, profile, product);
    const start = performance.now();
    const plan = await planExternalApplicationShell(shell);
    const elapsed = Math.round(performance.now() - start);
    const result = await reviewedCli(
        'create-app',
        createAppArguments(shell),
        '--expect-plan',
        plan.plan_id
    );
    assert.equal(result.status, 'created');
    await verifyPlanTrees(plan);
    return { plan, product, shell, elapsed };
}
