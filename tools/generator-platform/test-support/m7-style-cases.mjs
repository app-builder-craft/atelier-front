import assert from 'node:assert/strict';

// Libellés M3. Position et suffixe du moteur à confirmer au premier rendu.
const focus = 'declaration-property-value-disallowed-list';
const hex = 'color-no-hex';

export function styleCases(profile) {
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    const file = 'src/repere.css';
    const good = '.btn {\n    border-color: var(--socle-color-outline);\n}\n';
    return [
        ...['outline', 'OUTLINE', 'outline-style'].map((name) => ({
            id: 'focus-' + name,
            file,
            good,
            bad: '.btn {\n    ' + name + ': none;\n}\n',
            expected: {
                rule: focus,
                text: 'Laisser le contour au thème. (' + focus + ')',
                line: 2,
                column: 5 + name.length + 2,
            },
        })),
        {
            file,
            good: '.btn {\n    color: var(--socle-color-primary);\n}\n',
            bad: '.btn {\n    color: #c00;\n}\n',
            expected: {
                rule: hex,
                text:
                    'Remplacer le code hexadécimal par son rôle. (' + hex + ')',
                line: 2,
                column: 12,
            },
        },
        {
            file,
            good: '.btn {\n    gap: 13px;\n}\n',
        },
        {
            file,
            good: '.grille {\n    display: grid;\n    grid-template-columns: 37rem 1fr 25%;\n}\n',
        },
    ];
}

export function checkStyle(code, reports, path, expected) {
    assert.equal(code, expected ? 2 : 0);
    assert.equal(reports.length, 1);
    const [report] = reports;
    assert.equal(report.source, path);
    assert.notEqual(report.ignored, true);
    assert.equal(report.errored, Boolean(expected));
    assert.deepEqual(report.parseErrors ?? [], []);
    assert.deepEqual(report.invalidOptionWarnings ?? [], []);
    const wanted = Array.isArray(expected)
        ? expected
        : expected
          ? [expected]
          : [];
    const order = (a, b) => a.line - b.line || a.column - b.column;
    assert.deepEqual(
        report.warnings
            .map(({ rule, text, line, column, severity }) => ({
                rule,
                text,
                line,
                column,
                severity,
            }))
            .sort(order),
        wanted.map((item) => ({ ...item, severity: 'error' })).sort(order)
    );
}
