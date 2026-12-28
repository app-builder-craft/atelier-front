import assert from 'node:assert/strict';
import test from 'node:test';

import { validateExample } from './pages-support/read-data.mjs';
import { fallback } from './pages-support/fixture.mjs';

const response = {
    status: 200,
    outcome: 'success',
    body: { model_id: 'record' },
};
const operation = {
    id: 'outils/lecture',
    method: 'GET',
    responses: [response],
    contract: {
        models: [
            {
                id: 'record',
                kind: 'object',
                fields: [
                    {
                        name: 'label',
                        type: { kind: 'primitive', name: 'string' },
                    },
                ],
            },
        ],
    },
};
const search = (query) => ({ operation, call: { query, params: {} } });

test('sert l’exemple le plus précis ou synthétise, aussi lors d’un appel filtré', () => {
    const serve = fallback(
        [
            { id: operation.id, status: 200, body: { label: 'Tout' } },
            {
                id: operation.id,
                status: 200,
                body: { label: 'Nord' },
                request: { region: 'nord' },
            },
        ],
        true
    );
    assert.deepEqual(serve(search({ region: 'nord' })).body, { label: 'Nord' });
    assert.deepEqual(serve(search({ region: 'sud' })).body, { label: 'Tout' });
    assert.deepEqual(fallback([], true)(search({ region: 'sud' })).body, {
        label: 'x',
    });
});

test('nomme le champ non synthétisable et son opération', () => {
    const invalid = structuredClone(operation);
    invalid.contract.models[0].fields[0].constraints = { pattern: '^ABC$' };
    assert.throws(
        () => fallback([], true)({ ...search({}), operation: invalid }),
        /EXEMPLE_REQUIS outils\/lecture.*label.*pattern/
    );
});

test('l’exemple garde sa projection et le décodeur nomme le rejet', () => {
    const decode = ({ data }) => {
        if (typeof data.label !== 'string')
            throw Object.assign(new Error('Type invalide'), {
                code: 'INVALID_PAYLOAD',
                params: { path: '$.data.label' },
            });
        return data;
    };
    const data = { label: 'Atlas' };
    const example = { status: 200, body: { data }, decoded: data };
    assert.deepEqual(validateExample(example, decode, 'atlas'), data);
    const invalid = {
        status: 200,
        body: { data: { label: false } },
        reject: '$.data.label',
    };
    assert.throws(
        () =>
            validateExample(
                invalid,
                () => {
                    throw Object.assign(new ReferenceError('incorrect'), {
                        params: { path: invalid.reject },
                    });
                },
                'atlas'
            ),
        /REJET_EXEMPLE_INATTENDU/
    );
    assert.equal(validateExample(invalid, decode, 'atlas'), undefined);
    assert.throws(
        () =>
            validateExample(
                { ...invalid, reject: '$.data.other' },
                decode,
                'atlas'
            ),
        /REJET_EXEMPLE_INATTENDU/
    );
    assert.throws(
        () =>
            validateExample(
                { ...example, reject: '$.data.label' },
                decode,
                'atlas'
            ),
        /EXEMPLE_DEVRAIT_ETRE_REFUSE/
    );
});
