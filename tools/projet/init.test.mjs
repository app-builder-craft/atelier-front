import assert from 'node:assert/strict';
import {
    cpSync,
    existsSync,
    mkdirSync,
    readFileSync,
    symlinkSync,
} from 'node:fs';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import {
    git,
    processResult,
    temporary,
    write,
    writeModels,
} from './fixtures.mjs';

const besoin =
    '**Confirmé par le propriétaire :** oui, le 2026-12-31 : « je confirme »\n';
const choices = [
    '--web',
    'angular-pwa',
    '--pile',
    'go',
    '--nom',
    'Studio',
    '--android',
    'org.example.studio',
    '--service',
    'studio',
    '--relecteur',
    'relecteur',
    '--github',
    'exemple/studio',
];
const source = new URL('../../', import.meta.url);
const bun = processResult(source, ['which', 'bun']).stdout.trim();

function generators(t) {
    const root = temporary(t);
    const atelier = join(root, 'atelier-web');
    mkdirSync(join(atelier, 'tools'), { recursive: true });
    cpSync(new URL('projet', source), join(atelier, 'projet'));
    for (const path of [
        'tools/projet',
        'tools/generator-platform',
        'node_modules',
    ])
        symlinkSync(new URL(path, source).pathname, join(atelier, path));
    git(atelier, 'init', '-qb', 'main');
    git(atelier, 'add', 'projet');
    git(atelier, 'commit', '-qm', 'Atelier web de test');
    const models = join(root, 'models');
    writeModels(models);
    for (const [repo, side] of [
        ['atelier-server', 'serveur'],
        ['atelier-mobile', 'mobile'],
    ]) {
        const dir = join(root, repo);
        write(
            dir,
            'creer.sh',
            `#!/usr/bin/env bash
set -eu
${side === 'mobile' ? '[[ ${ARRET_MOBILE:-} != oui ]] || exit 3' : ''}
dest="\${@: -1}"
mkdir -- "$dest"
cp -R "$MODELES/${side}/." "$dest"
git -C "$(dirname "$0")" rev-parse HEAD > "$dest/.atelier-revision"
${side === 'serveur' ? 'printf "%s\\n" "$1" > "$dest/.atelier-pile"; touch "$dest/BESOIN.md"' : ''}
`
        );
        git(dir, 'init', '-qb', 'main');
        git(dir, 'add', 'creer.sh');
        git(dir, 'commit', '-qm', 'Générateur factice');
        git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    }
    write(
        root,
        'bin/bun',
        `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
if (args[0] === 'install') process.exit(0);
if (args[1] !== 'prepare:application-workspace') process.exit(3);
if (args.includes('--dry-run')) {
    console.log(JSON.stringify({ plan_id: 'a'.repeat(64) }));
} else if (args[args.indexOf('--apply') + 1] === 'a'.repeat(64)) {
    fs.cpSync(path.join(process.env.MODELES, 'web'), args[args.indexOf('--target-root') + 1], { recursive: true });
} else process.exit(4);
`,
        0o755
    );
    return {
        root,
        config: (name) =>
            processResult(atelier, [
                bun,
                './projet',
                'config',
                join(root, name),
            ]),
        run: (name, args = choices, env = {}) =>
            processResult(
                atelier,
                [bun, './projet', 'init', join(root, name), ...args],
                {
                    MODELES: models,
                    PATH: join(root, 'bin') + delimiter + process.env.PATH,
                    ...env,
                }
            ),
    };
}

test('init refuse les besoins et destinations ambigus avant la première écriture', (t) => {
    const { root, run } = generators(t);
    for (const [name, content, pattern, other] of [
        ['absent', null, /BESOIN.md confirmé/],
        [
            'non',
            '**Confirmé par le propriétaire :** non\n',
            /Confirmation attendue/,
        ],
        ['double', besoin + besoin, /Confirmation attendue/],
        ['occupé', besoin, /Destination occupée/, ['note.txt', 'à conserver']],
        ['ambigu', besoin, /Option ambiguë/],
    ]) {
        mkdirSync(join(root, name));
        if (content !== null) write(root, `${name}/BESOIN.md`, content);
        if (other) write(root, `${name}/${other[0]}`, other[1]);
        const result = run(
            name,
            name === 'ambigu' ? [...choices, '--pile', 'axum'] : choices
        );
        assert.notEqual(result.status, 0, name);
        assert.match(result.stderr, pattern, name);
        assert.equal(existsSync(join(root, name, '.github')), false, name);
        assert.equal(existsSync(join(root, name, '.git')), false, name);
        if (other)
            assert.equal(
                readFileSync(join(root, name, other[0]), 'utf8'),
                other[1]
            );
    }
});

test('init reprend un côté manquant et garde les choix ainsi que les fichiers existants', (t) => {
    const { root, run, config } = generators(t);
    write(root, 'projet/BESOIN.md', besoin);
    const interrupted = run('projet', choices, { ARRET_MOBILE: 'oui' });
    assert.notEqual(interrupted.status, 0);
    assert.match(interrupted.stderr, /Étape arrêtée : bash/);
    assert.equal(existsSync(join(root, 'projet/mobile')), false);
    const revision = readFileSync(
        join(root, 'projet/serveur/.atelier-revision'),
        'utf8'
    );
    write(root, 'projet/serveur/personnalisation', 'à conserver');

    const changed = choices.map((choice) =>
        choice === 'Studio' ? 'Autre studio' : choice
    );
    const rejected = run('projet', changed);
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /La reprise exige les choix/);
    assert.equal(existsSync(join(root, 'projet/mobile')), false);

    const preview = run('projet');
    assert.notEqual(preview.status, 0);
    assert.match(preview.stderr, /Relisez le plan web/);
    assert.equal(existsSync(join(root, 'projet/web')), false);
    const { plan_id: plan } = JSON.parse(preview.stdout);
    const applied = run('projet', [...choices, '--plan-web', plan]);
    assert.equal(applied.status, 0, applied.stderr);
    assert.equal(run('projet').status, 0);
    assert.equal(
        readFileSync(join(root, 'projet/serveur/.atelier-revision'), 'utf8'),
        revision
    );
    assert.equal(
        readFileSync(join(root, 'projet/serveur/personnalisation'), 'utf8'),
        'à conserver'
    );
    assert.equal(readFileSync(join(root, 'projet/BESOIN.md'), 'utf8'), besoin);
    assert.ok(existsSync(join(root, 'projet/.github/workflows/projet.yml')));

    const product = join(root, 'projet');
    const updates = () =>
        parse(
            readFileSync(join(product, '.github/dependabot.yml'), 'utf8')
        ).updates.find((update) => update.directory === '/web');
    assert.deepEqual(updates(), {
        'package-ecosystem': 'bun',
        directory: '/web',
        schedule: { interval: 'weekly' },
        ignore: [
            { 'dependency-name': '@angular/core' },
            { 'dependency-name': 'nx' },
        ],
    });
    write(
        product,
        'web/package.json',
        JSON.stringify({ dependencies: { 'bibliotheque-app': '1.0.0' } })
    );
    write(
        product,
        'web/.atelier/application-workspace.json',
        JSON.stringify({
            review_owner: 'relecteur',
            github_repository: 'exemple/studio',
            packages: { nx: {}, 'nouvel-outil-atelier': {} },
        })
    );
    const refreshed = config('projet');
    assert.equal(refreshed.status, 0, refreshed.stderr);
    assert.deepEqual(updates().ignore, [
        { 'dependency-name': 'nouvel-outil-atelier' },
        { 'dependency-name': 'nx' },
    ]);
});
