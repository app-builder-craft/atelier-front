import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { adviceRows } from './core/interface-advice.mjs';
import {
    INTERFACE_GUIDE,
    interfaceReferences,
} from './core/interface-rules.mjs';
import { interfaceLibraryName, interfaceRoot } from './core/socle-names.mjs';
import { adviceCases, profiles } from './test-support/m7-advice-cases.mjs';
import {
    adviceReport,
    checkLint,
    lintMessages,
    notice,
    parentError,
} from './test-support/m7-advice-oracle.mjs';
import { nxTarget } from './test-support/native-product.mjs';
import {
    checkAdviceGuide,
    checkReport,
    expectedAdvice,
    requireDriftDetection,
} from './test-support/m8-advice-guide.mjs';

test('C10 — catalogue des conseils, table et contre-épreuves', () => {
    const references = interfaceReferences();
    checkAdviceGuide(references);
    checkAdviceGuide(INTERFACE_GUIDE);
    const rows = INTERFACE_GUIDE.filter((row) => row.family === 'conseils');
    requireDriftDetection(rows, checkAdviceGuide, [
        'id',
        'message',
        'risk',
        'solution',
        'decision',
        'group',
        'level',
    ]);
    for (const profile of profiles) {
        const options = adviceRows(profile);
        const expected = expectedAdvice(profile);
        assert.equal(options.length, expected.length);
        for (const { id, message, risk, solution, group } of expected) {
            const rule =
                id === 'espacement'
                    ? 'declaration-property-value-allowed-list'
                    : 'no-restricted-syntax';
            const entry = references.find((item) => item.id === id);
            assert.equal(entry.severity, 'warn');
            if (group === 'S') assert.deepEqual(entry.required.names, [rule]);
            else assert.deepEqual(entry.rules, [rule]);
            const found = options.filter((row) => row.id === id);
            assert.equal(found.length, 1, id);
            const { options: selectors, ...metadata } = found[0];
            assert.deepEqual(metadata, {
                id,
                group,
                message,
                motif: risk,
                solution,
                rule,
            });
            if (group !== 'S') {
                assert.ok(selectors.length);
                for (const selector of selectors)
                    assert.equal(selector.message, message);
            }
        }
    }
});

// #2156 conserve les verdicts du scénario parent et le mutant de niveau.
// Contrôler ici les liaisons des deux parcours sans rejouer leurs commandes.
function journeys(fixture, profile) {
    const link = expectedAdvice(profile).find(
        (row) => row.id === 'a-href-internal'
    );
    assert.deepEqual(notice, {
        id: link.id,
        message: link.message,
        severity: 1,
        motif: link.risk,
        solution: link.solution,
    });
    const windowRule = INTERFACE_GUIDE.find((row) => row.id === 'fenêtre');
    assert.equal(windowRule.level, 'E');
    assert.equal(windowRule.message, 'Limiter la lecture au contexte local.');
    const { scenarios } = fixture;
    assert.deepEqual(
        scenarios.map((s) => s.name),
        ['lecture', 'brouillon']
    );
    for (const scenario of scenarios) {
        assert.equal(scenario.plain, scenarios[0].plain);
        for (const stage of [
            'conseil',
            'conseil-et-faute',
            'parametre-local',
        ]) {
            const [, body, script, advised, refused] = scenario.stages.find(
                (row) => row[0] === stage
            );
            const markup = fixture.path === fixture.scriptPath ? script : body;
            assert.equal(
                markup.includes('<textarea'),
                scenario.name === 'brouillon'
            );
            assert.ok(markup.includes(scenario.plain));
            assert.equal(advised, true);
            assert.equal(refused, stage === 'conseil-et-faute');
            const error = parentError(fixture, scenario);
            assert.equal(error.severity, 2);
            assert.equal(error.ruleId, 'no-restricted-globals');
            assert.equal(
                error.message,
                "Unexpected use of 'parent'. " + windowRule.message
            );
            if (refused)
                assert.equal(
                    script
                        .split('\n')
                        [error.line - 1].slice(
                            error.column - 1,
                            error.column + 5
                        ),
                    'parent'
                );
        }
    }
}

