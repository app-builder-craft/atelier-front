import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (process.argv.length > 2) {
    console.error('SELECTION_PARTIELLE : verify joue la suite entière');
    process.exit(1);
}

const node = process.execPath;
const env = { ...process.env, NX_DAEMON: 'false', NX_NO_CLOUD: 'true' };
const run = (command, ...args) =>
    execFileSync(command, args, { env, stdio: 'inherit' });
const bun = (script) => run('bun', 'run', script);

function versions() {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    assert.equal(
        process.versions.node,
        readFileSync('.nvmrc', 'utf8').trim(),
        'Version de Node'
    );
    assert.equal(
        'bun@' +
            execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim(),
        pkg.packageManager,
        'Version de Bun'
    );
}

function applicationTypes() {
    run(
        node,
        'node_modules/nx/dist/bin/nx.js',
        'run-many',
        '-t',
        'typecheck',
        '--skipNxCache'
    );
    for (const entry of readdirSync('apps', { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const root = 'apps/' + entry.name;
        const app = JSON.parse(
            readFileSync(root + '/__APP_MANIFEST__', 'utf8')
        );
        if (app.profile === 'angular-pwa')
            run(
                node,
                'node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js',
                '-p',
                root + '/tsconfig.app.json',
                '--noEmit'
            );
    }
}

const steps = [
    ['versions', versions],
    [
        'secrets',
        () =>
            run(
                node,
                fileURLToPath(new URL('./scan-history.mjs', import.meta.url))
            ),
    ],
    ['check:workspace', () => bun('check:workspace')],
    ['format', () => bun('format:check')],
    ['lint', () => bun('lint')],
    ['types application', applicationTypes],
    [
        'types tsconfig.e2e.json',
        () =>
            run(
                node,
                'node_modules/typescript/bin/tsc',
                '-p',
                'tsconfig.e2e.json'
            ),
    ],
    ['tests', () => bun('test')],
    ['construction', () => bun('build')],
    ['test:pages', () => bun('test:pages')],
];

for (const [name, check] of steps) {
    console.log(`[verify] ${name}`);
    try {
        check();
    } catch (error) {
        console.error(`[verify] Échec : ${name} — ${error.message}`);
        process.exitCode = error.status || 1;
        break;
    }
}
