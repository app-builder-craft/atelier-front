import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { checkPrerequisites } from './core/interface-rules.mjs';
import { interfaceRoot, RELAY_API_PREFIX } from './core/socle-names.mjs';
import {
    nativeEnv,
    nativeProduct,
    run,
} from './test-support/native-product.mjs';
import { checkStyle, styleCases } from './test-support/m7-style-cases.mjs';
import { disabledHex, sourceCases } from './test-support/m7-source-cases.mjs';
import { checkStyleMutations } from './test-support/m7-style-mutations.mjs';

for (const profile of ['angular-pwa', 'react-spa']) {
    test('C4 — repère et couleur ' + profile, async (t) => {
        await checkPrerequisites(4);
        const { root } = await nativeProduct(t, profile);
        const cwd = join(root, interfaceRoot('app'));
        async function inspect(
            row,
            source,
            diagnostic,
            config = 'stylelint.config.mjs'
        ) {
            const path = join(cwd, row.file);
            await writeFile(path, source);
            try {
                const result = await run(
                    process.execPath,
                    [
                        join(root, 'node_modules/stylelint/bin/stylelint.mjs'),
                        '--config=' + config,
                        '--formatter=json',
                        row.file,
                    ],
                    { cwd, env: nativeEnv(root), timeout: 60000 }
                ).then(
                    (output) => ({ ...output, code: 0 }),
                    (error) => {
                        if (error.code !== 2) throw error;
                        return error;
                    }
                );
                const reports = JSON.parse(result.stderr);
                checkStyle(result.code, reports, path, diagnostic);
                return [result.code, reports];
            } finally {
                if (source !== row.good) await writeFile(path, row.good);
            }
        }
        const rows = [
            ...styleCases(profile),
            ...sourceCases(profile, RELAY_API_PREFIX),
        ];
        for (const row of [...rows, disabledHex()]) {
            await inspect(row, row.good);
            if (!row.bad) continue;
            await inspect(row, row.bad, row.expected);
            await inspect(row, row.good);
        }
        await checkStyleMutations(cwd, rows, inspect);
    });
}
