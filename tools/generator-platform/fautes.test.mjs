import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { catalogue } from './product-support/fautes.mjs';
import {
    renderPagesWorkspace,
    FAULTS_COMMAND,
} from './renderers/pages-produit.mjs';
import { fixtureGit, initFixtureRepo } from '../test-support/fixture-git.mjs';

const path = 'libs/temoin-interface/src/page.ts';
const source = 'première ligne\nseconde ligne\nabcde\naaaa\n';
const fault = {
    numero: 1,
    groupe: 1,
    fichier: path,
    origine: 'première ligne',
    fautif: 'ligne déplacée',
    regle: 'Garder l’ordre.',
    effet: 'L’ordre change.',
    gravite: 'moyenne',
};
const list = (...entries) => JSON.stringify(entries);

function temporary(t) {
    const root = fs.mkdtempSync(
        join(fs.realpathSync(tmpdir()), 'test-fautes-')
    );
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return root;
}

function write(root, file, content) {
    const dest = join(root, file);
    fs.mkdirSync(dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
}

test('Valide les origines uniques et refuse les listes ambiguës', (t) => {
    const root = temporary(t);
    write(root, path, source);
    write(root, 'libs/temoin-interface/src/essais/aide.ts', source);
    fs.symlinkSync('page.ts', join(root, dirname(path), 'lien.ts'));
    const parse = (...entries) => catalogue(list(...entries), root);
    assert.equal(parse(fault).get(1)[0].fautif, fault.fautif);
    assert.equal(parse(fault, { ...fault, numero: 2, groupe: 2 }).size, 2);
    assert.equal(parse({ ...fault, fautif: '' }).get(1)[0].fautif, '');
    const refus = [
        [{ origine: 'introuvable' }, /origine absente/],
        [{ origine: 'aaa' }, /origine répétée/],
        [{ fautif: fault.origine }, /identique/],
        [{ fichier: '../page.ts' }, /hors interface/],
        [{ fichier: '/libs/temoin-interface/src/page.ts' }, /hors interface/],
        [{ fichier: 'libs/temoin-interface/src/../page.ts' }, /interdit/],
        [
            { fichier: 'libs/temoin-interface/src/essais/aide.ts' },
            /essai interdit/,
        ],
        [
            { fichier: 'libs/temoin-interface/src/page.e2e.ts' },
            /essai interdit/,
        ],
        [{ fichier: 'libs/temoin-interface/src/lien.ts' }, /lien/],
        [{ fichier: 'libs/temoin-interface/src/absent.ts' }, /absent/],
        [{ gravite: 'mineure' }, /gravité/],
        [{ regle: '' }, /regle/],
        [{ groupe: 5 }, /groupe/],
    ];
    for (const [patch, match] of refus)
        assert.throws(() => parse({ ...fault, ...patch }), match);
    assert.throws(() => parse(fault, fault), /numéro répété/);
    assert.throws(
        () => parse(fault, { ...fault, numero: 2, origine: 'ligne\nseconde' }),
        /recouvrent/
    );
    assert.throws(() => parse(...Array(25).fill(fault)), /24 fautes/);
    assert.throws(() => parse(), /24 fautes/);
    const wide = Array.from({ length: 7 }, (_, i) => 'marque ' + i + ';');
    write(root, path, wide.join('\n'));
    assert.throws(
        () =>
            parse(
                ...wide.map((origine, i) => ({
                    ...fault,
                    numero: i + 1,
                    origine,
                }))
            ),
        /six fautes/
    );
});

const fakeBun = `#!${process.execPath}
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { basename } = require('node:path');
const passage = basename(process.cwd());
const script = process.argv[2] === 'install' ? 'install' : process.argv[3];
fs.appendFileSync(process.env.FAUTES_LOG, passage + ':' + script + '\\n');
if (script === 'build' && passage === '2' && process.env.FAUTES_MODE === 'build') process.exit(1);
if (script === 'lint' && passage === '2' && process.env.FAUTES_MODE === 'lint') process.exit(1);
if (script !== 'test:pages') process.exit(0);
if (['interruption', 'limite'].includes(process.env.FAUTES_MODE) && passage === '2') {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
    process.on('SIGTERM', () => child.once('exit', () => process.exit(1)));
    if (process.env.FAUTES_MODE === 'interruption') console.log('ENFANT ' + child.pid);
} else {
    (async () => {
        if (process.env.FAUTES_MODE === 'temps' && passage === 'temoin')
            await new Promise((finish) => setTimeout(finish, 1100));
        const source = fs.readFileSync('${path}', 'utf8');
        const failed = source.includes('ligne déplacée') || process.env.FAUTES_MODE === 'temoin';
        if (passage === '1' && !source.includes('ligne déplacée\\nligne raccourcie')) process.exit(79);
        if (passage === '2' && !source.includes('première ligne\\nvariation invisible')) process.exit(79);
        const title = process.env.FAUTES_PROFILE + ':Ordre des lignes';
        const test = { status: failed ? 'failed' : 'passed', retry: 0 };
        if (failed) test.premierMessage = '\\x1b[31mOrdre attendu | ligne 1\\x1b[0m';
        const erreursBanc = process.env.FAUTES_MODE === 'banc' && passage === '2' ? ['Chromium indisponible'] : [];
        fs.mkdirSync('tmp/pages', { recursive: true });
        fs.writeFileSync('tmp/pages/bilan.json', JSON.stringify({
            ok: !failed, status: test.status, erreursBanc,
            due: [{ title }], finished: { [title]: [test] },
        }));
        process.exit(failed ? 1 : 0);
    })();
}
`;

async function fixture(t, profile) {
    const base = temporary(t);
    const root = join(base, 'produit');
    const copies = join(base, 'copies');
    fs.mkdirSync(copies);
    const bin = join(base, 'bin');
    write(bin, 'bun', fakeBun);
    fs.chmodSync(join(bin, 'bun'), 0o755);
    const [, script] = FAULTS_COMMAND.split(' ');
    const rendered = await renderPagesWorkspace([profile]);
    write(root, script, rendered[script]);
    write(root, '.gitignore', 'tmp/\n');
    write(root, path, source);
    initFixtureRepo(root);
    fixtureGit(root, ['add', '-A']);
    fixtureGit(root, ['commit', '-qm', 'test: témoin']);
    const entries = list(
        fault,
        {
            ...fault,
            numero: 2,
            origine: 'seconde ligne',
            fautif: 'ligne raccourcie',
        },
        {
            ...fault,
            numero: 3,
            groupe: 2,
            origine: 'seconde ligne',
            fautif: 'variation invisible',
        }
    );
    const file = join(base, 'fautes.json');
    fs.writeFileSync(file, entries);
    const log = join(base, 'phases');
    const launch = async (mode, ...args) => {
        const child = spawn(process.execPath, [script, file, ...args], {
            cwd: root,
            env: {
                ...process.env,
                PATH: bin + ':' + process.env.PATH,
                TMPDIR: copies,
                FAUTES_PROFILE: profile,
                FAUTES_MODE: mode,
                FAUTES_LOG: log,
            },
            stdio: ['ignore', 'pipe', 'pipe'],
            signal: AbortSignal.timeout(15000),
        });
        let stdout = '';
        let stderr = '';
        let nested;
        child.stdout.setEncoding('utf8').on('data', (chunk) => {
            stdout += chunk;
            const marker = /ENFANT (\d+)\n/.exec(stdout);
            if (marker && !nested) {
                nested = Number(marker[1]);
                child.kill('SIGINT');
            }
        });
        child.stderr.setEncoding('utf8').on('data', (chunk) => {
            stderr += chunk;
        });
        const [code] = await once(child, 'close');
        const dir = stdout.split('\n')[0];
        const read = (name) => fs.readFileSync(join(dir, name), 'utf8');
        return {
            code,
            stdout,
            stderr,
            nested,
            result: dir ? JSON.parse(read('bilan.json')) : undefined,
            table: dir ? read('bilan.md') : undefined,
            phases: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '',
        };
    };
    const unchanged = () => {
        assert.equal(fs.readFileSync(join(root, path), 'utf8'), source);
        assert.equal(fixtureGit(root, ['status', '--porcelain']), '');
        assert.deepEqual(fs.readdirSync(copies), []);
    };
    return { root, entries, launch, unchanged };
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`Déroulé entier sur un témoin ${profile} avec un faux lanceur`, async (t) => {
        const { root, entries, launch, unchanged } = await fixture(t, profile);
        const { code, stderr, phases, result, table, stdout } =
            await launch('normal');
        assert.equal(code, 0, stderr);
        assert.match(stdout, /Durée totale estimée/);
        assert.equal(result.commit, fixtureGit(root, ['rev-parse', 'HEAD']));
        assert.equal(
            result.sha256,
            createHash('sha256').update(entries).digest('hex')
        );
        assert.deepEqual(result.groupes, [
            {
                groupe: 1,
                rouges: [
                    {
                        titre: profile + ':Ordre des lignes',
                        message: 'Ordre attendu | ligne 1',
                    },
                ],
            },
            { groupe: 2, rouges: [] },
        ]);
        assert.match(table, /Ordre attendu \\\| ligne 1/);
        assert.match(table, /\| 2 \| Aucun/);
        assert.match(
            phases,
            /temoin:test:pages\n1:install[\s\S]+2:lint\n1:test:pages\n2:test:pages\n/
        );
        unchanged();
    });
}

