import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
    cpSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
} from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { git, processResult, temporary, write } from './fixtures.mjs';

const source = new URL('../../', import.meta.url);
const canonical = (value) => JSON.stringify(value, null, 2) + '\n';
const digest = (text) => createHash('sha256').update(text).digest('hex');

function fixture(t) {
    const tmp = temporary(t);
    const atelier = join(tmp, 'atelier-web');
    const root = join(tmp, 'projet');
    mkdirSync(join(atelier, 'tools'), { recursive: true });
    for (const path of ['tools/generator-platform', 'node_modules'])
        symlinkSync(fileURLToPath(new URL(path, source)), join(atelier, path));
    mkdirSync(join(atelier, 'tools/projet'));
    cpSync(
        new URL('tools/projet/synchroniser.mjs', source),
        join(atelier, 'tools/projet/synchroniser.mjs')
    );
    cpSync(
        new URL('tools/projet/configuration.mjs', source),
        join(atelier, 'tools/projet/configuration.mjs')
    );
    write(
        atelier,
        'tools/read-service.mjs',
        `
        import { readFileSync, writeFileSync } from 'node:fs';
        const arg = (flag) => process.argv[process.argv.indexOf(flag) + 1];
        const raw = JSON.parse(readFileSync(arg('--openapi'), 'utf8'));
        const operations = Object.entries(raw.paths).flatMap(([path, item]) =>
            Object.keys(item).map(method => ({ path, method: method.toUpperCase() })));
        writeFileSync(arg('--out'), JSON.stringify({
            contract: { id: 'studio' }, services: [{ id: 'studio', evidence: [] }], operations,
        }, null, 2) + '\\n');
    `
    );
    write(
        atelier,
        'tools/compile-backend-contract.mjs',
        `
        import { readFileSync, copyFileSync } from 'node:fs';
        import { join } from 'node:path';
        const arg = (flag) => process.argv[process.argv.indexOf(flag) + 1];
        const web = arg('--target-root');
        if (process.argv.includes('--dry-run')) console.log(JSON.stringify({ plan_id: 'b'.repeat(64) }));
        else {
            const definition = JSON.parse(readFileSync(join(web, arg('--definition')), 'utf8'));
            copyFileSync(join(web, definition.basis.snapshot_uri), join(web, arg('--out')));
        }
    `
    );
    git(atelier, 'init', '-qb', 'main');
    git(atelier, 'add', '.');
    git(atelier, 'commit', '-qm', 'Lecteur factice');
    write(tmp, 'bin/go', '#!/bin/bash\ncat contrat.json\n', 0o755);
    write(
        root,
        '.github/projet.json',
        canonical({
            service: 'studio',
            pile: 'go',
            web_revision: git(atelier, 'rev-parse', 'HEAD'),
        })
    );
    write(root, 'serveur/.atelier-pile', 'go\n');
    write(
        root,
        'web/.atelier/application-workspace.json',
        canonical({ directories: ['apps', 'descriptions'] })
    );
    write(
        root,
        'mobile/suivre-service',
        '#!/bin/bash\nif [[ $3 == --adopter ]]; then cp -- "$2" "moteur/contrats/$1.json"; fi\n',
        0o755
    );
    const server = canonical({ paths: { '/studio': { get: {} } } });
    write(root, 'serveur/contrat.json', server);
    const decision = (decision) =>
        write(
            root,
            'web/descriptions/service/decision.json',
            canonical({
                export_sha256: digest(server),
                decision,
            })
        );
    decision('Lecture revue');
    git(root, 'init', '-qb', 'main');
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'Besoin et contrat de départ');
    const run = (...args) =>
        processResult(
            root,
            [
                process.execPath,
                join(atelier, 'tools/projet/synchroniser.mjs'),
                root,
                ...args,
            ],
            {
                PATH: join(tmp, 'bin') + delimiter + process.env.PATH,
                PROJET_BASE: '',
            }
        );
    const preview = run();
    assert.equal(preview.status, 0, preview.stderr);
    const plan = /^Plan : ([a-f0-9]{64})$/m.exec(preview.stdout);
    assert.ok(plan, preview.stdout);
    return { root, run, decision, plan: plan[1] };
}

test('un plan périmé refuse la publication', (t) => {
    const { root, run, decision, plan } = fixture(t);
    decision('Nouvelle décision');
    const result = run('--appliquer', plan);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Plan modifié/);
    assert.equal(
        existsSync(join(root, 'web/descriptions/service/reference.json')),
        false
    );
});

test('la vérification refuse la perte d’opération et la dérive des projections', (t) => {
    const { root, run, plan } = fixture(t);
    const ok = (result) => assert.equal(result.status, 0, result.stderr);
    const refused = (pattern) => {
        const before = git(root, 'status', '--porcelain');
        const result = run('--verifier');
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, pattern);
        assert.equal(git(root, 'status', '--porcelain'), before);
    };
    ok(run('--appliquer', plan));
    const projection = 'mobile/moteur/contrats/studio.json';
    refused(
        /Projection absente ou non suivie : web\/descriptions\/service\/export.json/
    );

    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'Projections calculées');
    ok(run('--verifier'));
    assert.equal(git(root, 'status', '--porcelain'), '');

    const bytes = readFileSync(join(root, projection), 'utf8');
    write(root, projection, bytes + '\n');
    refused(
        /Projections périmées ou modifiées :\s+mobile\/moteur\/contrats\/studio.json/
    );
    git(root, 'restore', projection);

    rmSync(join(root, projection));
    refused(/Fichier suivi absent : mobile\/moteur\/contrats\/studio.json/);
    git(root, 'restore', projection);

    git(root, 'rm', '--cached', projection);
    refused(
        /Projection absente ou non suivie : mobile\/moteur\/contrats\/studio.json/
    );
    git(root, 'add', projection);

    write(root, 'serveur/contrat.json', canonical({ paths: {} }));
    refused(/Opération perdue : GET \/studio/);
});
