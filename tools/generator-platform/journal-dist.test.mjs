import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inspectProduction, pageControl } from './journal-dist.mjs';
import { messages, assertJournalTrace } from './journal-temoins.mjs';

async function output(t, files = {}) {
    const root = await mkdtemp(join(tmpdir(), 'c2-dist-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'chunks'));
    for (const [name, data] of Object.entries(files)) {
        await writeFile(join(root, name), data);
    }
    return root;
}

const map = (content) =>
    JSON.stringify({
        version: 3,
        sources: ['page.ts'],
        names: [],
        mappings: '',
        sourcesContent: [content],
    });
const page = `export const page = '${pageControl}';`;

test('page présente, JavaScript et carte sans message', async (t) => {
    const root = await output(t, { 'main.js': page, 'main.js.map': map(page) });
    assert.deepEqual(await inspectProduction(root), { scripts: 1, maps: 1 });
});

test('silence du journal et chaîne conservée dans un chunk sont deux observations', async (t) => {
    const recorded = [];
    const journal = { warn: () => undefined };
    journal.warn(messages.warn);
    assertJournalTrace('production', recorded);
    const root = await output(t, {
        'main.js': page,
        'chunks/late.js': `journal.warn('${messages.warn}');`,
    });
    await assert.rejects(
        inspectProduction(root),
        /sentinelle.*sortie publique chunks\/late\.js/
    );
});

test('carte externe seule en défaut', async (t) => {
    const root = await output(t, {
        'main.js': page,
        'main.js.map': map(messages.debug),
    });
    await assert.rejects(
        inspectProduction(root),
        /sentinelle.*carte main\.js\.map/
    );
});

test('carte intégrée encodée seule en défaut', async (t) => {
    const encoded = Buffer.from(map(messages.info)).toString('base64');
    const root = await output(t, {
        'main.js':
            page +
            '\n//# sourceMappingURL=data:application/json;base64,' +
            encoded,
    });
    await assert.rejects(
        inspectProduction(root),
        /sentinelle.*carte intégrée à main\.js/
    );
});

test('JavaScript sans la page et page sans JavaScript donnent une preuve incomplète', async (t) => {
    await assert.rejects(
        inspectProduction(await output(t, { 'main.js': 'export {};' })),
        /page témoin absente/
    );
    await assert.rejects(
        inspectProduction(await output(t, { 'index.html': pageControl })),
        /aucun JavaScript/
    );
});

test('une carte ou un texte auxiliaire ne prouve pas la présence de la page', async (t) => {
    const root = await output(t, {
        'main.js': 'export {};',
        'main.js.map': map(page),
        'notice.txt': pageControl,
    });
    await assert.rejects(inspectProduction(root), /page témoin absente/);
});

test('une adresse de carte sans fin se lit en temps linéaire', async (t) => {
    const endless =
        '//# sourceMappingURL=data:application/json;' + '!;'.repeat(30);
    const root = await output(t, { 'main.js': `${page}\n${endless}\n` });
    const started = performance.now();
    assert.deepEqual(await inspectProduction(root), { scripts: 1, maps: 0 });
    assert.ok(performance.now() - started < 5000);
});
