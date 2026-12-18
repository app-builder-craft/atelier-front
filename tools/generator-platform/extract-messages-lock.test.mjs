import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { extractMessages } from '../extract-messages.mjs';
import { shellFixture } from './test-support/external-application-fixture.mjs';

test('sous verrou, l’extraction refuse le plan périmé et préserve chaque octet concurrent', async (t) => {
    const { root, shell, input } = await shellFixture(t, 'react-spa');
    const plan = await extractMessages({ ...shell, dryRun: true });
    const target = join(root, plan.catalog_uri);
    const lock = join(dirname(root), `.${basename(root)}.generation-lock`);
    const catalog = await fs.readFile(
        join(root, input.design.texts.catalog_uri)
    );
    // Le JSON reste valide. Une réécriture, même équivalente, perdrait ces espaces.
    const concurrent = Buffer.concat([Buffer.from('  '), catalog]);
    const rename = fs.rename;
    let writes = 0;
    try {
        // Uniquement pour ce produit, entre le plan initial et la relecture.
        fs.rename = async (from, to) => {
            await rename(from, to);
            if (to === lock) {
                await fs.writeFile(target, concurrent, { flag: 'wx' });
                writes++;
            }
        };
        syncBuiltinESMExports();
        await assert.rejects(
            extractMessages({ ...shell, expectedPlanId: plan.plan_id }),
            { message: 'EXTRACT_PLAN_STALE' }
        );
    } finally {
        fs.rename = rename;
        syncBuiltinESMExports();
    }
    assert.equal(writes, 1);
    assert.deepEqual(await fs.readFile(target), concurrent);
});

test('l’extraction refuse le nom réservé déclaré avant d’ajouter le suffixe de l’application', async (t) => {
    const { root, shell, input } = await shellFixture(t, 'react-spa');
    const preview = async (name) => {
        input.design.texts.catalog_uri = name;
        await fs.writeFile(
            join(root, shell.designPath),
            JSON.stringify(input.design)
        );
        return extractMessages({ ...shell, dryRun: true });
    };
    const valid = await preview('libs-demo');
    assert.equal(valid.catalog_uri, `libs-demo.${shell.appName}.json`);
    await assert.rejects(
        preview('libs'),
        /document collides with a reserved workspace namespace/
    );
});
