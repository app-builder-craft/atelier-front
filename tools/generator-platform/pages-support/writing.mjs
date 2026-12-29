import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { executedExpect } from './journey-policy.mjs';

const journalName = 'journal-du-simulateur';
const journalStep = 'Journal du simulateur';
const source = fileURLToPath(import.meta.url);
const journalsOf = (result) =>
    (result.attachments ?? []).filter(({ name }) => name === journalName);

export async function attachJournal(native, info, journal) {
    assert.equal(journalsOf(info).length, 0, 'JOURNAL_SIMULATEUR_INVALIDE');
    await native.step(journalStep, async (step) =>
        step.attach(journalName, {
            contentType: 'application/json',
            body: JSON.stringify(journal),
        })
    );
}

function fromFixture(steps, attachment) {
    return steps.some(
        (step) =>
            !step.error &&
            ((step.category === 'test.step' &&
                step.title === journalStep &&
                step.location?.file === source &&
                step.attachments?.includes(attachment)) ||
                fromFixture(step.steps, attachment))
    );
}

export function observedAfterResponse(result, file) {
    if (result.status !== 'passed') return [];
    const journals = journalsOf(result);
    const [journal] = journals;
    assert.ok(
        journals.length === 1 &&
            journal.body &&
            fromFixture(result.steps, journal),
        'JOURNAL_SIMULATEUR_INVALIDE ' + file
    );
    return JSON.parse(journal.body.toString())
        .filter(({ time }) => executedExpect(result.steps, file, time))
        .map(({ id, outcome, empty }) => ({ id, outcome, empty }));
}

export function operationCoverage(operations, due, observed) {
    const errors = [];
    const warnings = [];
    for (const { id, method, list } of operations.filter(({ id }) =>
        due.has(id)
    )) {
        const entries = observed.filter((item) => item.id === id);
        const missing = ['success', 'refused'].filter(
            (outcome) => !entries.some((entry) => entry.outcome === outcome)
        );
        if (method !== 'GET' && missing.length)
            errors.push(
                'ECRITURE_SANS_PARCOURS ' + id + ' : ' + missing.join(', ')
            );
        if (method === 'GET' && missing.includes('refused'))
            warnings.push('LECTURE_SANS_PARCOURS_ERREUR ' + id);
        if (
            method === 'GET' &&
            list &&
            !entries.some(
                ({ empty, outcome }) => empty && outcome === 'success'
            )
        )
            warnings.push('LISTE_SANS_PARCOURS_VIDE ' + id);
    }
    return { errors, warnings };
}
