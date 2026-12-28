import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { interfaceRoot } from './core/socle-names.mjs';
import {
    testInProduct,
    checkBoundary,
} from './test-support/c6-product-lint.mjs';

const rule = '@typescript-eslint/no-floating-promises';
const diagnostic =
    'Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.';
const good = [
    "import { expect, type Locator } from '@playwright/test';",
    '',
    'export async function confirmer(bouton: Locator): Promise<void> {',
    '    await bouton.click();',
    '    await expect(bouton).toBeVisible();',
    '}',
    '',
].join('\n');
const bad = good.replace('await bouton.click();', 'bouton.click();');

async function messages(lint, path) {
    assert.equal(await lint.isPathIgnored(path), false, path);
    const reports = await lint.lintFiles([path]);
    assert.equal(reports.length, 1);
    const [report] = reports;
    assert.equal(report.filePath, path);
    assert.equal(report.fatalErrorCount, 0, JSON.stringify(report.messages));
    return report.messages;
}

for (const profile of ['angular-pwa', 'react-spa']) {
    const title = `C6 — promesse de parcours dans le lint TypeScript : ${profile}`;
    await testInProduct(import.meta.url, profile, title, async (root, log) => {
        const cwd = join(root, interfaceRoot('app'));
        const directory = await mkdtemp(join(cwd, 'src', 'c6-'));
        const healthy = join(directory, 'sain.e2e.ts');
        const faulty = join(directory, 'faute.e2e.ts');
        await writeFile(healthy, good, { flag: 'wx' });
        await writeFile(faulty, bad, { flag: 'wx' });

        const options = {
            cwd,
            overrideConfigFile: join(cwd, 'eslint.config.mjs'),
        };
        const lint = new ESLint(options);
        await checkBoundary(root, cwd, lint, log);
        const config = await lint.calculateConfigForFile(faulty);
        assert.equal(
            config.languageOptions.parserOptions.projectService,
            false
        );
        assert.deepEqual(config.languageOptions.parserOptions.project, [
            join(root, 'tsconfig.e2e.json'),
        ]);
        assert.equal(config.rules[rule][0], 2);
        assert.deepEqual(await messages(lint, healthy), []);
        assert.deepEqual(
            (await messages(lint, faulty)).map(
                ({ ruleId, message, severity, line, column }) => [
                    ruleId,
                    message,
                    severity,
                    line,
                    column,
                ]
            ),
            [[rule, diagnostic, 2, 4, 5]]
        );

        const mutant = new ESLint({
            ...options,
            overrideConfig: { rules: { [rule]: 'off' } },
        });
        const disabled = await mutant.calculateConfigForFile(faulty);
        assert.equal(disabled.rules[rule][0], 0);
        assert.deepEqual(await messages(mutant, faulty), []);
    });
}
