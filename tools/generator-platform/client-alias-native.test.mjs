import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { writeFile, mkdir } from 'node:fs/promises';
import {
    nativeProduct,
    nxTarget,
    run,
    nativeEnv,
} from './test-support/native-product.mjs';

for (const profile of ['angular-pwa', 'react-spa'])
    test(
        profile + ' : client réservé à son interface et frontière Nx',
        { timeout: 240000 },
        async (t) => {
            const { root, files } = await nativeProduct(t, profile);
            const ui = 'libs/app-interface';
            const shell = 'apps/app';
            for (const project of [ui, shell]) {
                assert.deepEqual(
                    JSON.parse(files[project + '/project.json'])
                        .implicitDependencies,
                    ['app-socle']
                );
                const { stdout } = await run(
                    process.execPath,
                    [
                        join(root, 'node_modules/typescript/bin/tsc'),
                        '--showConfig',
                        '-p',
                        project +
                            '/tsconfig.' +
                            (project === ui ? 'lib' : 'app') +
                            '.json',
                    ],
                    { cwd: root, env: nativeEnv(root) }
                );
                const { paths } = JSON.parse(stdout).compilerOptions;
                assert.deepEqual(
                    Object.keys(paths).sort(),
                    [
                        '@interface/*',
                        '@socle/*',
                        '@socle-client/app/*',
                        ...(project === shell ? ['@socle-coque/app'] : []),
                    ].sort()
                );
            }
            const dir = join(root, 'libs/app-socle/src/client/books');
            await mkdir(dir, { recursive: true });
            await writeFile(join(dir, 'read.ts'), 'export const read = 1;\n');
            // Avant tout import réel : la seule dépendance implicite doit
            // suffire à inclure les deux consommateurs, et aucune autre appli.
            const { stdout } = await run(
                process.execPath,
                [
                    join(root, 'node_modules/nx/dist/bin/nx.js'),
                    'show',
                    'projects',
                    '--affected',
                    '--files=libs/app-socle/src/client/books/read.ts',
                    '--json',
                ],
                { cwd: root, env: nativeEnv(root) }
            );
            assert.deepEqual(JSON.parse(stdout).sort(), [
                'app',
                'app-interface',
                'app-socle',
            ]);
            const source = join(root, ui, 'src/client-test.ts');
            await writeFile(
                source,
                "export { read } from '@socle-client/app/books/read';\n"
            );
            for (const project of ['app-interface', 'app']) {
                const lint = await nxTarget(root, project, 'lint');
                assert.equal(lint.code, 0, lint.output);
            }
            await writeFile(
                source,
                "export { read } from '../../app-socle/src/client/books/read';\n"
            );
            const mutant = await nxTarget(root, 'app-interface', 'lint');
            assert.notEqual(mutant.code, 0);
            assert.match(mutant.output, /@nx\/enforce-module-boundaries/);
        }
    );
