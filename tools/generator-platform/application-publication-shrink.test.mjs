// Une génération qui produit moins de fichiers que la précédente se republie :
// les anciens fichiers que la précédente avait déclarés, et eux seuls, sont
// retirés. Rien d'inexpliqué ne disparaît ni ne reste.
import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { verifyApplicationOwnership } from './core/application-ownership.mjs';
import { planApplicationPublication } from './core/application-publication.mjs';
import { actionOutputRoot } from './core/external-publication-paths.mjs';
import {
    publication,
    publish,
    readManifest,
    sessionApp,
} from './test-support/external-publication-fixture.mjs';

// Une génération fictive : ses fichiers, déclarés par son manifeste.
function generation(product, names, extra = {}) {
    const base = actionOutputRoot(product.shell.appName, 'fictive');
    const files = Object.fromEntries(
        names.map((name) => [
            `${base}/src/${name}.ts`,
            `export {}; // ${name}\n`,
        ])
    );
    const declared = names.map((name) => ({ path: `src/${name}.ts` }));
    files[`${base}/generation-manifest.json`] =
        JSON.stringify({ files: declared }, null, 4) + '\n';
    return {
        ...publication(product, { ...files, ...extra }),
        omitUnchanged: true,
        coveredPrefix: `${base}/`,
    };
}
const at = (product, name) =>
    join(
        product.root,
        actionOutputRoot(product.shell.appName, 'fictive'),
        `src/${name}.ts`
    );
const exists = (path) =>
    access(path).then(
        () => true,
        () => false
    );

test('une génération plus courte retire ses anciens fichiers, et peut les remettre', async (t) => {
    const product = await sessionApp(t, 'observatory');
    await publish(generation(product, ['a', 'b', 'c']));
    const shorter = generation(product, ['a']);
    const plan = await planApplicationPublication(shorter);
    assert.deepEqual(
        plan.changes.map(({ path, change }) => [
            path.split('/').at(-1),
            change,
        ]),
        [
            ['generation-manifest.json', 'replaced'],
            ['b.ts', 'removed'],
            ['c.ts', 'removed'],
        ]
    );
    for (const { change, before, sha256 } of plan.changes)
        if (change === 'removed') {
            assert.match(before.sha256, /^[a-f0-9]{64}$/);
            assert.equal(sha256, undefined);
        }
    // Un échec après l'échange rend l'arbre d'avant.
    await assert.rejects(
        publish(shorter, {
            phase: (name) => {
                if (name === 'published') throw new Error('arrêt');
            },
        }),
        /arrêt/
    );
    assert.equal(await exists(at(product, 'b')), true);
    await publish(shorter);
    assert.deepEqual(
        await Promise.all(['a', 'b', 'c'].map((n) => exists(at(product, n)))),
        [true, false, false]
    );
    const manifest = await readManifest(product);
    const { published } = verifyApplicationOwnership(
        manifest,
        manifest.ownership.workspace_id
    );
    assert.equal(
        [...published].some((path) => path.endsWith('/b.ts')),
        false
    );
    await publish(generation(product, ['a', 'b']));
    assert.equal(await exists(at(product, 'b')), true);
});

test('un fichier que la génération précédente ne déclare pas bloque la republication', async (t) => {
    const product = await sessionApp(t, 'equipment-hire');
    await publish(generation(product, ['a', 'b']));
    const base = actionOutputRoot(product.shell.appName, 'fictive');
    await publish(
        publication(product, { [`${base}/extra.ts`]: 'export {};\n' })
    );
    await assert.rejects(
        planApplicationPublication(generation(product, ['a'])),
        /publication would leave an unexplained file/
    );
});

test('un ancien fichier modifié à la main n’est jamais retiré', async (t) => {
    const product = await sessionApp(t, 'observatory');
    await publish(generation(product, ['a', 'b']));
    const path = at(product, 'b');
    await writeFile(path, (await readFile(path, 'utf8')) + '// main\n');
    await assert.rejects(
        planApplicationPublication(generation(product, ['a']))
    );
    assert.match(await readFile(path, 'utf8'), /main/);
});
