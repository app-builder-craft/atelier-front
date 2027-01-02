import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    mkdirSync,
    mkdtempSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { stringify } from 'yaml';
import { SIGNATURE_FILES } from '../generator-platform/core/atelier-signature.mjs';

export function temporary(t) {
    const root = mkdtempSync(join(realpathSync(tmpdir()), 'essais-projet-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

export function write(root, path, value, mode) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value, { mode });
}

export function processResult(cwd, [program, ...args], env = {}) {
    const result = spawnSync(program, args, {
        cwd,
        encoding: 'utf8',
        env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_AUTHOR_NAME: 'Essai',
            GIT_AUTHOR_EMAIL: 'essai@example.invalid',
            GIT_COMMITTER_NAME: 'Essai',
            GIT_COMMITTER_EMAIL: 'essai@example.invalid',
            TZ: 'UTC',
            ...env,
        },
        timeout: 20_000,
    });
    assert.ifError(result.error);
    return result;
}

export function git(root, ...args) {
    const result = processResult(root, ['git', ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
}

export const modeles = {
    garde: 'name: Garde\njobs:\n  garde:\n    env:\n      SERVICE: . # modèle\n',
    checkout: { uses: 'actions/checkout@fixture', with: { 'fetch-depth': 0 } },
    java: { uses: 'actions/setup-java@fixture' },
    node: { uses: 'actions/setup-node@fixture' },
    bun: { uses: 'oven-sh/setup-bun@fixture' },
    outils: { uses: './.github/actions/outils', with: { service: '.' } },
    verifier: { uses: './.github/actions/verifier', with: { service: '.' } },
};

export function writeModels(root, pile = 'go') {
    const yaml = (path, value) => write(root, path, stringify(value));
    const step = (script) => ({ run: script });
    const { checkout, java, node, bun, outils, verifier, garde } = modeles;
    yaml('serveur/.github/workflows/verify.yml', {
        jobs: {
            verify: {
                'runs-on': `serveur-${pile}`,
                steps: [checkout, outils, verifier],
            },
        },
    });
    yaml('mobile/.github/workflows/verify.yml', {
        jobs: {
            verify: {
                'runs-on': 'mobile',
                steps: [checkout, java, step('./verifier')],
            },
        },
    });
    yaml('web/.github/workflows/verify.yml', {
        jobs: {
            'product-verify': {
                'runs-on': 'web',
                steps: [
                    checkout,
                    step('# Séparez la modification\n.github/*) controls'),
                    node,
                    bun,
                    step('bun run verify'),
                ],
            },
        },
    });
    write(root, 'serveur/.github/workflows/garde.yml', garde);
    write(root, 'web/.github/workflows/versions-atelier.yml', 'name: Veille\n');
    write(root, 'web/.github/CODEOWNERS', '* @relecteur\n');
    write(
        root,
        `web/${SIGNATURE_FILES.workspaceManifest}`,
        JSON.stringify({
            review_owner: 'relecteur',
            github_repository: 'exemple/studio',
            packages: { nx: {}, '@angular/core': {} },
        })
    );
    write(root, 'web/.gitleaks.toml', '[extend]\nuseDefault = true\n');
    yaml('mobile/.github/dependabot.yml', {
        updates: [{ 'package-ecosystem': 'gradle', directory: '/' }],
    });
    yaml('serveur/.github/dependabot.yml', {
        updates: [
            {
                'package-ecosystem': {
                    go: 'gomod',
                    aspnet: 'nuget',
                    axum: 'cargo',
                }[pile],
                directory: '/',
            },
            {
                'package-ecosystem': 'github-actions',
                directories: ['/', '/.github/actions/verifier'],
            },
        ],
    });
    write(
        root,
        'serveur/.github/actions/verifier/action.yml',
        'name: Vérification\n'
    );
}
