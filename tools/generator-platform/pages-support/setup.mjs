import { rm } from 'node:fs/promises';

import { socleDrifts } from '../check-socle.mjs';
import { checkWorkspace } from '../check-workspace.mjs';
import {
    applications,
    assertBuilt,
    productRoot,
    readSubject,
    reportPath,
} from './product.mjs';

export default async function setup() {
    await rm(reportPath, { force: true });
    await checkWorkspace();
    const apps = applications();
    if (!apps.length) throw new Error('AUCUN_ESSAI');
    for (const { app } of apps) {
        const drifts = await socleDrifts(app);
        if (drifts.length) throw new Error(drifts.join('\n'));
        await assertBuilt(productRoot, await readSubject(app));
    }
}
