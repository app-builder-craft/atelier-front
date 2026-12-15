import assert from 'node:assert/strict';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { compileLibraryCandidates } from './core/application-candidate-compiler.mjs';
import { fixtureParent } from './test-support/external-application-fixture.mjs';

test('les candidats se compilent sous une autre racine sans publier le socle', async (t) => {
    const parent = await fixtureParent(t);
    const root = join(parent, 'produit');
    const mounted = join(parent, 'montage');
    const trees = [];
    for (const layer of ['socle', 'interface']) {
        const candidate = '.demo-' + layer + '.candidate';
        const dir = join(root, 'libs', candidate);
        trees.push({
            root: 'libs/demo-' + layer,
            parent: join(root, 'libs'),
            candidate,
        });
        await mkdir(join(dir, 'src'), { recursive: true });
        await writeFile(
            join(dir, 'tsconfig.lib.json'),
            JSON.stringify({
                compilerOptions: {
                    strict: true,
                    types: [],
                    module: 'esnext',
                    moduleResolution: 'bundler',
                    noEmit: true,
                },
                include: ['src/**/*.ts'],
            })
        );
        await writeFile(
            join(dir, 'src/index.ts'),
            layer === 'socle'
                ? 'export const value = 1;'
                : "import { value } from '@socle/demo'; export const result: 1 = value;"
        );
    }
    let calls = 0;
    await compileLibraryCandidates(
        { root, app_name: 'demo', profile: 'react-spa' },
        trees,
        async (_, args) => {
            const config = join(mounted, relative(root, args[2]));
            await rename(root, mounted);
            try {
                assert.ok(!(await readFile(config, 'utf8')).includes(root));
                const parsed = ts.getParsedCommandLineOfConfigFile(
                    config,
                    {},
                    {
                        ...ts.sys,
                        onUnRecoverableConfigFileDiagnostic(d) {
                            assert.fail(String(d.messageText));
                        },
                    }
                );
                assert.deepEqual(
                    parsed.errors.map((d) => d.code),
                    []
                );
                const program = ts.createProgram(
                    parsed.fileNames,
                    parsed.options
                );
                assert.deepEqual(
                    ts.getPreEmitDiagnostics(program).map((d) => d.code),
                    []
                );
                calls++;
            } finally {
                await rename(mounted, root);
            }
        },
        () => 'tsc'
    );
    assert.equal(calls, 2);
});
