import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { extractMessages } from '../extract-messages.mjs';
import { shellFixture } from './test-support/external-application-fixture.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { messagesCheck } from './renderers/product-messages-check.mjs';

test('deux applications gardent leurs titres et traductions pendant les extractions', async (t) => {
    const { root, input, shell } = await shellFixture(t, 'react-spa');
    async function publish(options) {
        const plan = await planExternalApplicationShell(options);
        await publishExternalApplicationShell(
            { ...options, expectedPlanId: plan.plan_id },
            { run: () => undefined }
        );
    }
    await publish(shell);
    const first = join(root, input.design.texts.catalog_uri);
    const before = await readFile(first);
    assert.ok(JSON.parse(before).messages['app.title'].translations.en.message);
    const second = structuredClone(input.design);
    second.design.title = 'Autre application';
    const designPath = 'descriptions/deux.application-design.json';
    await writeFile(
        join(root, designPath),
        JSON.stringify(second, null, 2) + '\n'
    );
    const appName = 'app-deux';
    const options = {
        targetRoot: root,
        designPath,
        appName,
        experienceId: shell.experienceId,
        profile: shell.profile,
    };
    const extract = async (args) => {
        const plan = await extractMessages({ ...args, dryRun: true });
        await extractMessages({ ...args, expectedPlanId: plan.plan_id });
        return plan;
    };
    await assert.rejects(
        planExternalApplicationShell({ ...shell, designPath, appName }),
        /TEXTS_CATALOG_SHARED/
    );
    const plan = await extract(options);
    assert.deepEqual(await readFile(first), before);
    assert.notEqual(plan.catalog_uri, input.design.texts.catalog_uri);
    const path = join(root, plan.catalog_uri);
    const translated = JSON.parse(await readFile(path));
    translated.target_locales = ['en'];
    for (const message of Object.values(translated.messages))
        message.translations.en = {
            message: 'English ' + message.source,
            based_on: message.source,
        };
    await writeFile(path, JSON.stringify(translated, null, 2) + '\n');
    const bytes = await readFile(path);
    assert.equal(
        JSON.parse(bytes).messages['socle.document.title'].source,
        second.design.title
    );
    await publish({ ...shell, designPath, appName });
    const checkTitles = async (file, saved) => {
        const { messages } = JSON.parse(await readFile(file));
        const expected = JSON.parse(saved).messages;
        for (const id of ['app.title', 'socle.document.title']) {
            assert.equal(messages[id].source, expected[id].source);
            assert.deepEqual(
                messages[id].translations,
                expected[id].translations
            );
        }
    };
    const single = await extract({ targetRoot: root, appName: shell.appName });
    assert.equal(single.catalog_uri, input.design.texts.catalog_uri);
    await checkTitles(first, before);
    assert.deepEqual(await readFile(path), bytes);
    const all = await extract({ targetRoot: root });
    assert.deepEqual(
        all.applications.map((a) => a.app_name),
        [appName, shell.appName]
    );
    assert.deepEqual(
        all.applications.map((a) => a.catalog_uri),
        [plan.catalog_uri, input.design.texts.catalog_uri]
    );
    await checkTitles(first, before);
    await checkTitles(path, bytes);
});

test('K9b compare chaque extraction Angular à son catalogue et garde le refus des retraits', async () => {
    const { messageDrifts, catalogPath, boundCatalog } = await import(
        'data:text/javascript;base64,' +
            Buffer.from(messagesCheck()).toString('base64')
    );
    for (const [app, id] of [
        ['app-un', 'appun.bouton'],
        ['app-deux', 'appdeux.lien'],
    ]) {
        const path = 'texts/catalog.' + app + '.json';
        const uri = 'texts/catalog.json';
        for (const old of [path, uri, 'texts/ancien.json']) {
            const sources = [old, 'texts/commun.json'].map((path) => ({
                genre: 'texts',
                path,
            }));
            const read = async (name) => ({
                kind: name === old ? 'message-catalog' : 'glossary',
            });
            const bound = await boundCatalog(sources, read);
            assert.equal(
                catalogPath(uri, app, bound),
                old === uri ? uri : path
            );
            assert.equal(
                catalogPath('texts/commun.json', app, bound),
                'texts/commun.' + app + '.json'
            );
            await assert.rejects(
                boundCatalog(sources, async () => ({
                    kind: 'message-catalog',
                })),
                /TEXTS_CATALOG_AMBIGUOUS/
            );
        }
        const catalog = {
            messages: { [id]: { origin: 'code', source: 'Voir' } },
        };
        assert.deepEqual(messageDrifts({ [id]: 'Voir' }, catalog), []);
        assert.deepEqual(messageDrifts({}, catalog), [
            'MESSAGE_CODE_REMOVED ' + id,
        ]);
    }
});
