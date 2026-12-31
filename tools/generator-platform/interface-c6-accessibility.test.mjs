import assert from 'node:assert/strict';
import { FOCUS_RULE, focusOptions } from './core/interface-focus.mjs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import angular from 'angular-eslint';
import { ESLint } from 'eslint';
import jsx from 'eslint-plugin-jsx-a11y-x';
import { interfaceRoot } from './core/socle-names.mjs';
import {
    testInProduct,
    checkBoundary,
} from './test-support/c6-product-lint.mjs';

// Même image décorative, titre et gestionnaire clavier que les sondes
// isolées. Les libellés sont liés pour ne pas déclencher le contrôle i18n.
const cases = {
    'angular-pwa': [
        {
            rule: 'alt-text',
            mark: '<img',
            good: '<img src="fiche.svg" alt="" />',
            bad: '<img src="fiche.svg" />',
            message: '<img/> element must have a text alternative.',
        },
        {
            rule: 'elements-content',
            mark: '<h1',
            good: '<h1>{{ titre }}</h1>',
            bad: '<h1></h1>',
            message: '<h1> should have content',
        },
        {
            rule: 'click-events-have-key-events',
            mark: '<div',
            good: '<div role="link" tabindex="0" (click)="confirm()" (keydown.enter)="confirm()">{{ titre }}</div>',
            bad: '<div role="link" tabindex="0" (click)="confirm()">{{ titre }}</div>',
            message:
                'click must be accompanied by either keyup, keydown or keypress event for accessibility.',
        },
    ],
    'react-spa': [
        {
            rule: 'alt-text',
            mark: '<img',
            good: 'export const Image = () => <img src="fiche.svg" alt="" />;',
            bad: 'export const Image = () => <img src="fiche.svg" />;',
            message:
                'img elements must have an alt prop, either with meaningful text, or an empty string for decorative images.',
        },
        {
            rule: 'heading-has-content',
            mark: '<h1',
            good: 'export const Heading = () => <h1>{titre}</h1>; export declare const titre: string;',
            bad: 'export const Heading = () => <h1 />; export declare const titre: string;',
            message:
                'Headings must have content and the content must be accessible by a screen reader.',
        },
        {
            rule: 'click-events-have-key-events',
            mark: '<div',
            good: 'export const Action = ({ confirm, titre }: { confirm: () => void; titre: string }) => <div role="button" tabIndex={0} onClick={confirm} onKeyDown={confirm}>{titre}</div>;',
            bad: 'export const Action = ({ confirm, titre }: { confirm: () => void; titre: string }) => <div role="button" tabIndex={0} onClick={confirm}>{titre}</div>;',
            message:
                'Visible, non-interactive elements with click handlers must have at least one keyboard listener.',
        },
    ],
};

// Comparer les réglages résolus à ceux du greffon verrouillé, y compris
// ses options par défaut. Les identifiants des témoins restent indépendants.
function reference(isAngular) {
    const entries = isAngular
        ? angular.configs.templateAccessibility
        : [jsx.configs.recommended];
    const namespace = isAngular ? '@angular-eslint/template' : 'jsx-a11y-x';
    const plugin = isAngular
        ? angular.templatePlugin
        : jsx.configs.recommended.plugins[namespace];
    const preset = entries.find((entry) => entry.rules);
    const extension = isAngular ? 'html' : 'tsx';
    const files = ['**/*.' + extension];
    const configs = entries.map((entry) => ({ ...entry, files }));
    // Seul écart à la présélection : une zone défilante nommée reçoit un
    // arrêt de tabulation (WCAG 2.1.1, `core/interface-focus.mjs`).
    const adapted = isAngular ? {} : { [FOCUS_RULE]: ['error', focusOptions] };
    if (!isAngular) configs.push({ files, rules: adapted });
    return { namespace, plugin, preset, extension, configs, adapted };
}

