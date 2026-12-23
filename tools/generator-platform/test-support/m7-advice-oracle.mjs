import assert from 'node:assert/strict';
import { relative } from 'node:path';

// M3, C8.psv:2. Ne pas obtenir ces valeurs du guide ou du rapport testé.
export const notice = {
    id: 'a-href-internal',
    severity: 1,
    message: 'Vérifier le brouillon avant de garder un rechargement complet.',
    motif: 'une navigation complète peut effacer une saisie',
    solution:
        'A routerLink="/autre" ou R Link to="/autre", rechargement voulu possible',
};

export function adviceReport(result) {
    assert.equal(result.code, 0);
    const lines = result.output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith('{'));
    assert.equal(lines.length, 1, 'rapport de conseils absent ou répété');
    const report = JSON.parse(lines[0]);
    assert.deepEqual(Object.keys(report), ['advice']);
    assert.ok(Array.isArray(report.advice));
    return report;
}

export function checkAdvice(result, fixture, scenario, hasAdvice) {
    const report = adviceReport(result);
    if (!hasAdvice) {
        assert.deepEqual(report, { advice: [] });
        return;
    }
    const entry = { ...notice, path: fixture.path, ...scenario.link };
    assert.deepEqual(report, { advice: [entry] });
    return entry;
}

export function lintMessages(root, result, paths) {
    assert.ok([0, 1].includes(result.code), String(result.code));
    const lines = result.output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith('[{'));
    assert.equal(lines.length, 1, 'rapport ESLint absent ou répété');
    const reports = JSON.parse(lines[0]);
    const files = new Set();
    const messages = [];
    for (const report of reports) {
        const path = relative(root, report.filePath);
        assert.ok(!files.has(path), path);
        files.add(path);
        assert.equal(report.fatalErrorCount, 0, path);
        assert.deepEqual(report.suppressedMessages, [], path);
        for (const {
            ruleId,
            message,
            severity,
            line,
            column,
        } of report.messages) {
            assert.ok(ruleId, message);
            messages.push({ path, ruleId, message, severity, line, column });
        }
    }
    for (const path of paths) assert.ok(files.has(path), path);
    return messages;
}

export function checkLint(code, messages, expected) {
    assert.equal(code, expected ? 1 : 0, 'verdict lint');
    assert.deepEqual(messages, expected ? [expected] : []);
}

export function parentError(fixture, scenario) {
    return {
        path: fixture.scriptPath,
        ruleId: 'no-restricted-globals',
        severity: 2,
        message:
            "Unexpected use of 'parent'. Limiter la lecture au contexte local.",
        ...scenario.parent,
    };
}
