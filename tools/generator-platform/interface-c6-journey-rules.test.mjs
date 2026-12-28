import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { ESLint } from 'eslint';
import { interfaceRoot } from './core/socle-names.mjs';
import {
    nativeEnv,
    nativeProduct,
    run,
} from './test-support/native-product.mjs';

const propertyRule = 'no-restricted-properties';
const syntaxRule = 'no-restricted-syntax';
const typedRule = '@typescript-eslint/no-floating-promises';

// Témoins #2116, indépendants de la table du renderer.
const assertion =
    "await expect(page.getByText('Refus attendu')).toBeVisible();";
const body = `async ({ page }) => { ${assertion} }`;
const scenario = (callee) => `${callee}('refus attendu', ${body});`;
const suite = (callee) => `${callee}('groupe', () => { ${scenario('test')} });`;
const imports = "import { expect, test } from '@playwright/test';\n";
const testOnly = "import { test } from '@playwright/test';\n";

const healthy = [
    imports + scenario('test'),
    imports + suite('test.describe'),
    imports + `test('refus attendu', { tag: '@refus' }, ${body});`,
    imports +
        "test('homonymes métier', () => { const tri = { skip: 1, only: 2, fixme: 3, fail: 4, describe: { only: 5 } }; expect([tri.skip, tri.only, tri.fixme, tri.fail, tri.describe.only]).toEqual([1, 2, 3, 4, 5]); });",
    testOnly + "test.describe.configure({ mode: 'serial' });",
];

const propertyOptions = [
    ['skip', 'Exécuter les parcours prévus.'],
    ['only', 'Exécuter les parcours prévus.'],
    ['fixme', 'Exécuter les parcours prévus.'],
    ['fail', 'Vérifier le contenu du refus affiché.'],
];
const groupMessage = 'Exécuter tous les parcours prévus du groupe.';
const emptyMessage = 'Exécuter et vérifier le geste.';

function diagnostic(ruleId, message, source, mark) {
    const offset = source.indexOf(mark);
    assert.ok(offset >= 0, mark);
    const before = source.slice(0, offset).split('\n');
    return {
        ruleId,
        message,
        severity: 2,
        line: before.length,
        column: before.at(-1).length + 1,
    };
}

const faults = [
    ...propertyOptions.map(([property, message]) => {
        const member = 'test.' + property;
        const source = imports + scenario(member);
        return {
            key: property,
            rule: propertyRule,
            option: { object: 'test', property, message },
            source,
            diagnostic: diagnostic(
                propertyRule,
                `'${member}' is restricted from being used. ${message}`,
                source,
                member
            ),
        };
    }),
    ...[
        'test.describe.skip',
        'test.describe.only',
        'test.describe.fixme',
        "test['describe']['only']",
    ].map((member) => {
        const source = imports + suite(member);
        return {
            key: 'groupe',
            rule: syntaxRule,
            option: { message: groupMessage },
            source,
            diagnostic: diagnostic(syntaxRule, groupMessage, source, member),
        };
    }),
    ...[
        "test('vide', () => {});",
        "test('vide', async () => {});",
        "test('vide', { tag: '@refus' }, function () { /* vide */ });",
    ].map((snippet) => {
        const source = testOnly + snippet;
        return {
            key: 'vide',
            rule: syntaxRule,
            option: { message: emptyMessage },
            source,
            diagnostic: diagnostic(
                syntaxRule,
                emptyMessage,
                source,
                snippet.includes('/* vide */') ? '{ /* vide */ }' : '{}'
            ),
        };
    }),
];

const inherited = [
    {
        source: 'export const lire = () => document.cookie;',
        rule: propertyRule,
        mark: 'document.cookie',
        message:
            "'cookie' is restricted from being used. Passer par la session publique.",
    },
    {
        source: 'export const quitter = (url: string) => location.assign(url);',
        rule: syntaxRule,
        mark: 'location.assign',
        message: 'Naviguer avec le routeur de la pile.',
    },
];

