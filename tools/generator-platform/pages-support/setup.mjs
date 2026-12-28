import { rm } from 'node:fs/promises';

import { journeysIn } from './journey-policy.mjs';
import { matrix } from './matrix.mjs';
import { generatedPages } from './read-plan.mjs';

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
        await journeysIn(productRoot, app);
        const subject = readSubject(app);
        matrix(subject, await generatedPages(subject));
        await assertBuilt(productRoot, subject);
    }
}
