import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { main } from '../check-application-designs.mjs';
import {
    fixtureParent,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';

test('le contrôle atelier refuse texts sur une conception valide en version 1.4.0', async (t) => {
    const source = join(
        TOOLS_ROOT,
        'designs/application-conception-proof.application-design.json'
    );
    const design = JSON.parse(await readFile(source));
    design.schema_version = '1.4.0';
    const file = join(
        await fixtureParent(t),
        'atelier.application-design.json'
    );
    await writeFile(file, JSON.stringify(design));
    await main([file]);
    design.texts = { catalog_uri: 'descriptions/texts/catalog.json' };
    await writeFile(file, JSON.stringify(design));
    await assert.rejects(main([file]), /TEXTS_UNSUPPORTED/);
});