function uniquePreset(entries, { preset, namespace, adapted }) {
    const candidates = entries.filter((entry) => entry.name === preset.name);
    assert.equal(candidates.length, 1, 'présélection absente ou dupliquée');
    const [selected] = candidates;
    assert.deepEqual(selected.rules, preset.rules);
    for (const id of Object.keys(preset.rules)) {
        const declarations = entries.filter((entry) =>
            Object.hasOwn(entry.rules ?? {}, id)
        );
        const own = Object.hasOwn(adapted, id);
        assert.equal(
            declarations.length,
            own ? 2 : 1,
            'règle absente ou dupliquée ' + id
        );
        if (own)
            assert.deepEqual(declarations[1].rules, { [id]: adapted[id] }, id);
    }
    // templateRecommended et templateAccessibility partagent template-base.
    if (namespace === 'jsx-a11y-x')
        assert.equal(
            entries.filter((entry) =>
                Object.hasOwn(entry.plugins ?? {}, namespace)
            ).length,
            1
        );
    return selected;
}

async function effective(lint, file, ref, expected) {
    const actual = await lint.calculateConfigForFile(file);
    assert.ok(actual, 'fichier ignoré ' + file);
    assert.equal(actual.plugins[ref.namespace], ref.plugin);
    assert.equal(actual.linterOptions.noInlineConfig, true);
    let active = 0;
    for (const id of Object.keys(ref.preset.rules)) {
        assert.deepEqual(actual.rules[id], expected.rules[id], id);
        if (expected.rules[id][0] === 0) continue;
        assert.equal(actual.rules[id][0], 2, id);
        active++;
    }
    assert.equal(active, ref.extension === 'html' ? 11 : 31);
    return actual;
}

async function inspect(lint, filePath, source, expected = []) {
    const results = await lint.lintText(source, { filePath });
    assert.equal(results.length, 1, filePath);
    const [report] = results;
    assert.equal(report.filePath, filePath);
    assert.equal(report.fatalErrorCount, 0, JSON.stringify(report.messages));
    assert.equal(report.warningCount, 0, JSON.stringify(report.messages));
    assert.equal(
        report.errorCount,
        expected.length,
        JSON.stringify(report.messages)
    );
    assert.deepEqual(
        report.messages.map(({ ruleId, message, severity, line, column }) => ({
            ruleId,
            message,
            severity,
            line,
            column,
        })),
        expected
    );
}

// Une faute par ligne, dans un même écran. Chaque correction retire le
// diagnostic au même emplacement, dans la configuration du produit rendu.
const reactScreen = [
    ['alt-text', '<img src={url} />', '<img src={url} alt="" />'],
    ['anchor-has-content', '<a href={url} />', '<a href={url}>{titre}</a>'],
    ['aria-props', '<div aria-labl={titre} />', '<div aria-label={titre} />'],
    [
        'aria-proptypes',
        '<div aria-hidden="maybe" />',
        '<div aria-hidden="true" />',
    ],
    ['aria-role', '<div role="impossible" />', '<div role="status" />'],
    [
        'click-events-have-key-events',
        '<div role="button" tabIndex={0} onClick={confirm}>{titre}</div>',
        '<div role="button" tabIndex={0} onClick={confirm} onKeyDown={confirm}>{titre}</div>',
    ],
    ['heading-has-content', '<h1 />', '<h1>{titre}</h1>'],
    [
        'no-access-key',
        '<button accessKey="s">{titre}</button>',
        '<button>{titre}</button>',
    ],
    [
        'no-noninteractive-tabindex',
        '<p tabIndex={0}>{titre}</p>',
        '<p>{titre}</p>',
    ],
    [
        'tabindex-no-positive',
        '<button tabIndex={1}>{titre}</button>',
        '<button tabIndex={0}>{titre}</button>',
    ],
];

