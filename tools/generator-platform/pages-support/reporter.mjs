import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { executedExpect, journeysIn } from './journey-policy.mjs';
import { interfaceOperations } from './writing-inventory.mjs';
import { observedAfterResponse, operationCoverage } from './writing.mjs';
import { casesOf } from './frame.mjs';
import { matrix } from './matrix.mjs';
import {
    applications,
    productRoot,
    readSubject,
    reportPath,
} from './product.mjs';
import { generatedPages, readOperations } from './read-plan.mjs';
import { completed, verdict } from './verdict.mjs';

const keyOf = (test) => test.parent.project().name + ':' + test.title;

export default class PagesReporter {
    discovered = [];
    finished = new Map();
    erreursBanc = [];

    onError(error) {
        this.erreursBanc.push(
            error.message ?? error.value ?? 'Erreur Playwright'
        );
    }

    constructor({ partial = false } = {}) {
        this.partial = partial;
    }

    onBegin(_config, suite) {
        this.discovered = suite.allTests().map(keyOf);
    }

    onTestEnd(test, result) {
        const key = keyOf(test);
        const runs = this.finished.get(key) ?? [];
        const journey = test.location.file.endsWith('.e2e.ts');
        const hasExpect =
            journey && executedExpect(result.steps, test.location.file);
        let writing = [];
        let journalError;
        try {
            if (journey)
                writing = observedAfterResponse(result, test.location.file);
        } catch (error) {
            journalError = error.message;
        }
        runs.push({
            status:
                test.expectedStatus === 'passed' ? result.status : 'inverted',
            premierMessage: result.error?.message ?? result.error?.value,
            duration: result.duration,
            source: test.location.file.slice(productRoot.length + 1),
            journey,
            hasExpect,
            writing,
            journalError,
            retry: result.retry,
            steps: completed(result.steps),
            warnings: (result.annotations ?? test.annotations)
                .filter(({ type }) => type === 'pages-warning')
                .map(({ description }) => description),
        });
        this.finished.set(key, runs);
    }

    async onEnd(result) {
        const due = [];
        const problems = [];
        const warnings = [];
        if (this.partial) {
            for (const [key, runs] of this.finished)
                for (const { journey, hasExpect, journalError } of runs) {
                    if (journey && !hasExpect)
                        problems.push('ASSERTION_PARCOURS_NON_JOUEE ' + key);
                    if (journalError) problems.push(journalError);
                }
            for (const warning of new Set(
                [...this.finished.values()].flatMap((runs) =>
                    runs.flatMap((run) => run.warnings)
                )
            ))
                process.stderr.write(warning + '\n');
            if (problems.length) {
                process.stderr.write(problems.join('\n') + '\n');
                return { status: 'failed' };
            }
            return;
        }
        try {
            for (const { app } of applications()) {
                const subject = readSubject(app);
                const prefix = app + ':';
                for (const [file, journeys] of await journeysIn(
                    productRoot,
                    app
                )) {
                    for (const title of journeys) {
                        const key = prefix + title;
                        due.push({ title: key, steps: [] });
                        const run = this.finished.get(key)?.[0];
                        if (
                            !run?.hasExpect ||
                            !run.journey ||
                            run.source !== file.slice(productRoot.length + 1)
                        )
                            problems.push(
                                'ASSERTION_PARCOURS_NON_JOUEE ' + key
                            );
                    }
                }
                const runs = [...this.finished]
                    .filter(([key]) => key.startsWith(prefix))
                    .flatMap(([, entries]) => entries);
                const coverage = operationCoverage(
                    await readOperations(subject),
                    await interfaceOperations(subject),
                    runs.flatMap(({ writing }) => writing)
                );
                problems.push(
                    ...runs
                        .map(({ journalError }) => journalError)
                        .filter(Boolean),
                    ...coverage.errors
                );
                warnings.push(
                    ...coverage.warnings,
                    ...runs.flatMap((run) => run.warnings)
                );
                for (const name of casesOf(subject.form))
                    due.push({ title: app + ':Cadre ' + name, steps: [] });
                due.push({ title: app + ':Exemples de données', steps: [] });
                for (const { title, steps } of matrix(
                    subject,
                    await generatedPages(subject)
                ))
                    due.push({ title: app + ':' + title, steps });
            }
        } catch (error) {
            problems.push('INVENTAIRE ' + error.message);
        }
        problems.push(...verdict(due, this.discovered, this.finished));
        const ok = problems.length === 0 && result.status === 'passed';
        const report = {
            ok,
            erreursBanc: this.erreursBanc,
            status: result.status,
            duration: result.duration,
            states: due.reduce((sum, { steps }) => sum + steps.length, 0),
            due,
            problems,
            warnings: [...new Set(warnings)],
            finished: Object.fromEntries(this.finished),
        };
        await mkdir(dirname(reportPath), { recursive: true });
        await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
        for (const warning of new Set(warnings))
            process.stderr.write(warning + '\n');
        if (!ok) {
            process.stderr.write(
                'PAGES_INCOMPLETES ' + problems.join(', ') + '\n'
            );
            return { status: 'failed' };
        }
    }
}
