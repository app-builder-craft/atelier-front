// Première application réelle (F19) : une page React importe sa feuille
// (`import './page.css'`), la règle de fichiers l'admet et le typage aussi,
// sans déclaration écrite par l'auteur. La déclaration rendue n'ouvre rien
// d'autre.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { interfaceRoot } from './core/socle-names.mjs';
import {
    nativeEnv,
    nativeProduct,
    run,
} from './test-support/native-product.mjs';

const VIEW = 'export function Vue() {\n    return <p className="vue" />;\n}\n';

test('React : la feuille d’une page se typecheck, et elle seule', async (t) => {
    const { root } = await nativeProduct(t, 'react-spa');
    const ui = join(root, interfaceRoot('app'));
    await writeFile(join(ui, 'src/vue.css'), '.vue {\n    display: grid;\n}\n');
    const typecheck = async (header) => {
        await writeFile(join(ui, 'src/vue.tsx'), header + VIEW);
        const { stdout } = await run(
            process.execPath,
            [
                join(root, 'node_modules/typescript/bin/tsc'),
                '-p',
                'tsconfig.lib.json',
                '--noEmit',
                '--pretty',
                'false',
            ],
            { cwd: ui, env: nativeEnv(root), timeout: 120_000 }
        ).catch((error) => {
            if (typeof error.code !== 'number') throw error;
            return error;
        });
        return [...stdout.matchAll(/^(\S+)\(.*?error (TS\d+)/gm)].map(
            ([, file, code]) => `${file} ${code}`
        );
    };
    assert.deepEqual(await typecheck("import './vue.css';\n"), []);
    for (const [header, code] of [
        // Une feuille n'exporte rien.
        ["import { vue } from './vue.css';\nvoid vue;\n", 'TS2305'],
        // Autre préprocesseur, module absent, forme de Vite, entrée de coque.
        ["import './vue.scss';\n", 'TS2882'],
        ["import './absent';\n", 'TS2882'],
        ["import texte from './vue.css?raw';\nvoid texte;\n", 'TS2307'],
        ["import '@socle-coque/app';\n", 'TS2882'],
    ])
        assert.deepEqual(
            await typecheck(header),
            [`src/vue.tsx ${code}`],
            code
        );
});
