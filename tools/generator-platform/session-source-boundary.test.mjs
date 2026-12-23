import { withoutFileTypes } from './test-support/interface-file-mutant.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile, unlink, copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { TOOLS_ROOT } from './test-support/external-application-fixture.mjs';
import { interfaceRoot } from './core/socle-names.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';

const forge =
    "// Fichier libre de l'interface (zone src/). Aucun spécifieur littéral d'import.\nconst modules = import.meta.glob('../../../app-socle/src/session/operation-access.ts', { eager: true });\nexport const forge = Object.values(modules)[0].declareOperation;\n";
const types =
    'export declare const forge: (binding: {\n    contract_id: string;\n    service_id: string;\n    operation_id: string;\n    method: string;\n    path: string;\n    security_scheme_id: string;\n}) => object;\n';
for (const profile of ['angular-pwa', 'react-spa'])
    test(
        profile + ' : check-socle refuse le glob Vite dans la zone libre',
        async (t) => {
            const { root, shell } = await sessionApp(
                t,
                'observatory',
                undefined,
                profile
            );
            // La fixture installe les métadonnées et les exécutables. Compléter le
            // module effectivement importé par check-workspace, sans lien hors produit.
            const ts = 'node_modules/typescript/lib/typescript.js';
            await mkdir(dirname(join(root, ts)), { recursive: true });
            await copyFile(join(TOOLS_ROOT, ts), join(root, ts));
            const check = () =>
                spawnSync(
                    process.execPath,
                    [
                        SIGNATURE_FILES.support + '/check-socle.mjs',
                        '--app',
                        shell.appName,
                    ],
                    { cwd: root, encoding: 'utf8' }
                );
            const ok = check();
            assert.equal(ok.status, 0, ok.stderr);
            const folder = join(root, interfaceRoot(shell.appName), 'src/evil');
            await mkdir(folder, { recursive: true });
            const legacy = await withoutFileTypes(root);
            await mkdir(join(folder, 'node_modules'));
            const glob = 'import.meta interdit dans une interface';
            const healthy = async () => {
                const result = check();
                assert.equal(result.status, 0, result.stderr);
                await legacy.checkWorkspace();
            };
            await healthy();
            async function fault(name, content, previous) {
                const file = join(folder, name);
                const path = interfaceRoot(shell.appName) + '/src/evil/' + name;
                await writeFile(file, content, { flag: 'wx' });
                try {
                    const result = check();
                    assert.equal(result.status, 1, name);
                    const reason =
                        name === 'forge.ts'
                            ? glob
                            : 'INTERFACE_FILE_TYPE ' + path;
                    assert.ok(
                        result.stderr.includes(reason + '.'),
                        result.stderr
                    );
                    if (previous)
                        await assert.rejects(legacy.checkWorkspace(), {
                            message: previous === glob ? glob : previous + path,
                        });
                    else await legacy.checkWorkspace();
                } finally {
                    await unlink(file);
                }
                await healthy();
            }
            await fault('forge.d.ts', types);
            await fault('forge.js', forge, glob);
            await fault('node_modules/hidden.js', forge, glob);
            await fault('forge.ts', forge, glob);
            await fault(
                'sansext.d.ts',
                'export declare const forge: (binding: { contract_id: string; service_id: string; operation_id: string; method: string; path: string; security_scheme_id: string }) => object;\n'
            );
            for (const name of ['sansext', 'majuscule.JS', 'forge.unknown'])
                await fault(
                    name,
                    "const modules = import.meta.glob('../../../app-socle/src/session/operation-access.ts', { eager: true });\nexport const forge = Object.values(modules)[0].declareOperation;\n",
                    'Extension de source inconnue : '
                );
        }
    );
