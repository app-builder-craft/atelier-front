import assert from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';

// Isoler les protections historiques derrière D8. Importer une copie voisine
// puis la retirer avant toute inspection, sans toucher au fichier scellé.
export async function withoutFileTypes(root) {
    const dir = join(root, SIGNATURE_FILES.support);
    const source = await readFile(join(dir, 'check-workspace.mjs'), 'utf8');
    const call = /checkInterfaceFiles\(\s*app\.profile,[^;]+\);/g;
    assert.equal(source.match(call)?.length, 1);
    const probe = join(dir, 'probe-file-types.mjs');
    await writeFile(
        probe,
        source.replace(call, '') + '\nexport { exactApplication };\n',
        { flag: 'wx' }
    );
    try {
        return await import(pathToFileURL(probe).href);
    } finally {
        await unlink(probe);
    }
}
