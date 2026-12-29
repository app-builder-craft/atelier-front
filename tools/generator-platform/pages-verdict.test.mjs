import assert from 'node:assert/strict';
import test from 'node:test';

import { verdict } from './pages-support/verdict.mjs';

const due = [
    { title: 'A', steps: ['clair', 'sombre'] },
    { title: 'B', steps: [] },
];
const passed = (steps, status = 'passed', extra = {}) => ({
    status,
    retry: 0,
    steps,
    ...extra,
});
const discover = ['A', 'B'];
const complete = new Map([
    ['A', [passed(['clair', 'sombre'])]],
    ['B', [passed([])]],
]);

test('le verdict exige une sélection exhaustive et des étapes réussies uniques', () => {
    assert.deepEqual(verdict(due, discover, complete), []);
    assert.match(verdict(due, [], complete).join(), /SELECTION/);
    assert.match(verdict([], [], new Map()).join(), /AUCUN_ESSAI/);
    assert.match(verdict(due, ['A', 'A'], complete).join(), /SELECTION/);
    for (const item of [
        passed(['clair', 'clair']),
        passed(['clair', 'autre']),
        passed(['clair']),
        passed(['clair', 'sombre'], 'skipped'),
        passed(['clair', 'sombre'], 'passed', { retry: 1 }),
    ])
        assert.match(
            verdict(
                due,
                discover,
                new Map([...complete, ['A', [item]]])
            ).join(),
            /INCOMPLET A/
        );
    assert.match(
        verdict(
            due,
            discover,
            new Map([...complete, ['B', [passed([]), passed([])]]])
        ).join(),
        /INCOMPLET B/
    );
});
