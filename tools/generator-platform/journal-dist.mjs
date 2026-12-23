import assert from 'node:assert/strict';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { messages } from './journal-temoins.mjs';

export const pageControl = 'C2_PAGE_TEMOIN_XYLENE';
const script = /\.[cm]?js$/;
const inlineMap =
    /sourceMappingURL=data:application\/json((?:;[^;,\s]*)*),([^\s]+)/g;
const sentinels = Object.values(messages);

function assertNoMessage(bytes, label) {
    for (const sentinel of sentinels) {
        assert.ok(
            !bytes.includes(sentinel),
            `sentinelle ${sentinel} dans ${label}`
        );
    }
}

function checkMap(text, label) {
    const map = JSON.parse(text);
    assert.equal(map.version, 3, `carte inexploitable : ${label}`);
    assertNoMessage(JSON.stringify(map), label);
}

export async function inspectProduction(root) {
    assert.ok(
        (await lstat(root)).isDirectory(),
        'sortie de production absente'
    );
    let scripts = 0;
    let maps = 0;
    let pagePresent = false;

    async function visit(directory, prefix = '') {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const relative = prefix + entry.name;
            const path = join(directory, entry.name);
            if (entry.isDirectory()) {
                await visit(path, relative + '/');
                continue;
            }
            assert.ok(entry.isFile(), `sortie non régulière : ${relative}`);
            const bytes = await readFile(path);
            if (relative.endsWith('.map')) {
                checkMap(bytes.toString('utf8'), `carte ${relative}`);
                maps++;
                continue;
            }
            if (script.test(relative)) {
                if (bytes.length) scripts++;
                const source = bytes.toString('utf8');
                for (const [, format, payload] of source.matchAll(inlineMap)) {
                    const json = format.split(';').includes('base64')
                        ? Buffer.from(payload, 'base64').toString('utf8')
                        : decodeURIComponent(payload);
                    checkMap(json, `carte intégrée à ${relative}`);
                    maps++;
                }
                pagePresent ||= source
                    .replaceAll(inlineMap, '')
                    .includes(pageControl);
            }
            assertNoMessage(bytes, `sortie publique ${relative}`);
            if (entry.name === 'index.html')
                pagePresent ||= bytes.includes(pageControl);
        }
    }

    await visit(root);
    assert.ok(scripts > 0, 'preuve incomplète : aucun JavaScript non vide');
    assert.ok(pagePresent, 'preuve incomplète : page témoin absente');
    return { scripts, maps };
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
    assert.equal(
        process.argv.length,
        3,
        'usage : node journal-dist.mjs DOSSIER_PRODUCTION'
    );
    console.log(await inspectProduction(resolve(process.argv[2])));
}
