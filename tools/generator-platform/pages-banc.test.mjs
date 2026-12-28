import assert from 'node:assert/strict';
import test from 'node:test';

import * as banc from './check-pages.mjs';

test('le banc joue et publie un bilan pour les deux piles quand la première échoue', async () => {
    const attempted = [];
    const products = [{ profile: 'angular' }, { profile: 'react' }];
    await banc.playPhase(products, 'chrono', ({ profile }) => {
        attempted.push(profile);
        if (profile === 'angular') throw new Error('un essai rouge');
        return { states: 360 };
    });
    assert.deepEqual(attempted, ['angular', 'react']);
    assert.deepEqual(products, [
        {
            profile: 'angular',
            failure: { phase: 'chrono', reason: 'un essai rouge' },
        },
        { profile: 'react', chrono: { states: 360 } },
    ]);
});
