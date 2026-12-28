import assert from 'node:assert/strict';
import test from 'node:test';

import { matchOperation, simulate } from './pages-support/simulator.mjs';

const operations = [
    { id: 'sheet', method: 'GET', path: '/api/demo/{id}' },
    { id: 'list', method: 'GET', path: '/api/demo/items' },
    { id: 'save', method: 'POST', path: '/api/demo/items' },
];
const request = (method, path, body) => ({ method, path, body });

test('le chemin fixe prime et une ambiguïté échoue', () => {
    assert.equal(
        matchOperation(operations, request('GET', '/api/demo/items')).id,
        'list'
    );
    assert.throws(
        () =>
            matchOperation(
                [...operations, { ...operations[0], id: 'alias' }],
                request('GET', '/api/demo/42')
            ),
        /OPERATION_AMBIGUE/
    );
    assert.throws(
        () => matchOperation(operations, request('GET', '/api/demo/a%2Fb')),
        /CHEMIN_INVALIDE/
    );
});

test('une réponse retenue, ses mutations et ses appels restent dans leur essai', async () => {
    const a = simulate(operations);
    const b = simulate(operations);
    const created = { title: 'Atlas' };
    let release;
    const hold = new Promise((done) => {
        release = done;
    });
    a.queue('save', {
        sent: created,
        hold,
        answer: ({ state }) => {
            state.item = created;
            return { status: 201, body: state.item };
        },
    });
    const pending = a.answer(request('POST', '/api/demo/items', created));
    for (const fixture of [b, a])
        fixture.queue('list', {
            answer: ({ state }) => ({ status: 200, body: state.item ?? null }),
        });
    assert.equal(
        (await b.answer(request('GET', '/api/demo/items'))).body,
        null
    );
    assert.equal(
        (await a.answer(request('GET', '/api/demo/items'))).body,
        null
    );
    release();
    assert.deepEqual((await pending).body, created);
    a.queue('list', { status: 200, body: { error: true } });
    assert.deepEqual((await a.answer(request('GET', '/api/demo/items'))).body, {
        error: true,
    });
    a.finish();
    b.finish();
});

test('une écriture inattendue, un corps inversé ou une réponse restante échouent', async () => {
    const a = simulate(operations);
    await assert.rejects(
        a.answer(request('POST', '/api/demo/items')),
        /APPEL_INATTENDU/
    );
    a.queue('save', { sent: { title: 'A' }, status: 201 });
    await assert.rejects(
        a.answer(request('POST', '/api/demo/items', { title: 'B' })),
        /REQUETE_INATTENDUE/
    );
    assert.throws(() => a.finish(), /REPONSE_NON_CONSOMMEE/);
});

test('une lecture sans file reçoit le défaut puis prend une réponse prévue', async () => {
    const a = simulate(operations, ({ operation, call }) => ({
        status: 200,
        body: { operation: operation.id, query: call.query },
    }));
    const read = { ...request('GET', '/api/demo/items'), query: { page: '2' } };
    assert.deepEqual((await a.answer(read)).body, {
        operation: 'list',
        query: { page: '2' },
    });
    a.queue('list', { status: 200, body: [] });
    assert.deepEqual((await a.answer(read)).body, []);
    assert.deepEqual((await a.answer(read)).body, {
        operation: 'list',
        query: { page: '2' },
    });
    await assert.rejects(
        a.answer(request('GET', '/api/other/hors-contrat')),
        /OPERATION_INCONNUE/
    );
    a.finish();
});
