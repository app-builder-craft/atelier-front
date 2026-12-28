import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { casesOf } from './frame.mjs';
import { matrix } from './matrix.mjs';
import { applications, readSubject, reportPath } from './product.mjs';
import { generatedPages } from './read-plan.mjs';
import { completed, verdict } from './verdict.mjs';

const keyOf = (test) => test.parent.project().name + ':' + test.title;

export default class PagesReporter {
    discovered = [];
    finished = new Map();

    onBegin(_config, suite) {
        this.discovered = suite.allTests().map(keyOf);
    }

    onTestEnd(test, result) {
        const key = keyOf(test);
        const runs = this.finished.get(key) ?? [];
        runs.push({
            status:
                test.expectedStatus === 'passed' ? result.status : 'inverted',
            duration: result.duration,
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
        try {
            for (const { app } of applications()) {
                const subject = readSubject(app);
                const prefix = app + ':';
                for (const [key, runs] of this.finished)
                    if (key.startsWith(prefix))
                        warnings.push(...runs.flatMap((run) => run.warnings));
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
