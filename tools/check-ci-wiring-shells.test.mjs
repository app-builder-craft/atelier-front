// Coques externes en deux jobs parallèles : aucun des cinq appels ne se perd,
// ne se double ni ne se masque. Importé par check-ci-wiring.test.mjs (plafond
// de lignes de check:weight).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

import {
    EXTERNAL_SHELL_CALLS,
    externalShellErrors,
} from './check-ci-wiring.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const workflow = parse(read('../.github/workflows/ci.yml'));
const { contexts } = JSON.parse(
    read('../.github/branch-protection.main.json')
).required_status_checks;

const errors = (mutate, required = contexts) => {
    const copy = structuredClone(workflow);
    mutate?.(copy.jobs);
    return externalShellErrors(copy, required);
};

// Attendus écrits à la main : un appel retiré de la liste de la garde ET de
// ci.yml ne doit pas passer.
const [PROOF, CHECKS] = [
    'external-application-shells',
    'external-application-shells-checks',
];
const CALLS = [
    ['e2e-smoke', PROOF, 'check:product-themes'],
    [PROOF, CHECKS, 'check:external-application-shells'],
    [PROOF, CHECKS, 'check:nginx-relay-browser'],
    [CHECKS, PROOF, 'test:external-application-shells'],
    [CHECKS, PROOF, 'check:nginx-image'],
    [CHECKS, PROOF, 'check:nginx-relay'],
];

test('coques externes : six appels, chacun une fois dans son job', () => {
    assert.deepEqual(errors(), []);
    assert.deepEqual(
        Object.entries(EXTERNAL_SHELL_CALLS).flatMap(([job, calls]) =>
            calls.map((call) => [job, call.split(' ')[2]])
        ),
        CALLS.map(([job, , script]) => [job, script])
    );
});

for (const [job, other, script] of CALLS)
    test(`coques externes : ${script} perdu, doublé, déplacé ou masqué est refusé`, () => {
        const at = (jobs) => {
            const index = jobs[job].steps.findIndex(
                ({ run }) => run?.split(' ')[2] === script
            );
            assert.notEqual(index, -1, script);
            return index;
        };
        const step = (jobs) => jobs[job].steps[at(jobs)];
        for (const [label, mutate] of [
            ['retiré', (jobs) => jobs[job].steps.splice(at(jobs), 1)],
            ['doublé', (jobs) => jobs[job].steps.push(step(jobs))],
            ['doublé ailleurs', (jobs) => jobs[other].steps.push(step(jobs))],
            [
                'déplacé',
                (jobs) =>
                    jobs[other].steps.push(
                        ...jobs[job].steps.splice(at(jobs), 1)
                    ),
            ],
            ['conditionnel', (jobs) => (step(jobs).if = 'false')],
            ['toléré', (jobs) => (step(jobs)['continue-on-error'] = true)],
            ['échec masqué', (jobs) => (step(jobs).run += ' || true')],
            ['remplacé', (jobs) => (step(jobs).run = `echo ${script}`)],
        ])
            assert.deepEqual(
                errors(mutate).map((error) => error.split(' doit ')[0]),
                [`ci.yml › ${job} : ${script}`],
                label
            );
    });

for (const job of [PROOF, CHECKS])
    test(`coques externes : le job ${job} reste requis et bloquant`, () => {
        const { name } = workflow.jobs[job];
        const owned = CALLS.filter(([owner]) => owner === job).length;
        for (const [label, mutate, required] of [
            ['renommé', (jobs) => (jobs[job].name += ' bis')],
            ['non requis', undefined, contexts.filter((c) => c !== name)],
            ['toléré', (jobs) => (jobs[job]['continue-on-error'] = true)],
            ['conditionnel', (jobs) => (jobs[job].if = 'false')],
            ['dépend du rapport seul', (jobs) => (jobs[job].needs = 'sast')],
        ])
            assert.equal(errors(mutate, required).length, owned, label);
        assert.equal(errors((jobs) => delete jobs[job]).length, owned);
    });
