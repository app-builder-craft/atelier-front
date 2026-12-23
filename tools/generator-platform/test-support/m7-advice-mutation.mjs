import assert from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';

import { interfaceRoot } from '../core/socle-names.mjs';
import { nativeEnv, run } from './native-product.mjs';
import { checkLint, lintMessages, notice } from './m7-advice-oracle.mjs';

// Une copie de configuration temporaire dans la fixture. Conserver toutes
// les restrictions actives sur le fichier et ajouter le seul conseil.
export async function promoteLink(t, fixture, entry) {
    const { root, path } = fixture;
    const cwd = join(root, interfaceRoot('app'));
    const file = relative(cwd, join(root, path));
    const config = 'eslint.config.mjs';
    const probe = 'c8-strict.mjs';
    const original = await readFile(join(cwd, config));
    const advice = join(cwd, 'eslint.advice.config.mjs');
    const { default: groups } = await import(pathToFileURL(advice).href);
    const pattern = file.endsWith('.html') ? '**/*.html' : '**/*.tsx';
    const key = 'no-restricted-syntax';
    const candidates = groups.filter(
        (group) => group.files?.includes(pattern) && group.rules?.[key]
    );
    assert.equal(candidates.length, 1);
    const [level, ...options] = candidates[0].rules[key];
    assert.equal(level, 'warn');
    const selected = options.filter(
        (option) => option.message === notice.message
    );
    assert.equal(selected.length, 1);
    const [link] = selected;
    assert.ok(link.selector?.length);
    async function rules(name) {
        const lint = new ESLint({ cwd, overrideConfigFile: join(cwd, name) });
        return (await lint.calculateConfigForFile(join(cwd, file))).rules;
    }
    const before = await rules(config);
    assert.equal(before[key][0], 2);
    assert.ok(!before[key].some((option) => option.message === notice.message));
    const promoted = [...before[key], link];
    const override = { files: [pattern], rules: { [key]: promoted } };
    const source =
        "import base from './eslint.config.mjs';\nexport default [...base, " +
        JSON.stringify(override) +
        '];\n';
    async function inspect(name) {
        const raw = await run(
            process.execPath,
            [
                join(root, 'node_modules/eslint/bin/eslint.js'),
                '--config=' + name,
                '--max-warnings=0',
                '--format=json',
                file,
            ],
            { cwd, env: nativeEnv(root), timeout: 60000 }
        ).then(
            (output) => ({ ...output, code: 0 }),
            (error) => {
                if (error.code !== 1) throw error;
                return error;
            }
        );
        const { code, stdout, stderr } = raw;
        t.diagnostic(JSON.stringify({ name, path, code, stdout, stderr }));
        assert.doesNotMatch(
            stdout + stderr,
            /No cached ProjectGraph|The rule will be skipped/
        );
        const messages = lintMessages(root, { code, output: stdout }, [path]);
        return { code, messages };
    }
    const healthy = await inspect(config);
    checkLint(healthy.code, healthy.messages);
    const target = join(cwd, probe);
    await writeFile(target, source, { flag: 'wx' });
    try {
        assert.deepEqual(
            { ...(await rules(probe)) },
            { ...before, [key]: promoted }
        );
        const { code, messages } = await inspect(probe);
        checkLint(code, messages, {
            path,
            ruleId: key,
            message: notice.message,
            severity: 2,
            line: entry.line,
            column: entry.column,
        });
        assert.throws(
            () => checkLint(code, messages),
            (error) =>
                error instanceof assert.AssertionError &&
                error.actual === 1 &&
                error.expected === 0 &&
                error.message.startsWith('verdict lint')
        );
    } finally {
        await unlink(target);
        assert.deepEqual(await readFile(join(cwd, config)), original);
    }
    const restored = await inspect(config);
    checkLint(restored.code, restored.messages);
}
