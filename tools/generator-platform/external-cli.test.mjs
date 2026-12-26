// Ce que disent les commandes de publication quand elles ne publient pas : le
// motif d'un refus, jamais un chemin de l'atelier ni une erreur du système, et
// un rejeu sans changement n'est pas un échec.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
    externalFailureText,
    reportExternalFailure,
} from './core/external-cli.mjs';

const HERE = fileURLToPath(new URL('../../', import.meta.url));

test('un refus dit son motif, sans chemin de l’atelier', () => {
    assert.equal(
        externalFailureText(new Error('field frame has type binary')),
        'Génération extérieure refusée : field frame has type binary'
    );
    assert.equal(
        externalFailureText(new Error(`lu dans ${HERE}tools/x.mjs`)),
        'Génération extérieure refusée : lu dans tools/x.mjs'
    );
    for (const error of [
        new TypeError(`Cannot read ${HERE}`),
        Object.assign(new Error(`ENOENT ${HERE}`), { code: 'ENOENT' }),
    ])
        assert.equal(
            externalFailureText(error),
            'Génération extérieure refusée ; inspecter les entrées localement.'
        );
    assert.match(
        externalFailureText(new Error('another generation owns the lock')),
        /tient le verrou/
    );
    assert.equal(
        externalFailureText(new Error('external application: drift')),
        'external application: drift'
    );
});

test('un rejeu sans changement réussit et le dit ; un refus échoue', (t) => {
    const before = process.exitCode;
    t.after(() => (process.exitCode = before));
    const said = t.mock.method(console, 'log', () => undefined);
    const failed = t.mock.method(console, 'error', () => undefined);
    reportExternalFailure(
        new Error('external application: publication without change')
    );
    assert.equal(process.exitCode, before);
    assert.deepEqual(JSON.parse(said.mock.calls[0].arguments[0]), {
        status: 'unchanged',
    });
    assert.equal(failed.mock.callCount(), 0);
    reportExternalFailure(new Error('refus'));
    assert.equal(process.exitCode, 1);
});
