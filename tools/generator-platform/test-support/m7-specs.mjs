import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { interfaceRoot } from '../core/socle-names.mjs';
import { bindInterface } from '../renderers/client-bundle-config.mjs';
import { libraryTsconfigs } from '../renderers/external-product-layout.mjs';

// La première spec est créée au lot 7. Ici, seuls les fichiers de la
// fixture reçoivent la variante de la bibliothèque qui porte des specs.
export async function withSpecs(cwd, profile) {
    const configs = libraryTsconfigs({
        profile,
        specs: true,
        root: interfaceRoot('app'),
        layer: 'interface',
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
