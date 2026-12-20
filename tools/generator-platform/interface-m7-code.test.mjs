import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { interfaceRoot } from './core/socle-names.mjs';
import { bindInterface } from './renderers/client-bundle-config.mjs';
import { libraryTsconfigs } from './renderers/external-product-layout.mjs';
import { checkCode, codeCases } from './test-support/m7-code-cases.mjs';
import { checkTyped } from './test-support/m7-scope.mjs';
import {
    nativeEnv,
    nativeProduct,
    run,
} from './test-support/native-product.mjs';

// La première spec est créée au lot 7. Ici, seuls les fichiers de la
// fixture reçoivent la variante de la bibliothèque qui porte des specs.
async function withSpecs(cwd, profile) {
    const configs = libraryTsconfigs({
        profile,
        specs: true,
        root: interfaceRoot('app'),
    });
    bindInterface(configs, 'app');
    const read = (file) => readFile(join(cwd, file), 'utf8');
    const actual = JSON.parse(await read('tsconfig.lib.json'));
    const expected = JSON.parse(configs['tsconfig.lib.json']);
    const checkLibrary = (config) => assert.deepEqual(config, expected);
    checkLibrary(actual);
    const changed = structuredClone(actual);
    changed.compilerOptions.rootDir = './src';
    assert.throws(() => checkLibrary(changed), assert.AssertionError);
    const before = JSON.parse(await read('tsconfig.json'));
    before.references.push({ path: './tsconfig.spec.json' });
    assert.deepEqual(JSON.parse(configs['tsconfig.json']), before);
    await writeFile(
        join(cwd, 'tsconfig.spec.json'),
        configs['tsconfig.spec.json'],
        { flag: 'wx' }
    );
    await writeFile(join(cwd, 'tsconfig.json'), configs['tsconfig.json']);
}

function typedCases(profile) {
    const paths = ['preuve.ts', 'preuve.spec.ts'];
    if (profile === 'react-spa') paths.push('vue.tsx', 'vue.spec.tsx');
    const good =
        'export async function lire() {\n    await Promise.resolve();\n    await Promise.resolve(42);\n}\n';
    return paths.map((name) => ({
        file: 'src/' + name,
        good,
        bad: good.replace('Promise.resolve(42)', '42'),
        expected: {
            ruleId: '@typescript-eslint/await-thenable',
            message:
                'Unexpected `await` of a non-Promise (non-"Thenable") value.',
            line: 3,
            column: 5,
        },
    }));
}

async function fontControl(root, cwd) {
    const file = 'src/police.tsx';
    const path = join(cwd, file);
    const good = 'export const Test = () => <span />;\n';
    const compile = () =>
        run(
            process.execPath,
            [
                join(root, 'node_modules/typescript/bin/tsc'),
                '-p',
                'tsconfig.lib.json',
                '--noEmit',
                '--pretty',
                'false',
            ],
            { cwd, env: nativeEnv(root), timeout: 60000 }
        );
    await writeFile(path, good, { flag: 'wx' });
    await compile();
    try {
        await writeFile(
            path,
            good.replace('<span />', '<font face="Arial" />')
        );
        await assert.rejects(compile(), (error) => {
            assert.ok([1, 2].includes(error.code));
            assert.equal(error.stderr, '');
            assert.match(
                error.stdout.trim(),
                /^src\/police\.tsx\(1,27\): error TS2339: Property 'font' does not exist on type '(?:JSX\.)?IntrinsicElements'\.$/
            );
            return true;
        });
    } finally {
        await writeFile(path, good);
    }
    await compile();
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test('C3 — portée et texte ' + profile, async (t) => {
        const { root } = await nativeProduct(t, profile);
        const cwd = join(root, interfaceRoot('app'));
        if (profile === 'react-spa') await fontControl(root, cwd);
        await withSpecs(cwd, profile);
        const boundary = {
            file: 'src/frontiere-nx.ts',
            good: "export * from '@socle/app';\n",
            bad: "export * from '@socle/other';\n",
            expected: {
                ruleId: '@nx/enforce-module-boundaries',
                message:
                    'A project tagged with "app:app" can only depend on libs tagged with "app:app"',
                line: 1,
                column: 1,
            },
        };
        await writeFile(join(cwd, boundary.file), boundary.good, {
            flag: 'wx',
        });
        // ESLint direct lit le graphe mis en cache par Nx dans cette fixture.
        const graph = await run(
            process.execPath,
            [join(root, 'node_modules/nx/dist/bin/nx.js'), 'show', 'projects'],
            { cwd: root, env: nativeEnv(root), timeout: 60000 }
        );
        if (graph.stderr) t.diagnostic(graph.stderr);
        const projects = graph.stdout.split(/\r?\n/);
        for (const name of ['app-interface', 'app-socle', 'other-socle'])
            assert.ok(projects.includes(name), graph.stdout);
        // Un fichier neuf par passage, hors des sources, dans la fixture jetable.
        const reports = await mkdtemp(join(root, 'eslint-reports-'));
        let sequence = 0;
        const eslint = (...args) =>
            run(
                process.execPath,
                [
                    join(root, 'node_modules/eslint/bin/eslint.js'),
                    '--config=eslint.config.mjs',
                    ...args,
                ],
                { cwd, env: nativeEnv(root), timeout: 60000 }
            );
        for (const { file, good, bad, expected } of [
            boundary,
            ...typedCases(profile),
            ...codeCases(profile),
        ]) {
            const path = join(cwd, file);
            async function inspect(source, diagnostic) {
                await writeFile(path, source);
                const report = join(reports, String(++sequence) + '.json');
                const result = await eslint(
                    '--max-warnings=0',
                    '--format=json',
                    '--output-file',
                    report,
                    file
                ).then(
                    (output) => ({ ...output, code: 0 }),
                    (error) => error
                );
                const { code, stdout, stderr } = result;
                if (stdout || stderr) {
                    t.diagnostic(
                        JSON.stringify({
                            profile,
                            file,
                            report,
                            code,
                            stdout,
                            stderr,
                        })
                    );
                }
                if (code !== 0 && code !== 1) throw result;
                const skipped =
                    /No cached ProjectGraph|The rule will be skipped/;
                assert.doesNotMatch(stdout, skipped);
                assert.doesNotMatch(stderr, skipped);
                assert.equal(code, diagnostic ? 1 : 0);
                const parsed = JSON.parse(await readFile(report, 'utf8'));
                checkCode(code, parsed, path, diagnostic);
                if (diagnostic === boundary.expected)
                    assert.equal(
                        parsed[0].messages[0].messageId,
                        'onlyTagsConstraintViolation'
                    );
            }
            if (!file.endsWith('.html')) {
                const { stdout } = await eslint('--print-config', file);
                checkTyped(JSON.parse(stdout));
            }
            await inspect(good);
            try {
                await inspect(bad, expected);
            } finally {
                await writeFile(path, good);
            }
            await inspect(good);
        }
    });
}
