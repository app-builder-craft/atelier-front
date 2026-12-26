// Un motif de schéma répond vite, même quand le texte ne convient pas. Un
// motif ambigu (deux façons de lire la même lettre) essaie toutes les
// découpes : une adresse longue bloquait la lecture d'une conception.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const directory = new URL('./schemas/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, directory)));

function patterns(node, found = new Set()) {
    if (node && typeof node === 'object') {
        if (typeof node.pattern === 'string') found.add(node.pattern);
        for (const value of Object.values(node)) patterns(value, found);
    }
    return found;
}

const SEEDS = ['a', 'A', '0', 'a-', 'a.', 'a_', 'a/', '/a', '/', '~0', ':a'];
const PROBE = `for (const pattern of JSON.parse(process.argv[1])) {
    process.stdout.write(pattern + '\\n');
    for (const text of JSON.parse(process.argv[2])) new RegExp(pattern).test(text);
}`;

test('aucun motif de schéma ne s’emballe sur un texte long qui ne convient pas', () => {
    const all = new Set();
    for (const name of readdirSync(directory))
        if (name.endsWith('.schema.json')) patterns(read(name), all);
    assert.ok(all.size > 30, `${all.size} motifs lus`);
    const texts = SEEDS.flatMap((seed) => [
        `${seed.repeat(40)}!`,
        `/${seed.repeat(40)}!`,
    ]);
    const run = spawnSync(
        process.execPath,
        ['-e', PROBE, JSON.stringify([...all]), JSON.stringify(texts)],
        { encoding: 'utf8', timeout: 10_000 }
    );
    assert.equal(
        run.status,
        0,
        `motif trop lent : ${run.stdout.trim().split('\n').at(-1)}`
    );
});

test('adresses d’une page et d’un lien : acceptées et refusées', () => {
    const { $defs } = read('application-design.schema.json');
    const [fixed, open] = [...patterns($defs)]
        .filter(
            (pattern) => pattern.startsWith('^/(?:') && /a-z0-9/.test(pattern)
        )
        .sort((left, right) => left.length - right.length)
        .map((pattern) => new RegExp(pattern));
    for (const path of ['/', '/a', '/a/', '/regions/a-b', '/2026/bilan'])
        for (const pattern of [fixed, open]) assert.match(path, pattern);
    for (const path of ['/regions/:id', '/:regionId/modifier', '/a/:id/']) {
        assert.match(path, open);
        assert.doesNotMatch(path, fixed);
    }
    for (const path of [
        '',
        'a',
        '//',
        '/a//b',
        '/a-',
        '/-a',
        '/A',
        '/a b',
        '/a:id',
    ])
        for (const pattern of [fixed, open]) assert.doesNotMatch(path, pattern);
});
