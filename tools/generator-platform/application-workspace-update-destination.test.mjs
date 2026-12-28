import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import {
    snapshotTree,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import {
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`destination GitHub sous plan sur ${profile}`, async (t) => {
        const product = await sessionApp(t, 'observatory', undefined, profile);
        const read = async (path) =>
            JSON.parse(await readFile(join(product.root, path)));
        const workspace = () => read(SIGNATURE_FILES.workspaceManifest);
        const cli = (...args) =>
            spawnSync(
                process.execPath,
                [
                    join(TOOLS_ROOT, 'tools/update-app.mjs'),
                    '--target-root',
                    product.root,
                    ...args,
                ],
                { encoding: 'utf8', timeout: 120_000 }
            );
        const modules = join(product.root, 'node_modules');
        const parked = join(product.parent, 'installation');
        if (profile === 'react-spa') await rename(modules, parked);
        const previous = await workspace();
        const oldTree = await snapshotTree(product.root);
        const same = cli(
            '--dry-run',
            '--github-repository',
            previous.github_repository
        );
        assert.equal(same.status, 1);
        assert.match(same.stderr, /UPDATE_DESTINATION_REQUIRES_WORKSPACE_PLAN/);

        const repository = 'fixture-laboratory/Second-Product';
        const owner = 'fixture-maintainer';
        const repoOption = ['--github-repository', repository];
        const reviewOption = ['--review-owner', owner];
        const ownerOnly = cli('--dry-run', ...reviewOption);
        assert.equal(ownerOnly.status, 0, ownerOnly.stderr);
        const ownerPlan = JSON.parse(ownerOnly.stdout);
        assert.equal(ownerPlan.lock.before, ownerPlan.lock.after);
        assert.deepEqual(ownerPlan.destination, {
            review_owner: { before: previous.review_owner, after: owner },
        });

        const flags =
            profile === 'angular-pwa'
                ? repoOption
                : [...repoOption, ...reviewOption];
        const dryRun = cli('--dry-run', ...flags);
        assert.equal(dryRun.status, 0, dryRun.stderr);
        const plan = JSON.parse(dryRun.stdout);
        assert.equal(plan.kind, 'workspace');
        assert.deepEqual(plan.destination.github_repository, {
            before: previous.github_repository,
            after: repository,
        });
        assert.notEqual(plan.lock.after, plan.lock.before);
        assert.deepEqual(await snapshotTree(product.root), oldTree);

        const stale = cli('--expect-plan', plan.plan_id, ...reviewOption);
        assert.equal(stale.status, 1);
        assert.match(stale.stderr, /reviewed update plan is stale/);
        assert.deepEqual(await snapshotTree(product.root), oldTree);

        const applied = cli('--expect-plan', plan.plan_id, ...flags);
        assert.equal(applied.status, 0, applied.stderr);
        assert.match(
            applied.stderr,
            /bun install --frozen-lockfile --ignore-scripts/
        );
        assert.equal(
            JSON.parse(applied.stdout).workspace_id,
            plan.workspace_id.after
        );
        const current = await workspace();
        assert.equal(current.github_repository, repository);
        assert.equal(
            current.review_owner,
            profile === 'angular-pwa' ? previous.review_owner : owner
        );
        assert.deepEqual(current.identity, previous.identity);
        const pkg = await read('package.json');
        assert.equal(pkg.name, '@fixture-laboratory/second-product');
        assert.equal((await read('bun.lock')).workspaces[''].name, pkg.name);
        assert.equal(
            (await readManifest(product)).ownership.workspace_id,
            current.workspace_id
        );
        const replay = cli('--expect-plan', plan.plan_id, ...flags);
        assert.equal(replay.status, 0, replay.stderr);
        assert.equal(JSON.parse(replay.stdout).replayed, true);
        if (profile === 'react-spa') await rename(parked, modules);
        const next = cli('--dry-run');
        assert.equal(next.status, 1);
        assert.match(next.stderr, /update without change/);
    });
}
