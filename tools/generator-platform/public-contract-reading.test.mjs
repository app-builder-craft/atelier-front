import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectContract } from '../public-contracts/project.mjs';
import { slug } from './adapters/openapi-reading.mjs';
import { imperfectDocument } from './fixtures/openapi-imperfect-document.mjs';
import {
    checkPublicReadings,
    checkReading,
    readingLock,
    readingRecord,
    readPublicDocument,
    reducedDocuments,
    reduceDocument,
} from '../public-contracts/reading.mjs';

const reduced = reducedDocuments();
const lock = readingLock();

// Aucun téléchargement : la version réduite porte les mêmes schémas.
for (const [id, declared, compiled] of [
    ['github-3.0', 1288, 1073],
    ['github-3.1', 1288, 1069],
    ['stripe-3.0', 612, 0],
])
    test(
        'each public operation is compiled or excluded with its reason ' + id,
        () => {
            const record = readingRecord(readPublicDocument(id, reduced[id]));
            assert.equal(record.declared, declared);
            assert.equal(record.compiled, compiled);
            const excluded = Object.values(record.excluded);
            assert.equal(
                compiled + excluded.reduce((sum, count) => sum + count, 0),
                declared
            );
            checkReading(id, record);
        }
    );

test('the lock covers the pinned documents and the measured operations', async () => {
    const read = async (name) =>
        JSON.parse(
            await readFile(
                new URL('../public-contracts/' + name, import.meta.url)
            )
        );
    const { sources } = await read('lock.json');
    const pinned = Object.values(sources).flatMap(({ documents }) =>
        Object.keys(documents)
    );
    assert.deepEqual(Object.keys(lock).sort(), pinned.sort());
    assert.deepEqual(Object.keys(reduced).sort(), pinned.sort());
    const capacities = await read('capacities.json');
    for (const { contract, count } of Object.values(capacities))
        for (const [id, { declared }] of Object.entries(lock))
            if (id.startsWith(contract)) assert.equal(declared, count);
});

test('a moved operation, reason or document breaks the lock', () => {
    const record = lock['stripe-3.0'];
    checkReading('stripe-3.0', record);
    for (const change of [
        { compiled: record.compiled + 1 },
        { excluded: {} },
        { operations_sha256: '0'.repeat(64) },
    ])
        assert.throws(
            () => checkReading('stripe-3.0', { ...record, ...change }),
            /PUBLIC_READING_LOCK stripe-3\.0/
        );
    assert.throws(() => checkPublicReadings(new Map()), /READING_SOURCES/);
    const documents = new Map(Object.entries(reduced));
    documents.set('github-3.0', { ...reduced['github-3.0'], paths: {} });
    assert.throws(
        () => checkPublicReadings(documents),
        /READING_REDUCED github-3\.0/
    );
    assert.throws(
        () =>
            readingRecord({
                reading: { operations: { declared: 2 }, excluded: [] },
            }),
        /PUBLIC_READING_OPERATION/
    );
});

// Une seule vérité : la mesure et l'import nomment et libellent pareil.
test('the measure and the import share their names and labels', () => {
    const raw = imperfectDocument();
    const { contract } = readPublicDocument('releves-3.1', raw);
    const { document } = projectContract(raw, 'releves');
    const measured = Object.entries(document.components.schemas);
    const shared = contract.models.filter(({ id }) => id !== 'station');
    assert.ok(shared.length > 4);
    for (const { id, description } of shared) {
        const found = measured.find(([name]) => slug(name) === id);
        // La mesure réduit une carte typée à du JSON : aucun modèle.
        if (id === 'response-invalid-errors') assert.equal(found, undefined);
        else assert.equal(found?.[1].description, description, id);
    }
    const remove = document.paths['/stations/{station}'].delete;
    const operation = contract.operations.find(
        ({ method }) => method === 'DELETE'
    );
    assert.equal(slug(remove.operationId), operation.id);
    assert.equal(remove.description, operation.description);
});

test('the reduced version drops prose and data, never a name or a schema', () => {
    const schema = {
        type: 'object',
        title: 'T',
        description: 'Prose.',
        example: { a: 1 },
        'x-rank': 1,
        properties: {
            title: { type: 'string', default: 'a', description: ' ' },
            example: { type: 'integer', maximum: 3 },
        },
    };
    const document = {
        info: { title: 'T' },
        components: { schemas: { schema } },
    };
    assert.deepEqual(reduceDocument(document).components.schemas.schema, {
        type: 'object',
        description: '-',
        properties: {
            title: { type: 'string', description: '' },
            example: { type: 'integer', maximum: 3 },
        },
    });
    for (const value of Object.values(reduced))
        assert.deepEqual(reduceDocument(value), value);
});

// La CI télécharge et projette les contrats AVANT d'installer les dépendances.
test('the download tool needs nothing but Node', async () => {
    const pending = [new URL('../public-contracts/fetch.mjs', import.meta.url)];
    const seen = new Set();
    while (pending.length) {
        const url = pending.pop();
        if (seen.has(url.href)) continue;
        seen.add(url.href);
        const source = await readFile(url, 'utf8');
        for (const [, name] of source.matchAll(
            /(?:\bfrom|\bimport)\s*\(?\s*'([^']+)'/g
        ))
            if (name.startsWith('.')) pending.push(new URL(name, url));
            else assert.ok(isBuiltin(name), fileURLToPath(url) + ' ' + name);
    }
    assert.ok([...seen].some((href) => href.endsWith('/openapi-reading.mjs')));
});
