import assert from 'node:assert/strict';
import test from 'node:test';

import { validateExample } from './pages-support/read-data.mjs';
import { applyResult, validateSelectors } from './pages-support/read-plan.mjs';
import {
    fallback,
    outcome,
    emptyList,
    waitForDelivery,
} from './pages-support/fixture.mjs';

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

test('un refus métier HTTP 200 ne compte pas comme une réussite', () => {
    assert.equal(
        outcome(operation, 200, { accord: false }, undefined, [
            { pointer: '/accord', equals: true },
        ]),
        'refused'
    );
    assert.equal(outcome(operation, 200, {}, 'refus'), 'refused');
    assert.equal(
        outcome(operation, 200, { accord: true }, 'refus', [
            { pointer: '/accord', equals: true },
        ]),
        'success'
    );
    assert.equal(
        outcome(operation, 200, { accord: true }, undefined, [
            { pointer: '/accord', equals: true },
        ]),
        'success'
    );
});

test('une panne 5xx hors contrat crédite seulement une lecture', () => {
    for (const status of [500, 503, 599]) {
        assert.equal(outcome(operation, status), 'refused');
        assert.equal(
            outcome({ ...operation, method: 'POST' }, status),
            undefined
        );
    }
    assert.equal(outcome(operation, 499), undefined);
    assert.equal(outcome(operation, 600), undefined);
    assert.equal(
        outcome(
            {
                ...operation,
                method: 'POST',
                responses: [
                    ...operation.responses,
                    { status: 503, outcome: 'error' },
                ],
            },
            503
        ),
        'refused'
    );
});

test('la liste est celle du pointeur sous l’enveloppe', () => {
    const list = {
        ...operation,
        responses: [
            {
                ...response,
                body: {
                    ...response.body,
                    envelope: { kind: 'object', data_field: 'data' },
                },
            },
        ],
    };
    applyResult(list, { kind: 'list', items_pointer: '/data' });
    assert.equal(emptyList(list, 200, { data: { data: [] } }), true);
    assert.equal(
        emptyList(list, 200, { data: { data: ['objet'], erreurs: [] } }),
        false
    );
});

test('un exemple sans validation du corps est signalé', () => {
    assert.deepEqual(validateExample({ status: 422 }, undefined, 'exemple'), {
        warning: 'EXEMPLE_NON_DECODE exemple',
    });
    assert.deepEqual(
        validateExample({ status: 422, body: {} }, undefined, 'exemple'),
        { warning: 'EXEMPLE_NON_DECODE exemple' }
    );
});

test('l’attente couvre la livraison et le traitement initial du navigateur', async () => {
    const phases = [];
    let checks = 0;
    const settle = waitForDelivery(
        {
            waitForLoadState: async (name) => {
                phases.push(name);
            },
            waitForFunction: async () => {
                assert.ok(checks >= 2, 'Le rendu suit la livraison');
                phases.push('rendu');
            },
        },
        () => ++checks === 1
    );
    await settle;
    assert.deepEqual(phases, ['networkidle', 'rendu']);
});

test('la réponse emploie le même identifiant que le paramètre contractuel', () => {
    const target = structuredClone(operation);
    target.contract.models[0].fields.push({
        name: 'reference',
        type: { kind: 'primitive', name: 'integer' },
    });
    assert.equal(
        fallback(
            [],
            true
        )({
            operation: target,
            call: { params: { reference: '42' }, query: {} },
        }).body.reference,
        42
    );
});

test('les sélecteurs périmés nomment le fichier et le sélecteur', () => {
    const target = {
        ...operation,
        request: {
            parameters: [
                { in: 'path', name: 'ref', type: { name: 'integer' } },
                { in: 'query', name: 'zone', type: { name: 'string' } },
            ],
        },
    };
    const subject = {
        pages: [
            {
                id: 'detail',
                parameters: [{ name: 'ref', type: 'integer' }],
                loads: [
                    {
                        operation_ref: {
                            contract_id: 'outils',
                            operation_id: 'lecture',
                        },
                        parameter_bindings: [
                            {
                                source_kind: 'route',
                                source_ref: 'ref',
                                parameter_in: 'path',
                                parameter_name: 'ref',
                            },
                        ],
                    },
                ],
            },
        ],
    };
    assert.deepEqual(
        validateSelectors(
            subject,
            target,
            {
                screen: 'detail',
                params: { ref: 7 },
                request: { zone: 'Nord' },
            },
            'fiche'
        ),
        { ref: 7 }
    );
    for (const [kind, entry] of [
        ['page', { screen: '/ancienne-fiche' }],
        ['parametres', { params: { ancien: 3 } }],
        ['chemin', { pathParams: { ancien: 3 } }],
        ['requete', { request: { ancienneZone: 'Nord' } }],
    ]) {
        assert.throws(
            () => validateSelectors(subject, target, entry, 'fiche'),
            new RegExp('EXEMPLE_SELECTEUR_INCONNU fiche ' + kind)
        );
    }
});
