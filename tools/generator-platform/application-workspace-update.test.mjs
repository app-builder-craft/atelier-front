import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
    planApplicationUpdate,
    publicApplicationUpdatePlan,
    renderWorkspaceFiles,
} from './core/application-update.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { snapshotTree } from './test-support/external-application-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';

const added = '.atelier/support/new-control.mjs';
const replaced = 'nx.json';
const removed = '.prettierignore';

const newWorkspace = {
    async renderWorkspace(workspace, toolchain) {
        const files = await renderWorkspaceFiles(workspace, toolchain);
        files[added] = 'export {};\n';
        files[replaced] += '\n';
        delete files[removed];
        return files;
    },
    renderShell() {
        assert.fail('un plan d’espace a rendu une application');
    },
};

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`espace ${profile} : outils seuls, ajout, remplacement et retrait`, async (t) => {
        const product = await sessionApp(t, 'observatory', undefined, profile);
        const before = await snapshotTree(product.root);
        const plan = await planApplicationUpdate(
            product.base,
            {},
            newWorkspace
        );
        const shown = publicApplicationUpdatePlan(plan);
        assert.equal(shown.kind, 'workspace');
        assert.deepEqual(shown.files, [
            { path: added, change: 'added' },
            { path: removed, change: 'removed' },
            { path: replaced, change: 'replaced' },
        ]);
        assert.equal(shown.workspace_id.before, product.workspaceId);
        assert.notEqual(shown.workspace_id.after, product.workspaceId);
        assert.deepEqual(shown.apps, [product.shell.appName]);
        assert.deepEqual(shown.versions, []);
        assert.equal(shown.lock.before, shown.lock.after);
        assert.deepEqual(await snapshotTree(product.root), before);
    });

    test(`espace ${profile} : intégrité nommée avant écriture`, async (t) => {
        const product = await sessionApp(t, 'observatory', undefined, profile);
        for (const [path, message] of [
            [replaced, /workspace ownership drift.*nx\.json/],
            ['bun.lock', /typescript : l’atelier exige .*bun\.lock/],
            [added, /unowned workspace file.*new-control\.mjs/],
        ]) {
            const absolute = join(product.root, path);
            const original = await readFile(absolute).catch((error) => {
                if (error.code !== 'ENOENT') throw error;
                return null;
            });
            await writeFile(
                absolute,
                original === null
                    ? 'étranger\n'
                    : path === 'bun.lock'
                      ? original
                            .toString()
                            .replace(
                                /("typescript":\s*\[\s*"typescript@)[^"]+/,
                                (_match, prefix) => prefix + '0.0.0'
                            )
                      : Buffer.concat([original, Buffer.from('\n')])
            );
            const before = await snapshotTree(product.root);
            await assert.rejects(
                planApplicationUpdate(product.base, {}, newWorkspace),
                message
            );
            assert.deepEqual(await snapshotTree(product.root), before);
            if (original === null) {
                const { unlink } = await import('node:fs/promises');
                await unlink(absolute);
            } else await writeFile(absolute, original);
        }
    });
}

test('espace : versions avant et après et empreinte du verrou', async (t) => {
    const product = await sessionApp(t, 'observatory');
    const manifest = JSON.parse(
        await readFile(
            join(product.root, SIGNATURE_FILES.workspaceManifest),
            'utf8'
        )
    );
    const name = 'typescript';
    const before = manifest.packages[name].version;
    const planWithVersion = async (after) =>
        publicApplicationUpdatePlan(
            await planApplicationUpdate(
                product.base,
                {},
                {
                    ...newWorkspace,
                    async sourceToolchain(root, profiles) {
                        const { sourceToolchain } =
                            await import('./core/application-workspace-toolchain.mjs');
                        const toolchain = await sourceToolchain(root, profiles);
                        toolchain.packages[name].version = after;
                        toolchain.records[name][0] = `${name}@${after}`;
                        return toolchain;
                    },
                }
            )
        );
    const after = '98.2.1';
    const shown = await planWithVersion(after);
    assert.deepEqual(shown.versions, [{ package: name, before, after }]);
    assert.notEqual(shown.lock.before, shown.lock.after);
    assert.deepEqual(shown.downgrades, []);
    const lower = await planWithVersion('0.0.1');
    assert.deepEqual(lower.downgrades, [
        { package: name, before, after: '0.0.1' },
    ]);
});
