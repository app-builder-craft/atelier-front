import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { extractMessages } from '../extract-messages.mjs';
import { shellFixture } from './test-support/external-application-fixture.mjs';
import { prepareAppCatalogs } from './test-support/message-catalog-fixture.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { planApplicationUpdate } from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import {
    quietRun,
    updateOptions,
} from './test-support/application-update-fixture.mjs';

test('deux applications déplacent leurs catalogues sans partager leurs traductions', async (t) => {
    const fixture = await shellFixture(t, 'react-spa');
    const { root, shell, input } = fixture;
    const names = ['alpha', 'beta'];
    const targetRoot = root;
    const original = input.design.texts.catalog_uri;
    const glossary = join(root, input.design.texts.glossary_uri);
    const glossaryBytes = await readFile(glossary);
    const fresh = 'descriptions/texts/nouveau.json';
    const destination = (name) =>
        'descriptions/texts/nouveau.' + name + '.json';
    const designPath = (name) =>
        'descriptions/' + name + '.application-design.json';
    const old = {
        alpha: original,
        beta: original.replace(/\.json$/, '.beta.json'),
    };
    const saved = {};
    const ids = ['app.title', 'socle.document.title'];
    async function checkDestinations(written) {
        await assert.rejects(readFile(join(root, fresh)), { code: 'ENOENT' });
        for (const name of names) {
            assert.deepEqual(
                await readFile(join(root, old[name])),
                saved[name]
            );
            const path = join(root, destination(name));
            if (!written.includes(name)) {
                await assert.rejects(readFile(path), { code: 'ENOENT' });
                continue;
            }
            const { messages } = JSON.parse(await readFile(path));
            const originalMessages = JSON.parse(saved[name]).messages;
            for (const id of ids) {
                assert.equal(
                    messages[id].source,
                    'Titre ' + name,
                    name + ' ' + id
                );
                assert.deepEqual(
                    messages[id].translations,
                    originalMessages[id].translations,
                    name + ' ' + id + ' translations'
                );
            }
        }
    }
    const plan = (args) =>
        extractMessages({ targetRoot, ...args, dryRun: true });
    const apply = (args, review) =>
        extractMessages({
            targetRoot,
            ...args,
            expectedPlanId: review.plan_id,
        });
    await prepareAppCatalogs(root, input.design, ['beta']);
    for (const appName of names) {
        const options = { ...shell, appName, designPath: designPath(appName) };
        await writeFile(
            join(root, options.designPath),
            JSON.stringify(input.design)
        );
        const path = join(root, old[appName]);
        const catalog = JSON.parse(await readFile(path));
        for (const id of ids)
            catalog.messages[id].translations.en.message = id + ' ' + appName;
        await writeFile(path, JSON.stringify(catalog));
        saved[appName] = await readFile(path);
        const creation = await planExternalApplicationShell(options);
        await publishExternalApplicationShell(
            { ...options, expectedPlanId: creation.plan_id },
            { run: quietRun }
        );
        assert.equal((await plan({ appName })).catalog_uri, old[appName]);
    }
    for (const name of names) {
        const design = structuredClone(input.design);
        design.texts.catalog_uri = fresh;
        design.design.title = 'Titre ' + name;
        await writeFile(join(root, designPath(name)), JSON.stringify(design));
    }
    // Une URI nue valide ne suffit pas pour la mise à jour de deux applications.
    const options = updateOptions(fixture);
    await writeFile(join(root, fresh), saved.alpha);
    await assert.rejects(
        planApplicationUpdate(options),
        /TEXTS_CATALOG_REQUIRED descriptions\/texts\/nouveau\.alpha\.json extract:messages --app alpha/
    );
    assert.deepEqual(await readFile(join(root, fresh)), saved.alpha);
    await unlink(join(root, fresh));
    const group = await plan({});
    assert.deepEqual(
        group.applications.map((a) => [a.app_name, a.catalog_uri]),
        names.map((name) => [name, destination(name)])
    );
    await checkDestinations([]);
    assert.deepEqual(await apply({}, group), group);
    await checkDestinations(names);
    // Repartir des mêmes sources sans destination pour les appels individuels.
    for (const name of names) await unlink(join(root, destination(name)));
    const alpha = { appName: 'alpha' };
    const reviewed = await plan(alpha);
    const first = join(root, destination('alpha'));
    // Les mêmes octets à destination ne doivent pas valider une ancienne revue.
    await writeFile(glossary, saved.beta);
    await assert.rejects(apply(alpha, reviewed), /TEXTS_CATALOG_AMBIGUOUS/);
    await assert.rejects(readFile(first), { code: 'ENOENT' });
    assert.deepEqual(await readFile(glossary), saved.beta);
    await writeFile(glossary, glossaryBytes);
    await writeFile(first, saved.alpha);
    await assert.rejects(apply(alpha, reviewed), /EXTRACT_PLAN_STALE/);
    assert.deepEqual(await readFile(first), saved.alpha);
    await unlink(first);
    await writeFile(join(root, original), saved.alpha + '\n');
    await assert.rejects(apply(alpha, reviewed), /EXTRACT_PLAN_STALE/);
    await assert.rejects(readFile(first), { code: 'ENOENT' });
    await writeFile(join(root, original), saved.alpha);
    const single = await plan(alpha);
    assert.equal(single.catalog_uri, destination('alpha'));
    assert.deepEqual(await apply(alpha, single), single);
    await checkDestinations(['alpha']);
    const before = await readFile(first);
    const beta = {
        appName: 'beta',
        designPath: designPath('beta'),
        experienceId: shell.experienceId,
    };
    const second = await plan(beta);
    assert.equal(second.catalog_uri, destination('beta'));
    assert.deepEqual(await apply(beta, second), second);
    await checkDestinations(names);
    assert.deepEqual(await readFile(first), before);
    await apply({}, await plan({}));
    await checkDestinations(names);
    await assert.rejects(planApplicationUpdate(options), /K7/);
    for (const name of names) {
        const path = join(root, destination(name));
        const catalog = JSON.parse(await readFile(path));
        for (const id of ids) {
            const entry = catalog.messages[id];
            entry.translations.en = {
                message: 'Title ' + name,
                based_on: entry.source,
            };
        }
        await writeFile(path, JSON.stringify(catalog));
    }
    // Un texte que la conception demande et que le catalogue n'a pas : le plan
    // le nomme et donne la commande, sans accuser le générateur.
    const path = join(root, destination('beta'));
    const complete = await readFile(path);
    const partial = JSON.parse(complete);
    for (const id of ['app.title', 'socle.page.retry'])
        delete partial.messages[id];
    await writeFile(path, JSON.stringify(partial));
    await assert.rejects(planApplicationUpdate(options), {
        message: `external application: TEXTS_MESSAGES_MISSING ${destination('beta')} (2) app.title, socle.page.retry ; lancer d'abord extract:messages --app beta`,
    });
    await writeFile(path, complete);
    const update = await planApplicationUpdate(options);
    for (const app of update.apps)
        assert.deepEqual(
            app.sources_after
                .filter((s) => s.genre === 'texts')
                .map((s) => s.path)
                .sort(),
            [destination(app.app_name), input.design.texts.glossary_uri].sort()
        );
    await publishApplicationUpdate(
        { ...options, expectedPlanId: update.plan_id },
        { run: quietRun }
    );
    assert.deepEqual(
        (await plan({})).applications.map((a) => a.catalog_uri),
        names.map(destination)
    );
    assert.deepEqual(await readFile(glossary), glossaryBytes);
});
