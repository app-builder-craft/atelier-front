import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { casesOf } from './frame.mjs';
import { applications, readSubject, reportPath } from './product.mjs';

export default class PagesReporter {
    discovered = new Map();
    finished = new Map();

    onBegin(_config, suite) {
        for (const test of suite.allTests()) {
            const app = test.parent.project().name;
            const key = app + ':' + test.title;
            this.discovered.set(key, (this.discovered.get(key) ?? 0) + 1);
        }
    }

    onTestEnd(test, result) {
        const key = test.parent.project().name + ':' + test.title;
        const runs = this.finished.get(key) ?? [];
        runs.push({
            status: result.status,
            duration: result.duration,
            retry: result.retry,
        });
        this.finished.set(key, runs);
    }

    async onEnd(result) {
        const due = [];
        for (const { app } of applications())
            for (const name of casesOf((await readSubject(app)).form))
                due.push(app + ':Cadre ' + name);
        const problems = due.filter(
            (key) =>
                this.discovered.get(key) !== 1 ||
                this.finished.get(key)?.length !== 1 ||
                this.finished.get(key)[0].status !== 'passed' ||
                this.finished.get(key)[0].retry !== 0
        );
        const ok =
            due.length > 0 &&
            problems.length === 0 &&
            result.status === 'passed';
        const report = {
            ok,
            status: result.status,
            duration: result.duration,
            due,
            problems,
            finished: Object.fromEntries(this.finished),
        };
        await mkdir(dirname(reportPath), { recursive: true });
        await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
        if (!ok) {
            process.stderr.write(
                'PAGES_INCOMPLETES ' + problems.join(', ') + '\n'
            );
            return { status: 'failed' };
        }
    }
}
