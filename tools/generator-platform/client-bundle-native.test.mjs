import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { unlink, writeFile, mkdir, readFile, readdir } from 'node:fs/promises';
import {
    nativeProduct,
    nxTarget,
    run,
    nativeEnv,
} from './test-support/native-product.mjs';
import {
    measureVite,
    measureAngular,
    checkPage,
} from './proof-support/client-bundle-proof.mjs';
import { viteEvidencePlugin } from './renderers/client-bundle-config.mjs';
for (const domain of ['observatory', 'equipment-hire'])
    for (const profile of ['angular-pwa', 'react-spa'])
        test(
            domain +
                ' ' +
                profile +
                ' : chargement du client sur la seule page différée',
            { timeout: 240000 },
            async (t) => {
                const { root, files } = await nativeProduct(t, profile, {
                    domain,
                    session: true,
                });
                const put = (path, source) =>
                    writeFile(join(root, path), source);
                const page = Object.keys(files).find(
                    (p) =>
                        p.startsWith('libs/app-interface/src/pages/') &&
                        /page(?:\.component)?\.tsx?$/.test(p)
                );
                assert.ok(page);
                for (const name of ['books', 'unused', 'models'])
                    await mkdir(join(root, 'libs/app-socle/src/client', name), {
                        recursive: true,
                    });
                await put(
                    'libs/app-socle/src/client/models/shared.ts',
                    'export const shared=()=>document.title;\n'
                );
                await put(
                    'libs/app-socle/src/client/books/read.ts',
                    "import {shared} from '../models/shared';\nexport function read(){document.documentElement.dataset['books']=shared();}\n"
                );
                await put(
                    'libs/app-socle/src/client/unused/read.ts',
                    "export function unused(){document.title='unrelated';}\n"
                );
                await put(
                    page,
                    "import {read} from '@socle-client/app/books/read';\nread();\n" +
                        files[page]
                );
                const table = (project) =>
                    JSON.parse(files[project]).compilerOptions.paths;
                const shellPaths = table('apps/app/tsconfig.json');
                assert.ok(!Object.hasOwn(shellPaths, '@socle-client/app/*'));
                assert.deepEqual(table('apps/app/tsconfig.app.json'), {
                    ...shellPaths,
                    ...table('libs/app-interface/tsconfig.json'),
                });
                assert.ok(
                    !Object.hasOwn(files, 'apps/app/tsconfig.bundle.json')
                );
                const project = JSON.parse(files['apps/app/project.json']);
                const { targets } = project;
                const angular = profile === 'angular-pwa';
                let bundles;
                if (angular) {
                    bundles = ['bundle:production'];
                } else {
                    const config = 'apps/app/vite.config.mts';
                    await put(
                        config,
                        files[config]
                            .replace(
                                'plugins: [',
                                'plugins: [' + viteEvidencePlugin + ','
                            )
                            .replace('build: {', 'build: {manifest:true,')
                    );
                    bundles = targets.build.dependsOn.filter((name) =>
                        name.startsWith('bundle-')
                    );
                }
                if (angular) {
                    await run(
                        process.execPath,
                        [
                            join(
                                root,
                                'node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js'
                            ),
                            '-p',
                            'apps/app/tsconfig.app.json',
                            '--noEmit',
                        ],
                        { cwd: root, env: nativeEnv(root) }
                    );
                } else {
                    const check = await nxTarget(root, 'app', 'typecheck');
                    assert.equal(check.code, 0, check.output);
                    assert.ok(bundles.includes('bundle-fr'));
                    assert.ok(bundles.length > 1);
                    bundles = bundles.map((name) => name + ':production');
                }
                const shell = join(root, 'apps/app/src/forbidden.ts');
                await writeFile(
                    shell,
                    "export {read} from '@socle-client/app/books/read';\n"
                );
                const mutant = await nxTarget(root, 'app', 'lint');
                assert.notEqual(mutant.code, 0, mutant.output);
                assert.match(mutant.output, /no-restricted-imports/);
                await writeFile(
                    shell,
                    "export {read} from '../../../libs/app-socle/src/client/books/read';\n"
                );
                const relative = await nxTarget(root, 'app', 'lint');
                assert.notEqual(relative.code, 0, relative.output);
                assert.match(relative.output, /@nx\/enforce-module-boundaries/);
                await unlink(shell);
                for (const target of bundles) {
                    const build = await nxTarget(
                        root,
                        'app',
                        target,
                        angular ? ['--stats-json'] : []
                    );
                    assert.equal(build.code, 0, build.output);
                    const dist = join(root, 'dist/apps/app');
                    const paths = await readdir(dist, { recursive: true });
                    let result;
                    if (angular) {
                        const stats = JSON.parse(
                            await readFile(
                                join(
                                    dist,
                                    paths.find((p) => p.endsWith('stats.json'))
                                )
                            )
                        );
                        const entries = Object.keys(stats.outputs).filter(
                            (p) =>
                                /(^|\/)(main|polyfills|styles)(-|\.)/.test(p) &&
                                /\.(js|css)$/.test(p)
                        );
                        result = measureAngular(stats, entries);
                    } else {
                        const manifest = paths.find((p) =>
                            p.endsWith('.vite/manifest.json')
                        );
                        result = await measureVite(
                            join(
                                dist,
                                manifest.slice(0, -'.vite/manifest.json'.length)
                            )
                        );
                        assert.ok(
                            !(await readdir(dist, { recursive: true })).some(
                                (p) => p.includes('.vite/')
                            )
                        );
                    }
                    const pages = [...result.deferred].filter(
                        ([, data]) => data.modules.length > 0
                    );
                    assert.equal(pages.length, 1);
                    checkPage(result, pages[0][0], 'books');
                    t.diagnostic(
                        JSON.stringify([
                            target,
                            result.initial.size,
                            pages[0][1].size,
                            pages[0][1].modules,
                        ])
                    );
                }
            }
        );
