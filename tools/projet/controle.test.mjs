import assert from 'node:assert/strict';
import { renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { git, processResult, temporary, write } from './fixtures.mjs';

const controle = join(import.meta.dirname, 'controle');
const paths = [
    'BESOIN.md',
    'AGENTS.md',
    'serveur/verifier',
    'web/package.json',
    'mobile/verifier',
];

test('la sélection lit le diff de fusion et les deux côtés d’un déplacement', (t) => {
    const root = temporary(t);
    git(root, 'init', '-qb', 'main');
    for (const path of [...paths, 'web/ecran', 'serveur/service'])
        write(root, path, 'avant\n');
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'Base');
    const base = git(root, 'rev-parse', 'HEAD');
    const all = [true, true, true, true];
    const cases = [
        [
            'serveur',
            () => write(root, 'serveur/service', 'après\n'),
            [true, false, false, false],
        ],
        ['contrat', () => write(root, 'serveur/contrat.json', '{}'), all],
        [
            'mobile',
            () => write(root, 'mobile/ecran', 'après\n'),
            [false, false, true, false],
        ],
        ['besoin', () => write(root, 'BESOIN.md', 'après\n'), all],
        ['inconnu', () => write(root, 'autre\ndossier', 'après\n'), all],
        [
            'deplace',
            () =>
                renameSync(join(root, 'web/ecran'), join(root, 'mobile/ecran')),
            [false, true, true, false],
        ],
        ['absent', () => rmSync(join(root, 'mobile/verifier')), null],
    ];
    git(root, 'commit', '--allow-empty', '-qm', 'Un seul parent');
    const singleParent = processResult(root, [controle, 'selection']);
    assert.notEqual(singleParent.status, 0);
    assert.match(singleParent.stderr, /deux parents/);
    for (const [name, change, expected] of cases) {
        git(root, 'switch', '-qc', name, base);
        change();
        git(root, 'add', '-A');
        git(root, 'commit', '-qm', name);
        git(root, 'switch', '-qc', 'fusion-' + name, base);
        git(root, 'merge', '-q', '--no-ff', '-m', 'Fusion', name);
        const result = processResult(root, [controle, 'selection']);
        if (expected === null) {
            assert.notEqual(result.status, 0, name);
            assert.match(result.stderr, /Fichier absent : mobile\/verifier/);
        } else {
            assert.equal(result.status, 0, result.stderr);
            assert.equal(
                result.stdout,
                ['serveur', 'web', 'mobile', 'synchronisation']
                    .map((side, index) => `${side}=${expected[index]}\n`)
                    .join(''),
                name
            );
        }
    }
});

test('le verdict exige le succès des tâches demandées et ignore les autres', (t) => {
    const root = temporary(t);
    git(root, 'init', '-qb', 'main');
    const verdict = (requested, result, selection = 'success') =>
        processResult(root, [
            controle,
            'verdict',
            selection,
            requested,
            result,
            ...Array(3).fill(['false', 'skipped']).flat(),
        ]);
    assert.equal(verdict('true', 'success').status, 0);
    assert.equal(verdict('false', 'skipped').status, 0);
    for (const [requested, result] of [
        ['true', 'skipped'],
        ['true', 'failure'],
        ['true', 'cancelled'],
        ['', 'success'],
        ['true', ''],
        ['false', 'success'],
    ]) {
        assert.notEqual(
            verdict(requested, result).status,
            0,
            JSON.stringify([requested, result])
        );
    }
    assert.notEqual(verdict('true', 'success', 'failure').status, 0);
});
