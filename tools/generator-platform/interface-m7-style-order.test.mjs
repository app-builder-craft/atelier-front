import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { nativeControls } from './core/application-native-controls.mjs';
import {
    planExternalApplicationShell,
    runNativeControls,
} from './core/application-workspace.mjs';
import { observeBeforeBuild } from './proof-support/interface-style-order.mjs';
import {
    prepareFixture,
    installMetadataOnly,
    writeExternalDesign,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';

// Comme journal-socle.test.mjs : altérer la source sur copie et exiger
// l'échec précis du contrôle sain. Déplacer uniquement l'ajout du build.
function moveBuild(source) {
    const build =
        "    controls.push({ project: projects[0].name, target: 'build:production' });\n";
    const start = '    const controls = [];\n';
    for (const anchor of [build, start])
        assert.equal(source.split(anchor).length, 2, anchor);
    const changed = source.replace(build, '').replace(start, start + build);
    assert.notEqual(changed, source);
    return changed;
}

// Les imports relatifs gardent leur destination d'origine, sauf le lien
// du lanceur vers la copie de nativeControls. Aucun hook global.
async function copies(parent, plan) {
    const core = new URL('./core/', import.meta.url);
    const controls = 'application-native-controls.mjs';
    const workspace = 'application-workspace.mjs';
    const read = (name) => readFile(new URL(name, core), 'utf8');
    const source = await read(controls);
    const runner = await read(workspace);
    const link = "from './application-native-controls.mjs'";
    assert.equal(runner.split(link).length, 2);
    const before = nativeControls(plan.app_name, plan.files);
    const builds = before.filter((item) => item.target === 'build:production');
    assert.equal(builds.length, 1);
    const [build] = builds;
    assert.equal(before[3], build);
    async function copy(name, text, redirect) {
        const file = join(parent, name);
        const body = text.replace(
            /from '(\.\.?\/[^']+\.mjs)'/g,
            (match, path) => {
                const url =
                    match === link ? redirect : new URL(path, core).href;
                assert.ok(url);
                return 'from ' + JSON.stringify(url);
            }
        );
        await writeFile(file, body, { flag: 'wx' });
        return pathToFileURL(file).href;
    }
    async function load(prefix, text, expected) {
        const url = await copy(prefix + controls, text);
        const module = await import(url);
        assert.deepEqual(
            module.nativeControls(plan.app_name, plan.files),
            expected
        );
        const entry = await copy(prefix + workspace, runner, url);
        return (await import(entry)).runNativeControls;
    }
    return {
        same: await load('same-', source, before),
        changed: await load('changed-', moveBuild(source), [
            build,
            ...before.filter((item) => item !== build),
        ]),
    };
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test('C5 D5 — demande avant lint, sans processus ' + profile, async (t) => {
        const {
            parent,
            root,
            plan: workspace,
        } = await prepareFixture(t, [profile]);
        const input = await writeExternalDesign(root);
        await installMetadataOnly(workspace);
        const app =
            profile === 'angular-pwa' ? 'native-angular' : 'native-react';
        const plan = await planExternalApplicationShell({
            workspaceRoot: TOOLS_ROOT,
            targetRoot: root,
            profile,
            appName: app,
            designPath: input.designPath,
            experienceId: input.experienceId,
            applicationDesignSchema: input.applicationDesignSchema,
            backendContractSchema: input.backendContractSchema,
        });
        assert.equal(plan.profile, profile);
        const { same, changed } = await copies(parent, plan);
        const lints = [app, app + '-socle', app + '-interface'].map(
            (name) => name + ':lint'
        );
        const build = app + ':build:production';
        async function check(name, controls, mutated = false) {
            const marker = join(parent, name + '.requested');
            await assert.rejects(readFile(marker), { code: 'ENOENT' });
            const requests = [];
            const passed = [];
            // Aucune voie vers Nx ou Stylelint dans ce test de l'ordre.
            const observe = () =>
                observeBeforeBuild(
                    plan,
                    marker,
                    controls,
                    (id) => requests.push(id),
                    (args) => passed.push(args[2])
                );
            if (!mutated) {
                await observe();
                assert.deepEqual(requests, lints);
                assert.deepEqual(passed, lints);
                await assert.rejects(readFile(marker), { code: 'ENOENT' });
                return;
            }
            await assert.rejects(observe(), (error) => {
                assert.ok(error instanceof assert.AssertionError);
                assert.equal(
                    error.message.split('\n')[0],
                    'C5_BUILD_BEFORE_LINT'
                );
                assert.equal(error.actual, build);
                assert.equal(error.expected, null);
                assert.equal(error.operator, 'strictEqual');
                return true;
            });
            assert.deepEqual(requests, [build]);
            assert.deepEqual(passed, []);
            assert.equal(await readFile(marker, 'utf8'), requests[0]);
        }
        await check('original', runNativeControls);
        await check('copy', same);
        await check('mutant', changed, true);
        await check('restored', runNativeControls);
    });
}