for (const [mode, pattern] of [
    ['temoin', /Témoin rouge/],
    ['build', /build rouge/],
    ['lint', /lint rouge/],
    ['banc', /Panne du banc.*Chromium/],
    ['interruption', /Passage interrompu/],
    ['temps', /réduisez les groupes ou faites plusieurs passages/],
    ['limite', /Limite de durée atteinte/],
]) {
    test(`Passage incomplet après ${mode}`, async (t) => {
        const { launch, unchanged } = await fixture(t, 'angular-pwa');
        const limits = { temps: '0.045', limite: '0.08' };
        const args = limits[mode] ? ['--limite-minutes', limits[mode]] : [];
        const { code, stderr, result, nested, table, phases } = await launch(
            mode,
            ...args
        );
        assert.equal(code, 1);
        assert.match(stderr, pattern);
        assert.match(table, /Passage incomplet/);
        assert.match(result.erreur, /Passage incomplet/);
        const played = ['banc', 'interruption', 'limite'].includes(mode);
        assert.equal(result.groupes.length, Number(played));
        if (!played) assert.doesNotMatch(phases, /1:test:pages/);
        if (mode === 'interruption') {
            assert.ok(nested);
            assert.throws(() => process.kill(nested, 0), { code: 'ESRCH' });
        }
        unchanged();
    });
}

test('Refuse un produit modifié et une limite à la hausse', async (t) => {
    const { root, launch } = await fixture(t, 'react-spa');
    assert.match(
        (await launch('normal', '--limite-minutes', '31')).stderr,
        /30 minutes/
    );
    write(root, path, source + 'hors commit');
    assert.match(
        (await launch('normal')).stderr,
        /Changements non enregistrés/
    );
});
