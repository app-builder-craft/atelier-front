import assert from 'node:assert/strict';
import test from 'node:test';
import {
    extractMessages,
    parseExtractArguments,
} from '../extract-messages.mjs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
    shellFixture,
    snapshotTree,
} from './test-support/external-application-fixture.mjs';

test('extraction sous plan relu du catalogue déclaré pour une application neuve', async (t) => {
    const fixture = await shellFixture(t);
    // Une première extraction part sans catalogue prérempli par shellFixture.
    const path = join(fixture.root, fixture.input.design.texts.catalog_uri);
    await rename(path, path + '.fixture');
    const options = {
        targetRoot: fixture.root,
        designPath: fixture.shell.designPath,
        experienceId: fixture.shell.experienceId,
        appName: fixture.shell.appName,
    };
    const libs = join(fixture.root, 'libs');
    await mkdir(libs, { recursive: true });
    const before = await snapshotTree(libs);
    const reviewed = await extractMessages({ ...options, dryRun: true });
    assert.ok(reviewed.added.includes('app.title'));
    await assert.rejects(readFile(path), { code: 'ENOENT' });
    await assert.rejects(
        extractMessages({ ...options, expectedPlanId: '0'.repeat(64) }),
        /EXTRACT_PLAN_STALE/
    );
    await assert.rejects(readFile(path), { code: 'ENOENT' });
    assert.deepEqual(
        await extractMessages({ ...options, expectedPlanId: reviewed.plan_id }),
        reviewed
    );
    assert.deepEqual(await snapshotTree(libs), before);
    const catalog = JSON.parse(
        await readFile(join(fixture.root, reviewed.catalog_uri))
    );
    assert.equal(
        catalog.messages['app.title'].source,
        fixture.input.design.design.title
    );
    assert.equal(catalog.messages['socle.document.title'].origin, 'conception');
    const designPath = join(fixture.root, options.designPath);
    const design = JSON.parse(await readFile(designPath));
    design.texts.catalog_uri = 'libs/catalog.json';
    await writeFile(designPath, JSON.stringify(design));
    await assert.rejects(
        extractMessages({ ...options, dryRun: true }),
        /document collides with a reserved workspace namespace/
    );
    assert.throws(
        () =>
            parseExtractArguments([
                '--target-root',
                'root',
                '--dry-run',
                '--out',
                'x.json',
            ]),
        /EXTRACT_ARGUMENT --out/
    );
});