async function checkReactScreen(lint, cwd, namespace, log) {
    const filePath = join(cwd, 'src', 'c6-screen.tsx');
    const screen = (column) =>
        [
            'export const Screen = ({ confirm, titre, url }: { confirm: () => void; titre: string; url: string }) => <>',
            ...reactScreen.map((row) => row[column]),
            '</>;',
        ].join('\n');
    await writeFile(filePath, screen(2), { flag: 'wx' });
    const diagnostics = async (source) => {
        const [report] = await lint.lintText(source, { filePath });
        assert.equal(
            report.fatalErrorCount,
            0,
            JSON.stringify(report.messages)
        );
        assert.deepEqual(report.suppressedMessages, []);
        return report.messages
            .filter(({ ruleId }) => ruleId?.startsWith(namespace + '/'))
            .map(({ ruleId, severity, line, column, message }) => ({
                ruleId,
                severity,
                line,
                column,
                message,
            }));
    };
    const found = await diagnostics(screen(1));
    assert.deepEqual(
        found.map(({ ruleId, severity, line }) => ({ ruleId, severity, line })),
        reactScreen.map(([rule], index) => ({
            ruleId: namespace + '/' + rule,
            severity: 2,
            line: index + 2,
        }))
    );
    assert.deepEqual(await diagnostics(screen(2)), []);
    for (const value of ['{false}', '"false"']) {
        const [report] = await lint.lintText(
            `export const Focus = () => <button autoFocus=${value} />;`,
            { filePath }
        );
        assert.equal(
            report.fatalErrorCount,
            0,
            JSON.stringify(report.messages)
        );
        assert.deepEqual(
            report.messages.map(({ ruleId, message, severity }) => ({
                ruleId,
                message,
                severity,
            })),
            [
                {
                    ruleId: 'no-restricted-syntax',
                    message: 'Ne pas employer autoFocus.',
                    severity: 2,
                },
            ]
        );
    }
    log(JSON.stringify(found));
}

for (const [profile, examples] of Object.entries(cases)) {
    const title = 'C6 — accessibilité de l’interface rendue ' + profile;
    await testInProduct(import.meta.url, profile, title, async (root, log) => {
        const cwd = join(root, interfaceRoot('app'));
        const path = join(cwd, 'eslint.config.mjs');
        const entries = (await import(pathToFileURL(path).href)).default;
        const ref = reference(profile === 'angular-pwa');
        const selected = uniquePreset(entries, ref);
        assert.throws(
            () => uniquePreset([...entries, selected], ref),
            /présélection absente ou dupliquée/
        );
        const lint = new ESLint({ cwd, overrideConfigFile: path });
        for (const { rule, good } of examples)
            await writeFile(
                join(cwd, 'src', 'c6-' + rule + '.' + ref.extension),
                good,
                { flag: 'wx' }
            );
        await checkBoundary(root, cwd, lint, log);
        const copy = (config) =>
            new ESLint({
                cwd,
                overrideConfigFile: true,
                overrideConfig: config,
            });
        const baseline = copy(ref.configs);
        if (profile === 'react-spa')
            await checkReactScreen(lint, cwd, ref.namespace, log);
        for (const { rule, good, bad, mark, message } of examples) {
            const file = join(cwd, 'src', 'c6-' + rule + '.' + ref.extension);
            const id = ref.namespace + '/' + rule;
            const expected = await baseline.calculateConfigForFile(file);
            const config = await effective(lint, file, ref, expected);
            assert.equal(config.rules[id][0], 2);
            const column = bad.indexOf(mark) + 1;
            assert.ok(column > 0);
            const fault = [
                { ruleId: id, message, severity: 2, line: 1, column },
            ];
            await inspect(lint, file, good);
            await inspect(lint, file, bad, fault);

            // Retirer la seule règle dans une copie du groupe rendu.
            const rules = { ...selected.rules };
            assert.throws(
                () =>
                    uniquePreset(
                        [...entries, { rules: { [id]: rules[id] } }],
                        ref
                    ),
                /règle absente ou dupliquée/
            );
            delete rules[id];
            const without = copy(
                entries.map((entry) =>
                    entry === selected ? { ...entry, rules } : entry
                )
            );
            const changed = await without.calculateConfigForFile(file);
            assert.equal(changed.rules[id], undefined, id);
            const remaining = { ...config.rules };
            delete remaining[id];
            assert.deepEqual(changed.rules, remaining);
            await assert.rejects(
                effective(without, file, ref, expected),
                (error) =>
                    error instanceof assert.AssertionError &&
                    error.message.includes(id)
            );
            await inspect(without, file, bad);
            await inspect(lint, file, bad, fault);
            await inspect(lint, file, good);
            log(id + ' severity=2 1:' + column + ' ' + message);
        }
    });
}
