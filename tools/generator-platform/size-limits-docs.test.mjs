import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { toolEnv } from './core/atelier-signature.mjs';
import {
    INPUT_BYTES_LIMIT,
    INPUT_DEPTH_LIMIT,
} from './core/input-budget-options.mjs';
import {
    RESPONSE_BYTES_LIMIT,
    RESPONSE_DEPTH_LIMIT,
} from './renderers/response-limits-renderer.mjs';
import {
    TAB_SESSION_MAX_CHARS,
    renderTabSessionProjection,
} from './renderers/angular-session-tab-renderer.mjs';
const bytesEnv = toolEnv('MAX_INPUT_BYTES');
const rules = [
    [
        INPUT_BYTES_LIMIT + ' octets',
        '--max-input-bytes',
        bytesEnv,
        'INPUT_TOO_LARGE',
    ],
    [INPUT_DEPTH_LIMIT + ' niveaux', '--max-input-depth', 'INPUT_TOO_DEEP'],
    [INPUT_DEPTH_LIMIT + ' pas', '--max-input-depth'],
    ['0 alias YAML'],
    [
        RESPONSE_BYTES_LIMIT + ' octets',
        'responseBytesLimit',
        RESPONSE_DEPTH_LIMIT + ' niveaux',
    ],
    [TAB_SESSION_MAX_CHARS + ' unités UTF-16'],
    ['10 minutes', '15 minutes', '64 Mio', 'processus à 128', '128 Mio'],
];
function verify(source) {
    const text = source
        .split('## Protections en vigueur\n')[1]
        ?.split('\n## ')[0];
    assert.ok(text, 'section absente');
    const lines = text.split('\n').filter((line) => /^\| G\d+ \|/.test(line));
    assert.equal(lines.length, 7, 'protections');
    for (const [i, parts] of rules.entries()) {
        const key = 'G' + (i + 1);
        const line = lines.find((value) => value.startsWith('| ' + key + ' |'));
        for (const part of parts)
            assert.ok(line?.includes(part), key + ' ' + part);
    }
    assert.doesNotMatch(text, /32 champs maximum/i, 'champs');
    assert.doesNotMatch(text, /jeton limité/i, 'jeton');
    assert.match(text, /lot 10 est intégré/, 'lot 10');
    assert.match(text, /motif de plus de 512 caractères est accepté/, 'motif');
    assert.match(
        text,
        /temps de recherche peut rester excessif \(ReDoS\)/,
        'risque'
    );
    for (const profile of ['angular-pwa', 'react-spa'])
        assert.ok(
            text.includes('Public contracts plan (' + profile + ')'),
            profile
        );
}
const read = (path) =>
    readFile(new URL('../../docs/' + path, import.meta.url), 'utf8');
test('les sept protections du guide et de la décision suivent les valeurs rendues', async () => {
    const index = await read('adr/README.md');
    const path = index.match(/\(\.\/(\d+-aucune-limite-de-taille\.md)\)/)?.[1];
    assert.ok(path);
    assert.ok(
        renderTabSessionProjection().includes(
            'TAB_SESSION_MAX_CHARS = ' + TAB_SESSION_MAX_CHARS + ';'
        )
    );
    for (const doc of ['proprietaire/produit.md', 'adr/' + path]) {
        const source = await read(doc);
        verify(source);
        for (const [from, to, reason] of [
            ['plus de 32 champs déclarés', '32 champs maximum', /champs/],
            [
                'jeton reste soumis',
                'jeton limité à 8 192 caractères et soumis',
                /jeton/,
            ],
            ['lot 10 est intégré', 'lot 10 est à venir', /lot 10/],
            [
                'motif de plus de 512 caractères est accepté',
                'motif limité à 512 caractères',
                /motif/,
            ],
            ['(ReDoS)', '', /risque/],
            [bytesEnv, '', /G1/],
            ['octets de réponse', 'unités UTF-16 de réponse', /G5/],
            ['unités UTF-16 pour la session', 'octets pour la session', /G6/],
        ])
            assert.throws(() => verify(source.replaceAll(from, to)), reason);
    }
});
