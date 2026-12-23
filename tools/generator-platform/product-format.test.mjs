// Première application réelle (F17) : tout ce que l'atelier écrit dans un
// produit, amorces des pages comprises, passe le `format:check` du produit,
// avec la configuration rendue et non celle de l'atelier.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import * as prettier from 'prettier';

import { nativeProduct } from './test-support/native-product.mjs';

for (const profile of ['angular-pwa', 'react-spa'])
    test(`fichiers rendus conformes au format du produit (${profile})`, async (t) => {
        const { root, files } = await nativeProduct(t, profile);
        const configuration = JSON.parse(
            await readFile(join(root, '.prettierrc.json'), 'utf8')
        );
        assert.ok(configuration.overrides.length);
        const refused = [];
        let judged = 0;
        for (const [path, content] of Object.entries(files)) {
            const filepath = join(root, path);
            const { ignored, inferredParser } = await prettier.getFileInfo(
                filepath,
                { ignorePath: join(root, '.prettierignore') }
            );
            // Les entrées sont liées par leur empreinte (A3) : les remettre en
            // forme casserait le lien. Le format du produit ne les juge pas.
            if (path.startsWith('descriptions/')) assert.ok(ignored, path);
            if (ignored || !inferredParser) continue;
            judged += 1;
            const options = await prettier.resolveConfig(filepath);
            if (
                !(await prettier.check(String(content), {
                    ...options,
                    filepath,
                }))
            )
                refused.push(path);
        }
        assert.ok(
            Object.keys(files).some((path) =>
                /^descriptions\/.+\.json$/.test(path)
            )
        );
        assert.deepEqual(refused, []);
        assert.ok(judged > 60, String(judged));
        if (profile === 'angular-pwa')
            assert.ok(
                Object.keys(files).some((path) =>
                    path.endsWith('/page.component.html')
                ),
                'amorce Angular'
            );
    });
