import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import {
    CONTRACT_GRAPH_LIMITS,
    parseContractGraph,
} from './core/backend-contract-reader.mjs';
import {
    withContractReads,
    memoizeContractValidation,
} from './core/contract-read-cache.mjs';
import { verifyBackendContractSnapshots } from './core/backend-contract.mjs';

const bytes = Buffer.from('{"nested":{"field":"ok"}}');
const low = { ...CONTRACT_GRAPH_LIMITS, depth: 1 };
test('sépare racines, budgets et octets, déduplique les lectures équivalentes', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'reader-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const reverse of [false, true])
        await withContractReads((scope) => {
            const read = () => parseContractGraph(bytes, root);
            const refuse = () =>
                assert.throws(
                    () => parseContractGraph(bytes, root, low),
                    /INPUT_TOO_DEEP/
                );
            if (reverse) refuse();
            const tree = read();
            assert.equal(tree, read());
            assert.throws(() => {
                tree.nested.field = 'lost';
            }, TypeError);
            assert.notEqual(parseContractGraph(bytes, tmpdir()), tree);
            assert.deepEqual(
                parseContractGraph(bytes, root, {
                    ...CONTRACT_GRAPH_LIMITS,
                    width: 2049,
                }),
                tree
            );
            assert.equal(
                parseContractGraph('{"nested":false}', root).nested,
                false
            );
            if (!reverse) refuse();
            assert.equal(scope.parses, 5);
            for (const value of scope.trees.values())
                assert.ok(!ArrayBuffer.isView(value) && Object.isFrozen(value));
        });
});
test('la validation dépend du schéma et protège sa liste des erreurs', () => {
    let count = 0;
    const validate = memoizeContractValidation((_contract, schema) => {
        count++;
        return [schema.message];
    });
    withContractReads(() => {
        const tree = parseContractGraph(bytes);
        const schema = { message: 'A' };
        validate(tree, schema).pop();
        assert.deepEqual(validate(tree, schema), ['A']);
        assert.equal(count, 1);
        schema.message = 'B';
        assert.deepEqual(validate(tree, schema), ['B']);
        const mutable = JSON.parse(bytes);
        validate(mutable, schema);
        validate(mutable, schema);
        assert.equal(count, 4);
    });
});
test('une source modifiée invalide la provenance du même arbre', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'proof-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const source = join(root, 'source.json');
    await writeFile(source, '{}');
    const sha256 = createHash('sha256').update('{}').digest('hex');
    const document = JSON.stringify({
        sources: [{ id: 'source', snapshot_uri: 'source.json', sha256 }],
    });
    await withContractReads(async (scope) => {
        const check = () =>
            verifyBackendContractSnapshots(
                parseContractGraph(document, root),
                root
            );
        assert.deepEqual(await check(), []);
        await writeFile(source, '[]');
        assert.match((await check()).join(' '), /sha256|hash/i);
        assert.equal(scope.parses, 1);
    });
});
