import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { planApplicationUpdate } from './core/application-update.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { shellFixture } from './test-support/external-application-fixture.mjs';
import {
    quietRun,
    updateOptions,
} from './test-support/application-update-fixture.mjs';

const absent = 'page_0123456789abcdef.absent.reading';
const faults = [
    [
        'K4 app.title en',
        (messages) => {
            delete messages['app.title'].translations.en;
        },
    ],
    [
        'K5 app.title en',
        (messages) => {
            messages['app.title'].translations.en.message += ' {name}';
        },
    ],
    [
        'K6 page.plural en n one : ajouter la branche one {…}, exigée par la langue ; son texte peut répéter celui de other',
        (messages) => {
            const source = '{n, plural, one {x} many {x} other {x}}';
            messages['page.plural'] = {
                description: 'Nombre de résultats',
                origin: 'conception',
                source,
                translations: {
                    en: { message: '{n, plural, other {x}}', based_on: source },
                },
            };
        },
    ],
    [
        'K7 app.title en',
        (messages) => {
            messages['app.title'].translations.en.based_on = 'Ancienne source';
        },
    ],
    [
        'K10 ' + absent + ' en',
        (messages) => {
            messages[absent] = {
                description: 'Absence de lecture',
                origin: 'conception',
                source: 'Absent',
                translations: {
                    en: { message: 'Not\u00a0found', based_on: 'Absent' },
                },
            };
        },
    ],
];

test('create-app et update-app refusent les catalogues fautifs dès le plan', async (t) => {
    const fixture = await shellFixture(t);
    const { shell, root, input } = fixture;
    const path = join(root, input.design.texts.catalog_uri);
    const original = await readFile(path, 'utf8');

    async function checkPlan(operation, plan) {
        for (const [diagnostic, edit] of faults)
            await t.test(operation + ' ' + diagnostic, async () => {
                const catalog = JSON.parse(original);
                edit(catalog.messages);
                await writeFile(path, JSON.stringify(catalog));
                await assert.rejects(plan(), (error) =>
                    error.message.includes(diagnostic)
                );
            });
    }

    const create = () => planExternalApplicationShell(shell);
    await checkPlan('create-app', create);
    await writeFile(path, original);
    const creation = await create();
    await publishExternalApplicationShell(
        { ...shell, expectedPlanId: creation.plan_id },
        { run: quietRun }
    );

    const update = () => planApplicationUpdate(updateOptions(fixture));
    const valid = JSON.parse(original);
    valid.messages['app.title'].translations.en.message = 'New title';
    await writeFile(path, JSON.stringify(valid));
    await update();
    await checkPlan('update-app', update);
});
