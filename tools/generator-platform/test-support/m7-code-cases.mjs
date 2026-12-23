import assert from 'node:assert/strict';

// Attendus indépendants du rendu. Préfixe natif à confirmer au verrou.
export function codeCases(profile) {
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    return [
        {
            file: 'src/repere.ts',
            good: 'export function lire(parent?: Window) {\n    return parent;\n}\n',
            bad: 'export function lire() {\n    return parent;\n}\n',
            expected: {
                ruleId: 'no-restricted-globals',
                message:
                    "Unexpected use of 'parent'. Limiter la lecture au contexte local.",
                line: 2,
                column: 12,
            },
        },
        profile === 'angular-pwa'
            ? {
                  file: 'src/texte.html',
                  good: '<p>{{ texte }}</p>\n',
                  bad: '<p [innerHTML]="texte"></p>\n',
                  expected: {
                      ruleId: 'no-restricted-syntax',
                      message: 'Utiliser une interpolation Angular.',
                      line: 1,
                      column: 4,
                  },
              }
            : {
                  file: 'src/texte.tsx',
                  good: 'export function Texte({ texte }: { texte: string }) {\n    return <p>{texte}</p>;\n}\n',
                  bad: 'export function Texte({ texte }: { texte: string }) {\n    return <p dangerouslySetInnerHTML={{ __html: texte }} />;\n}\n',
                  expected: {
                      ruleId: 'no-restricted-syntax',
                      message: 'Rendre un enfant JSX.',
                      line: 2,
                      column: 15,
                  },
              },
    ];
}

export function checkCode(code, reports, path, expected) {
    assert.equal(code, expected ? 1 : 0);
    assert.equal(reports.length, 1);
    const [report] = reports;
    assert.equal(report.filePath, path);
    assert.equal(report.fatalErrorCount, 0);
    assert.equal(report.warningCount, 0);
    assert.equal(report.errorCount, expected ? 1 : 0);
    assert.deepEqual(report.suppressedMessages ?? [], []);
    assert.deepEqual(
        report.messages.map(
            ({ ruleId, message, line, column, severity, fatal }) => {
                assert.ok(!fatal);
                return { ruleId, message, line, column, severity };
            }
        ),
        expected ? [{ ...expected, severity: 2 }] : []
    );
}
