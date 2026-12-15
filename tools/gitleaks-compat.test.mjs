import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scanner = fileURLToPath(new URL('./check-secrets.mjs', import.meta.url));
const fingerprint = createHash('sha256')
    .update('fixture de charte')
    .digest('hex');
const key = 'conventions/presentation/reference-theme/light.tokens.json';

// Le lanceur du dépôt fournit à la fois le binaire épinglé et la vraie
// configuration. Seul l’index de la sonde est visible par git diff --staged.
function scan(t, file, expected, field = key) {
    const root = mkdtempSync(join(tmpdir(), 'compat-scan-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const env = {
        ...process.env,
        GIT_DIR: join(root, '.git'),
        GIT_WORK_TREE: root,
        GIT_INDEX_FILE: join(root, '.git/index'),
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
    };
    const git = (...args) => execFileSync('git', args, { cwd: root, env });
    git('init', '-q');
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
        path,
        JSON.stringify({ [field]: fingerprint }, null, 2) + '\n'
    );
    git('add', '--', file);
    const result = spawnSync(process.execPath, [scanner, '--protect'], {
        env,
        encoding: 'utf8',
    });
    assert.ifError(result.error);
    const log = result.stdout + result.stderr;
    assert.equal(result.status, expected, file + '\n' + log);
    assert.match(
        log,
        expected ? /leaks found: 1\b/ : /no leaks found/,
        file + '\n' + log
    );
}

test('gitleaks : même empreinte admise uniquement sur les lignes et chemins de charte', (t) => {
    scan(t, 'conventions/libraries/angular/t.compat.json', 0);
    scan(t, 'conventions/libraries/react/t.compat.json', 0);
    for (const file of [
        'src/deguise.json',
        'src/conventions/libraries/react/t.compat.json',
        'conventions/libraries/vue/t.compat.json',
        'conventions/libraries/react/autre.json',
    ])
        scan(t, file, 1);
    scan(t, 'conventions/libraries/react/t.compat.json', 1, 'api_token');
});
