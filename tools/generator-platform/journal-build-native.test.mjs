import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { appManifestPath } from './renderers/external-product-layout.mjs';
import { nativeProduct, nxTarget } from './test-support/native-product.mjs';
import { inspectProduction, pageControl } from './journal-dist.mjs';
import { messages } from './journal-temoins.mjs';

async function proveJournalBuild(t, profile) {
    const { root, files } = await nativeProduct(t, profile);
    const seedPath = Object.keys(files).find(
        (path) =>
            path.startsWith('libs/app-interface/src/pages/') &&
            /page(?:\.component)?\.tsx?$/.test(path)
    );
    assert.ok(
        seedPath && typeof files[seedPath] === 'string',
        'page libre de la fixture absente'
    );
    const manifest = JSON.parse(files[appManifestPath('app')]);
    assert.ok(
        !manifest.generated_files.some(({ path }) => path === seedPath),
        'la page témoin doit rester hors des fichiers scellés'
    );
    const calls = Object.entries(messages).map(
        ([level, message]) => `journal.${level}(${JSON.stringify(message)});`
    );
    const witness = [
        "import * as journal from '@socle/app';",
        `globalThis.performance.mark(${JSON.stringify(pageControl)});`,
        ...calls,
        files[seedPath],
    ].join('\n');
    await writeFile(join(root, seedPath), witness);
    for (const project of ['app-socle', 'app-interface']) {
        const lint = await nxTarget(root, project, 'lint');
        assert.equal(lint.code, 0, lint.output);
    }
    const build = await nxTarget(root, 'app', 'build:production');
    assert.equal(build.code, 0, build.output);
    return inspectProduction(join(root, 'dist/apps/app'));
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(
        `${profile} : messages absents de la sortie de production`,
        { timeout: 240000 },
        async (t) => {
            const result = await proveJournalBuild(t, profile);
            t.diagnostic(
                `${result.scripts} JavaScript, ${result.maps} cartes inspectées`
            );
        }
    );
}
