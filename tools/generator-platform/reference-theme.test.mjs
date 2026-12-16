import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkReferenceTheme } from './reference-theme.mjs';

test('référence : les octets et l’ensemble des fichiers doivent rester exacts', async (t) => {
    assert.deepEqual(await checkReferenceTheme(), []);
    const directory = await mkdtemp(join(tmpdir(), 'reference-theme-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    await cp(
        new URL(
            '../../conventions/presentation/reference-theme/',
            import.meta.url
        ),
        directory,
        { recursive: true }
    );
    await writeFile(join(directory, 'theme.css'), 'body {}');
    assert.deepEqual(await checkReferenceTheme(directory), [
        'THEME_REFERENCE_STALE theme.css',
    ]);
    await unlink(join(directory, 'theme.css'));
    await writeFile(join(directory, 'manual.css'), '');
    assert.deepEqual(await checkReferenceTheme(directory), [
        'THEME_REFERENCE_MISSING theme.css',
        'THEME_REFERENCE_EXTRA manual.css',
    ]);
});