// Même contexte Nx et même JSON brut que le banc de réception M7 Vitest.
// Regrouper les fichiers soumis à une même configuration.
function inspector(root, cwd, directory, t) {
    let call = 0;
    return async function checkReports(config, entries) {
        const expected = new Map(
            entries.map(({ path, diagnostic }) => [
                path,
                diagnostic ? [diagnostic] : [],
            ])
        );
        const output = join(directory, ++call + '.json');
        const result = await run(
            process.execPath,
            [
                join(root, 'node_modules/eslint/bin/eslint.js'),
                '--config',
                config,
                '--max-warnings=0',
                '--format=json',
                '--output-file',
                output,
                ...expected.keys(),
            ],
            { cwd, env: nativeEnv(root), timeout: 60000 }
        ).then(
            (success) => ({ ...success, code: 0 }),
            (error) => {
                if (error.code !== 1) throw error;
                return error;
            }
        );
        assert.doesNotMatch(
            result.stdout + result.stderr,
            /No cached ProjectGraph|The rule will be skipped/
        );
        const raw = await readFile(output, 'utf8');
        t.diagnostic(JSON.stringify({ config, call, code: result.code, raw }));
        assert.equal(
            result.code,
            [...expected.values()].some((diagnostics) => diagnostics.length)
                ? 1
                : 0
        );
        const reports = JSON.parse(raw);
        assert.equal(reports.length, expected.size);
        for (const report of reports) {
            const path = report.filePath;
            assert.ok(expected.has(path), path);
            const diagnostics = expected.get(path);
            expected.delete(path);
            assert.equal(
                report.fatalErrorCount,
                0,
                JSON.stringify(report.messages)
            );
            assert.equal(
                report.warningCount,
                0,
                JSON.stringify(report.messages)
            );
            assert.equal(
                report.errorCount,
                diagnostics.length,
                JSON.stringify(report.messages)
            );
            assert.deepEqual(report.suppressedMessages, []);
            assert.deepEqual(
                report.messages.map(
                    ({ ruleId, message, severity, line, column }) => ({
                        ruleId,
                        message,
                        severity,
                        line,
                        column,
                    })
                ),
                diagnostics,
                path
            );
        }
        assert.equal(expected.size, 0);
    };
}

