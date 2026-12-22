import assert from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { checkPrerequisites } from './core/interface-rules.mjs';
import { coqueRoot, interfaceRoot, socleRoot } from './core/socle-names.mjs';
import { withSpecs } from './test-support/m7-specs.mjs';
import {
    cases,
    disabled,
    healthy,
    inversions,
    inversionMessage,
} from './test-support/m7-vitest-cases.mjs';
import {
    active,
    inspector,
    outside,
    resolveRules,
    standard,
    variant,
    verify,
} from './test-support/m7-vitest-lint.mjs';
import { nativeProduct } from './test-support/native-product.mjs';

async function d12(cwd, file, inspect, remove) {
    const row = cases.find((item) => item.id === 'it.skip');
    const path = join(cwd, standard);
    const saved = await readFile(path);
    const original = await resolveRules(cwd, file);
    active(original);
    async function phase(config, changed) {
        verify(await inspect(file, row.good, config));
        const result = await inspect(file, row.bad, config);
        if (!changed) return verify(result, row.expected);
        verify(result, remove ? undefined : row.expected, 1);
        assert.throws(
            () => verify(result, row.expected),
            assert.AssertionError
        );
    }
    await phase(standard, false);
    const probe = remove ? 'without-disabled.mjs' : 'warn-disabled.mjs';
    await writeFile(join(cwd, probe), variant(remove), { flag: 'wx' });
    try {
        const changed = await resolveRules(cwd, file, probe);
        const rules = { ...original.rules };
        if (remove) delete rules[disabled];
        else rules[disabled] = [1, ...rules[disabled].slice(1)];
        assert.deepEqual(changed.rules, rules);
        assert.throws(() => active(changed), assert.AssertionError);
        await phase(probe, true);
    } finally {
        await unlink(join(cwd, probe));
        assert.deepEqual(await readFile(path), saved);
    }
    assert.deepEqual((await resolveRules(cwd, file)).rules, original.rules);
    await phase(standard, false);
    verify(await inspect(file, row.good));
}

async function units(t, cwd, file, inspect) {
    const path = join(cwd, file);
    await writeFile(path, healthy, { flag: 'wx' });
    try {
        active(await resolveRules(cwd, file));
        verify(await inspect(file, healthy));
        for (const row of cases)
            await t.test(row.id, async () => {
                verify(await inspect(file, row.good));
                try {
                    verify(await inspect(file, row.bad), row.expected);
                } finally {
                    await writeFile(path, row.good);
                }
                verify(await inspect(file, row.good));
            });
        for (const remove of [false, true])
            await t.test(remove ? 'D12 retrait' : 'D12 gravité', () =>
                d12(cwd, file, inspect, remove)
            );
        await t.test('Inversions et retrait ciblé', async (t) => {
            const config = await resolveRules(cwd, file);
            const key = 'no-restricted-syntax';
            const [level, ...options] = config.rules[key];
            assert.equal(level, 2);
            const kept = options.filter(
                (entry) => entry.message !== inversionMessage
            );
            assert.equal(options.length - kept.length, 1, inversionMessage);
            const probe = 'without-inversion.mjs';
            const target = join(cwd, probe);
            await writeFile(
                target,
                [
                    "import base from './eslint.config.mjs';",
                    "const key = 'no-restricted-syntax';",
                    'const message = ' + JSON.stringify(inversionMessage) + ';',
                    'export default base.map(group => {',
                    '    const rule = group.rules?.[key];',
                    '    if (!Array.isArray(rule) || !rule.some(item => item.message === message)) return group;',
                    '    return {...group, rules:{...group.rules, [key]:rule.filter(item => item.message !== message)}};',
                    '});',
                    '',
                ].join('\n'),
                { flag: 'wx' }
            );
            try {
                const changed = await resolveRules(cwd, file, probe);
                assert.deepEqual(changed.rules, {
                    ...config.rules,
                    [key]: [2, ...kept],
                });
                for (const row of inversions)
                    await t.test(row.id, async () => {
                        const { line, column } = row.expected;
                        const source = row.bad.split('\n')[line - 1];
                        assert.equal(
                            source.slice(column - 1, column + 4),
                            'fails'
                        );
                        verify(await inspect(file, row.good));
                        try {
                            verify(await inspect(file, row.bad), row.expected);
                            verify(await inspect(file, row.bad, probe));
                            verify(await inspect(file, row.good, probe));
                            verify(await inspect(file, row.bad), row.expected);
                        } finally {
                            await writeFile(path, row.good);
                        }
                        verify(await inspect(file, row.good));
                    });
            } finally {
                await unlink(target);
            }
        });
    } finally {
        await unlink(path);
    }
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test('C6 — Vitest ' + profile, async (t) => {
        await checkPrerequisites(6);
        const { root } = await nativeProduct(t, profile);
        const cwd = join(root, interfaceRoot('app'));
        await withSpecs(cwd, profile);
        const react = profile === 'react-spa';
        await t.test('hors groupe unitaire', async () => {
            for (const file of [
                'src/vue.ts',
                'src/vue.e2e.ts',
                'src/pages/vue.e2e.ts',
                ...(react ? ['src/vue.tsx'] : []),
            ])
                await outside(cwd, file, true);
            for (const file of [
                'src/vue.test.ts',
                'src/vue.test.tsx',
                'src/vue.d.ts',
                'vite.config.mts',
                'other/vue.spec.ts',
                react ? 'src/vue.e2e.tsx' : 'src/vue.spec.tsx',
            ])
                await outside(cwd, file);
            if (!react) {
                assert.ok(await resolveRules(cwd, 'src/vue.html'));
                await outside(cwd, 'src/vue.html');
            }
            for (const dir of [coqueRoot('app'), socleRoot('app')]) {
                const project = join(root, dir);
                for (const ext of react ? ['ts', 'tsx'] : ['ts']) {
                    const file = 'src/vue.spec.' + ext;
                    assert.ok(await resolveRules(project, file), dir);
                    await outside(project, file);
                }
            }
        });
        const inspect = await inspector(t, root, cwd);
        for (const ext of react ? ['ts', 'tsx'] : ['ts']) {
            const file = 'src/vue.spec.' + ext;
            await t.test(file, async (t) => {
                active(await resolveRules(cwd, 'src/pages/vue.spec.' + ext));
                await units(t, cwd, file, inspect);
            });
        }
    });
}