function anchor(source, token) {
    const [before, ...rest] = source.split(token);
    assert.equal(rest.length, 1, token);
    const lines = before.split('\n');
    return { line: lines.length, column: lines.at(-1).length + 1 };
}

function otherAdvice(angular) {
    const date = `export function afficher(date: Date, langue: string) {
    return {
        langue,
        valeur: date.toLocaleDateString(langue),
        instant: date.toISOString(),
    };
}
`;
    const table = angular
        ? `<table class="liste" data-cell-padding="7">
    <caption i18n="Légende du tableau@@c8.table.caption">Dates</caption>
    <tbody><tr><td i18n="Valeur du tableau@@c8.table.value">Aujourd’hui</td></tr></tbody>
</table>
`
        : `export function Liste({ caption, valeur }: { caption: string; valeur: string }) {
    return <table className="liste" data-cell-padding="7">
        <caption>{caption}</caption>
        <tbody><tr><td>{valeur}</td></tr></tbody>
    </table>;
}
`;
    const attribute = angular ? 'cellpadding' : 'cellPadding';
    const css =
        '.btn {\n    display: grid;\n    gap: var(--socle-spacing-base);\n}\n';
    const cases = [
        {
            id: 'langue-implicite',
            file: 'date.ts',
            good: date,
            bad: date.replace(
                'toLocaleDateString(langue)',
                'toLocaleDateString()'
            ),
            token: 'date.toLocaleDateString()',
        },
        {
            id: 'espacement-html',
            file: angular ? 'liste.html' : 'liste.tsx',
            good: table,
            bad: table.replace(
                ' data-cell-padding',
                ` ${attribute}="7" data-cell-padding`
            ),
            token: `${attribute}="7"`,
        },
        {
            id: 'espacement',
            file: 'grille.css',
            good: css,
            // Même écart que le témoin non bloquant de m7-style-cases.mjs.
            bad: css.replace('var(--socle-spacing-base)', '13px'),
            token: '13px',
        },
    ];
    if (angular) {
        const component = `import { Component, Input } from '@angular/core';

@Component({
    selector: 'app-c8-hote',
    templateUrl: './hote.html',
})
export class HoteComponent {
    @Input() active = false;

    toggle() {
        this.active = !this.active;
    }
}
`;
        cases.push({
            id: 'liaison-hôte',
            file: 'hote.ts',
            good: component,
            bad: component
                .replace('Component, Input', 'Component, HostBinding, Input')
                .replace(
                    '    @Input() active = false;',
                    `    @Input() active = false;

    @HostBinding('class.active')
    get activeClass() {
        return this.active;
    }`
                ),
            token: "HostBinding('class.active')",
        });
    }
    return cases;
}

async function runAdvice(t, root, project, stage) {
    const folder = join(root, 'tmp', 'lint-advice', 'app');
    const before = await readdir(folder).catch((error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
    });
    const result = await nxTarget(root, project, 'lint-advice');
    t.diagnostic(JSON.stringify({ stage, result }));
    const report = adviceReport(result);
    const added = (await readdir(folder)).filter(
        (name) => name.startsWith('run-') && !before.includes(name)
    );
    assert.equal(added.length, 1, stage);
    const saved = await readFile(join(folder, added[0], 'advice.json'), 'utf8');
    assert.deepEqual(JSON.parse(saved), report);
    return report.advice;
}

async function runStrict(t, root, project, paths, stage, expected) {
    const result = await nxTarget(root, project, 'lint', ['--format=json']);
    t.diagnostic(JSON.stringify({ stage, result }));
    checkLint(result.code, lintMessages(root, result, paths), expected);
}

