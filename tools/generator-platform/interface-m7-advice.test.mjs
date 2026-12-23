import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { checkPrerequisites } from './core/interface-rules.mjs';
import { interfaceLibraryName, interfaceRoot } from './core/socle-names.mjs';
import { adviceCases, profiles } from './test-support/m7-advice-cases.mjs';
import { promoteLink } from './test-support/m7-advice-mutation.mjs';
import {
    checkAdvice,
    checkLint,
    lintMessages,
    parentError,
} from './test-support/m7-advice-oracle.mjs';
import { nxTarget } from './test-support/native-product.mjs';

async function exercise(t, fixture, scenario) {
    const { root, path, scriptPath, original, originalScript } = fixture;
    const page = join(root, path);
    const component = join(root, scriptPath);
    const project = interfaceLibraryName('app');
    const paths = [...new Set([path, scriptPath])];
    let first;
    try {
        for (const [
            stage,
            body,
            script,
            hasAdvice,
            hasError,
        ] of scenario.stages) {
            if (page !== component) await writeFile(page, body);
            await writeFile(component, script);
            const lint = await nxTarget(root, project, 'lint', [
                '--format=json',
            ]);
            const advice = await nxTarget(root, project, 'lint-advice');
            t.diagnostic(
                JSON.stringify({
                    path,
                    scenario: scenario.name,
                    stage,
                    lint,
                    advice,
                })
            );
            const messages = lintMessages(root, lint, paths);
            const entry = checkAdvice(advice, fixture, scenario, hasAdvice);
            checkLint(
                lint.code,
                messages,
                hasError ? parentError(fixture, scenario) : undefined
            );
            if (stage === 'conseil') first = entry;
            if (hasAdvice) assert.deepEqual(entry, first);
            if (stage === 'retour-conseil')
                await promoteLink(t, fixture, entry);
        }
        assert.ok(first);
    } finally {
        if (page !== component) await writeFile(page, original);
        await writeFile(component, originalScript);
        assert.equal(await readFile(page, 'utf8'), original);
        assert.equal(await readFile(component, 'utf8'), originalScript);
    }
}

for (const profile of profiles) {
    test('C8 — lien interne et verdict distinct ' + profile, async (t) => {
        await checkPrerequisites(8);
        const fixture = await adviceCases(t, profile);
        const file = join(fixture.root, interfaceRoot('app'), 'project.json');
        const { targets } = JSON.parse(await readFile(file, 'utf8'));
        assert.equal(targets['lint-advice'].cache, false);
        assert.equal(targets.lint.options['max-warnings'], 0);
        for (const scenario of fixture.scenarios) {
            await t.test(scenario.name, async (t) =>
                exercise(t, fixture, scenario)
            );
        }
    });
}
