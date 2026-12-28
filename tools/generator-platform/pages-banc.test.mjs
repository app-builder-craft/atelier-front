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

test('les fautes jouées ensemble sont jugées chacune sur sa page', () => {
    const mutations = [
        { name: 'débordement', page: 'page_a', reason: /DEBORDEMENT/ },
        { name: 'bouton', page: 'page_b', reason: /button-name/ },
    ];
    const failure = (index, title, reason) =>
        '  ' +
        index +
        ') [app] › pages.pw.ts:179 › ' +
        title +
        '\n' +
        reason +
        '\n';
    const output =
        failure(1, 'page_a fr 360', 'DEBORDEMENT') +
        failure(2, 'page_b fr 360', 'button-name');
    const finished = {
        'app:page_a fr 360': [{ status: 'failed' }],
        'app:page_b fr 360': [{ status: 'failed' }],
        'app:page_c fr 360': [{ status: 'passed' }],
    };
    banc.assertRefusals(mutations, output, finished);
    // Le bon motif sur une autre page ne prouve rien.
    assert.throws(
        () =>
            banc.assertRefusals(
                mutations,
                failure(1, 'page_a fr 360', 'DEBORDEMENT button-name'),
                finished
            ),
        /FAUTE_ACCEPTEE bouton/
    );
    assert.throws(
        () =>
            banc.assertRefusals(mutations, output, {
                ...finished,
                'app:page_c fr 360': [{ status: 'timedOut' }],
            }),
        /PAGE_SAINE_REFUSEE/
    );
});