function variant(rule, option) {
    return `
import base from './eslint.config.mjs';
const rule = ${JSON.stringify(rule)};
const option = ${JSON.stringify(option)};
const groups = base.filter(
    (entry) => entry.files?.length === 1 && entry.files[0] === 'src/**/*.e2e.ts'
);
if (groups.length !== 1) throw new Error('Groupe P absent ou dupliqué');
const [group] = groups;
const tuple = group.rules[rule];
const match = (item) =>
    Object.entries(option).every(([key, value]) => item?.[key] === value);
if (tuple.filter(match).length !== 1) throw new Error('Option P absente ou dupliquée');
const rules = { ...group.rules, [rule]: tuple.filter((item) => !match(item)) };
export default base.map((entry) => entry === group ? { ...entry, rules } : entry);
`;
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(
        'C6 — règles cœur du groupe Parcours sur le rendu ' + profile,
        async (t) => {
            const { root } = await nativeProduct(t, profile);
            const cwd = join(root, interfaceRoot('app'));
            const directory = await mkdtemp(join(cwd, 'src', 'c6-p-'));
            const reports = await mkdtemp(join(root, 'c6-p-reports-'));
            const checkReports = inspector(root, cwd, reports, t);
            async function write(entry, extension = '.e2e.ts') {
                const path = join(directory, 'cas-' + ++index + extension);
                await writeFile(path, entry.source + '\n', { flag: 'wx' });
                return { ...entry, path };
            }

            let index = 0;
            const healthyFiles = await Promise.all(
                healthy.map((source) => write({ source }))
            );
            const faultFiles = await Promise.all(
                faults.map((entry) => write(entry))
            );
            const legacyFiles = await Promise.all(
                inherited.map(({ source, rule, message, mark }) =>
                    write({
                        source,
                        diagnostic: diagnostic(rule, message, source, mark),
                    })
                )
            );
            const ordinaryFiles = await Promise.all(
                legacyFiles.map((entry) => write(entry, '.ts'))
            );
            const ordinarySkip = await write(
                { source: imports + scenario('test.skip') },
                '.ts'
            );

            // Même préparation du graphe que le banc M7 Vitest.
            const graph = await run(
                process.execPath,
                [
                    join(root, 'node_modules/nx/dist/bin/nx.js'),
                    'show',
                    'projects',
                ],
                { cwd: root, env: nativeEnv(root), timeout: 60000 }
            );
            assert.ok(
                graph.stdout.split(/\r?\n/).includes('app-interface'),
                graph.stdout
            );
            const options = {
                cwd,
                overrideConfigFile: join(cwd, 'eslint.config.mjs'),
            };
            const lint = new ESLint(options);
            const probe = faultFiles[0].path;
            const baseline = await lint.calculateConfigForFile(probe);
            const ordinary = await lint.calculateConfigForFile(
                ordinarySkip.path
            );
            assert.equal(
                baseline.languageOptions.parserOptions.projectService,
                false
            );
            assert.deepEqual(baseline.languageOptions.parserOptions.project, [
                join(root, 'tsconfig.e2e.json'),
            ]);
            assert.equal(baseline.linterOptions.noInlineConfig, true);
            assert.equal(baseline.rules[typedRule][0], 2);
            assert.ok(!Object.hasOwn(baseline.plugins, 'vitest'));
            const properties = baseline.rules[propertyRule];
            const syntax = baseline.rules[syntaxRule];
            assert.equal(properties[0], 2);
            assert.equal(syntax[0], 2);
            assert.equal(
                properties.length,
                ordinary.rules[propertyRule].length + 4
            );
            assert.equal(syntax.length, ordinary.rules[syntaxRule].length + 2);
            assert.deepEqual(
                properties.slice(0, -4),
                ordinary.rules[propertyRule]
            );
            assert.deepEqual(syntax.slice(0, -2), ordinary.rules[syntaxRule]);
            assert.deepEqual(
                properties.slice(-4),
                propertyOptions.map(([property, message]) => ({
                    object: 'test',
                    property,
                    message,
                }))
            );
            assert.deepEqual(
                syntax.slice(-2).map(({ message }) => message),
                [groupMessage, emptyMessage]
            );
            await checkReports(options.overrideConfigFile, [
                ...healthyFiles,
                ...faultFiles,
                ...legacyFiles,
                ...ordinaryFiles,
                ordinarySkip,
            ]);

            for (const key of new Set(faultFiles.map((entry) => entry.key))) {
                const affected = faultFiles.filter(
                    (entry) => entry.key === key
                );
                const { rule, option } = affected[0];
                const selected = (item) =>
                    Object.entries(option).every(
                        ([name, value]) => item?.[name] === value
                    );
                const current = baseline.rules[rule];
                assert.equal(current.filter(selected).length, 1, key);
                const remaining = current.filter((item) => !selected(item));
                const config = join(cwd, `c6-p-sans-${key}.mjs`);
                await writeFile(config, variant(rule, option), { flag: 'wx' });
                const mutant = new ESLint({ cwd, overrideConfigFile: config });
                const resolved = await mutant.calculateConfigForFile(
                    affected[0].path
                );
                assert.deepEqual(resolved.rules, {
                    ...baseline.rules,
                    [rule]: remaining,
                });
                const other = faultFiles.find(
                    (entry) => entry.key !== key && entry.rule === rule
                );
                await checkReports(config, [
                    ...affected.map((entry) => ({
                        ...entry,
                        diagnostic: undefined,
                    })),
                    other,
                    ...legacyFiles,
                ]);
            }

            const restored = new ESLint(options);
            assert.deepEqual(
                (await restored.calculateConfigForFile(probe)).rules,
                baseline.rules
            );
            await checkReports(options.overrideConfigFile, [
                ...faultFiles,
                ...legacyFiles,
            ]);
        }
    );
}