// Le corpus groupé fixe les métadonnées C10. Les états suivants isolent
// les autres avis C8 sur les mêmes fichiers, avec restauration entre états.
for (const profile of profiles) {
    test(
        'C10 — dérive de la synthèse et isolation C8 ' + profile,
        async (t) => {
            const fixture = await adviceCases(t, profile);
            journeys(fixture, profile);
            const { root, path, scriptPath, original, originalScript } =
                fixture;
            const angular = profile === 'angular-pwa';
            const project = interfaceLibraryName('app');
            const [, body, script] = fixture.scenarios[0].stages.find(
                (row) => row[0] === 'conseil'
            );
            const dir = await mkdtemp(
                join(root, interfaceRoot('app'), 'src', 'c10-')
            );
            const cases = otherAdvice(angular);
            const paths = { 'a-href-internal': path };
            const strictPaths = [...new Set([path, scriptPath])];
            for (const item of cases) {
                const file = join(dir, item.file);
                paths[item.id] = relative(root, file);
                await writeFile(file, item.bad, { flag: 'wx' });
                if (item.id !== 'espacement') strictPaths.push(paths[item.id]);
            }
            if (angular) {
                const view = join(dir, 'hote.html');
                await writeFile(
                    view,
                    '<button type="button" class="btn" [class.active]="active" [attr.aria-pressed]="active" (click)="toggle()" i18n="Action du témoin@@c8.host.action">Filtrer</button>\n',
                    { flag: 'wx' }
                );
                strictPaths.push(relative(root, view));
            }

            try {
                if (angular) await writeFile(join(root, path), body);
                await writeFile(join(root, scriptPath), script);
                const grouped = await runAdvice(
                    t,
                    root,
                    project,
                    'conseils-groupés'
                );
                requireDriftDetection(
                    grouped,
                    (entries) => checkReport(profile, entries, paths),
                    ['id', 'message', 'motif', 'solution', 'severity']
                );
                // CSS reste couvert par le témoin C4. Le lint Nx isolé impose
                // ici un résultat ESLint pour chaque fichier TS, TSX ou HTML.
                await runStrict(t, root, project, strictPaths, 'strict-groupé');

                if (angular) await writeFile(join(root, path), original);
                await writeFile(join(root, scriptPath), originalScript);
                for (const { file, good } of cases) {
                    await writeFile(join(dir, file), good);
                }
                const expected = expectedAdvice(profile);
                for (const { id, file, good, bad, token } of cases) {
                    const target = join(dir, file);
                    const row = expected.find((item) => item.id === id);
                    assert.ok(row, id);
                    assert.notEqual(good, bad, id);
                    await writeFile(target, bad);
                    try {
                        const isolated = await runAdvice(t, root, project, id);
                        assert.deepEqual(isolated, [
                            {
                                id,
                                path: paths[id],
                                ...anchor(bad, token),
                                severity: 1,
                                message: row.message,
                                motif: row.risk,
                                solution: row.solution,
                            },
                        ]);
                    } finally {
                        await writeFile(target, good);
                    }
                    assert.equal(await readFile(target, 'utf8'), good);
                }

                const code = cases[0];
                const target = join(dir, code.file);
                const token = 'location.assign(url)';
                const bad =
                    code.good +
                    `\nexport function navigationInterdite(url: string) {
    ${token};
}
`;
                await writeFile(target, bad);
                try {
                    await runStrict(
                        t,
                        root,
                        project,
                        strictPaths,
                        'navigation-bloquée',
                        {
                            path: paths[code.id],
                            ...anchor(bad, token),
                            ruleId: 'no-restricted-syntax',
                            severity: 2,
                            message: 'Naviguer avec le routeur de la pile.',
                        }
                    );
                    assert.deepEqual(
                        await runAdvice(t, root, project, 'conseils-restaurés'),
                        []
                    );
                } finally {
                    await writeFile(target, code.good);
                }
                assert.equal(await readFile(target, 'utf8'), code.good);
                await runStrict(
                    t,
                    root,
                    project,
                    strictPaths,
                    'strict-restauré'
                );
            } finally {
                if (angular) await writeFile(join(root, path), original);
                await writeFile(join(root, scriptPath), originalScript);
            }
        }
    );
}
