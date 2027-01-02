import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { join } from 'node:path';
import { planApplicationUpdate } from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import {
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';
import { addRefresh } from './test-support/session-refresh-fixture.mjs';

for (const [profile, domain] of [
    ['angular-pwa', 'observatory'],
    ['react-spa', 'equipment-hire'],
]) {
    test('update-app livre la relecture en ' + profile, async (t) => {
        const product = await sessionApp(t, domain, undefined, profile);
        const before = await readManifest(product);
        const path =
            'libs/' +
            product.shell.appName +
            '-socle/src/session/session.refresh.ts';
        assert.ok(!before.generated_files.some((file) => file.path === path));
        const source = await addRefresh(product);
        const plan = await planApplicationUpdate(product.base);
        await publishApplicationUpdate(
            { ...product.base, expectedPlanId: plan.plan_id },
            { run: () => undefined }
        );
        const after = await readManifest(product);
        assert.ok(after.sources.some((file) => file.path === source));
        assert.ok(after.generated_files.some((file) => file.path === path));
        const runtime = await readFile(join(product.root, path), 'utf8');
        assert.ok(/^\s*signalPath: '\/sessions\/signal',$/m.test(runtime));
    });
}
