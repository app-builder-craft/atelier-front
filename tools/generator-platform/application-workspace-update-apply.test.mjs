import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { computeOwnershipSeal } from './core/application-ownership.mjs';
import {
    planApplicationUpdate,
    renderWorkspaceFiles,
} from './core/application-update.mjs';
import {
    publishApplicationUpdate,
    recoverApplicationUpdate,
} from './core/application-update-transaction.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { planProductPrefixRename } from './core/product-prefix-rename.mjs';
import { publishProductPrefixRename } from './core/product-prefix-rename-transaction.mjs';
import { snapshotTree } from './test-support/external-application-fixture.mjs';
import {
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';

const workspacePath = SIGNATURE_FILES.workspaceManifest;
const oldPath = '.prettierignore';
const addedPath = 'controls/nouveaux/check.mjs';
const quiet = { run: () => undefined };

async function upgrade(workspace, toolchain) {
    const files = await renderWorkspaceFiles(workspace, toolchain);
    files['controls/nouveaux/check.mjs'] = 'export {};\n';
    files['nx.json'] += '\n';
    delete files['.prettierignore'];
    return files;
}

async function upgradeToolchain(root, profiles) {
    const { sourceToolchain } = await import(TOOLCHAIN);
    return { ...(await sourceToolchain(root, profiles)), configVersion: 2 };
}

const TOOLCHAIN = new URL(
    './core/application-workspace-toolchain.mjs',
    import.meta.url
).href;
const dependencies = {
    run() {
        assert.fail('un plan d’espace a lancé un contrôle natif');
    },
    sourceToolchain: upgradeToolchain,
    renderWorkspace: upgrade,
};
const planUpdate = (product) =>
    planApplicationUpdate(product.base, {}, dependencies);
const reviewed = (product, plan) => ({
    ...product.base,
    expectedPlanId: plan.plan_id,
});

function killedAt(product, plan, phase) {
    const transaction = new URL(
        './core/application-update-transaction.mjs',
        import.meta.url
    ).href;
    const planning = new URL('./core/application-update.mjs', import.meta.url)
        .href;
    const program = `
import { publishApplicationUpdate } from ${JSON.stringify(transaction)};
import { renderWorkspaceFiles } from ${JSON.stringify(planning)};
const upgrade = ${upgrade.toString()};
const TOOLCHAIN = ${JSON.stringify(TOOLCHAIN)};
await publishApplicationUpdate(JSON.parse(process.argv[1]), {
  renderWorkspace: upgrade,
  sourceToolchain: ${upgradeToolchain.toString()},
  phase(name) { if (name === process.argv[2]) process.kill(process.pid, 'SIGKILL'); },
});
`;
    const child = spawnSync(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            program,
            JSON.stringify(reviewed(product, plan)),
            phase,
        ],
        { encoding: 'utf8', timeout: 120_000 }
    );
    assert.equal(child.signal, 'SIGKILL', child.stderr);
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`application d’espace ${profile} : entrées, interface libre, reprise à chaque échange`, async (t) => {
        const product = await sessionApp(t, 'observatory', undefined, profile);
        const initial = await readManifest(product);
        const plan = await planUpdate(product);
        const source = join(product.root, product.input.designPath);
        const original = await readFile(source);
        await writeFile(source, Buffer.concat([original, Buffer.from('\n')]));
        const stale = await snapshotTree(product.root);
        await assert.rejects(
            publishApplicationUpdate(reviewed(product, plan), dependencies),
            /reviewed update plan is stale/
        );
        assert.deepEqual(await snapshotTree(product.root), stale);
        await writeFile(source, original);
        const touched = [];
        await assert.rejects(
            publishApplicationUpdate(reviewed(product, plan), {
                ...dependencies,
                async phase(name) {
                    touched.push(name);
                    if (name === 'candidate-staged')
                        await writeFile(
                            source,
                            Buffer.concat([original, Buffer.from('\n')])
                        );
                },
            }),
            /update inputs changed/
        );
        assert.deepEqual(touched, ['candidate-staged']);
        assert.deepEqual(await snapshotTree(product.root), stale);
        await writeFile(source, original);

        const free = join(
            product.root,
            'libs',
            product.shell.appName + '-interface',
            'src',
            'local.ts'
        );
        await symlink('inexistant', free);
        assert.equal((await planUpdate(product)).plan_id, plan.plan_id);
        const before = await snapshotTree(product.root);
        const exchanges = [
            workspacePath,
            oldPath,
            product.manifestPath,
            addedPath,
            'bun.lock',
            'nx.json',
        ];
        for (const phase of [
            'candidate-staged',
            'directory-created:controls',
            'directory-created:controls/nouveaux',
            ...exchanges
                .filter((path) => path !== oldPath)
                .map((path) => 'file-written:' + path),
            ...exchanges.map((path) => 'file-swapped:' + path),
            'published',
            'verified',
        ]) {
            killedAt(product, plan, phase);
            await assert.rejects(
                planUpdate(product),
                /recover:application-update/
            );
            assert.deepEqual(await recoverApplicationUpdate(product.base), {
                recovered: true,
                direction: phase === 'verified' ? 'forward' : 'back',
            });
            if (phase !== 'verified')
                assert.deepEqual(
                    await snapshotTree(product.root),
                    before,
                    phase
                );
        }
        const after = await snapshotTree(product.root);
        const paths = new Map(before.map(([path, ...state]) => [path, state]));
        const changed = after
            .filter(
                ([path, ...state]) =>
                    state[0] !== 'directory' &&
                    JSON.stringify(paths.get(path)) !== JSON.stringify(state)
            )
            .map(([path]) => path);
        assert.deepEqual(
            changed.sort(),
            exchanges.filter((path) => path !== oldPath).sort()
        );
        await assert.rejects(readFile(join(product.root, oldPath)), {
            code: 'ENOENT',
        });
        assert.deepEqual(
            after.find(([path]) => path.endsWith('/local.ts')),
            before.find(([path]) => path.endsWith('/local.ts'))
        );
        await unlink(free);
        const manifest = await readManifest(product);
        assert.deepEqual(manifest.generated_files, initial.generated_files);
        assert.deepEqual(
            manifest.ownership.publications.slice(0, -1),
            initial.ownership.publications
        );
        assert.equal(manifest.ownership.workspace_id, plan.workspace_id.after);
        assert.equal(
            manifest.ownership.publications.at(-1).plan_id,
            plan.plan_id
        );
        await assert.rejects(
            planApplicationUpdate(product.base, {}, dependencies),
            /update without change/
        );
    });
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`espace ${profile} : renommage avant et après, puis réécriture d’un ancien enregistrement refusée`, async (t) => {
        const product = await sessionApp(t, 'observatory', undefined, profile);
        const rename = async (to) => {
            const options = { ...product.base, to };
            const preview = await planProductPrefixRename(options);
            await publishProductPrefixRename(
                { ...options, expectedPlanId: preview.plan_id },
                quiet
            );
        };
        await rename('vx');
        const old = await readManifest(product);
        const plan = await planUpdate(product);
        await publishApplicationUpdate(reviewed(product, plan), dependencies);
        assert.deepEqual(
            (await readManifest(product)).ownership.publications[0],
            old.ownership.publications[0]
        );
        await rename('vt');
        const next = await readManifest(product);
        assert.equal(next.ownership.publications.length, 3);
        assert.equal(
            next.ownership.publications[2].workspace_id_before,
            plan.workspace_id.after
        );
        const valid = await readFile(join(product.root, product.manifestPath));
        next.ownership.publications[0].plan_id = '0'.repeat(64);
        next.ownership.seal_sha256 = computeOwnershipSeal(next);
        await writeFile(
            join(product.root, product.manifestPath),
            JSON.stringify(next)
        );
        await assert.rejects(
            planUpdate(product),
            /workspace record breaks the history chain/
        );
        await writeFile(join(product.root, product.manifestPath), valid);
        await assert.rejects(
            planApplicationUpdate(product.base, {}, dependencies),
            /update without change/
        );
    });
}
