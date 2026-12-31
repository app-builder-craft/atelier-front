// Les refus gardés par le lot 10, jugés une fois par pile par les outils et
// la configuration réellement rendus. Un verdict est écrit pour chaque sonde
// et chaque pile, d'après l'intention de la sonde (corpus-verdicts-*.mjs) ;
// l'ensemble des fiches signalées doit lui être égal, dans les deux sens.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { join, posix } from 'node:path';
import test from 'node:test';

import ts from 'typescript';

import {
    INTERFACE_GUIDE,
    interfaceReferences,
    interfaceRules,
} from './core/interface-rules.mjs';
import { interfaceRoot } from './core/socle-names.mjs';
import counters from './test-support/corpus-verdicts-contre-sondes.mjs';
import styles from './test-support/corpus-verdicts-styles.mjs';
import code from './test-support/corpus-verdicts-code.mjs';
import views from './test-support/corpus-verdicts-vues.mjs';
import { APPLICATION } from './test-support/corpus-application.mjs';
import { CASES } from './test-support/corpus-cases.mjs';
import { ELSEWHERE, FAULTS } from './test-support/corpus-fiches.mjs';
import { PAGES, place } from './test-support/corpus-pages.mjs';
import {
    nativeEnv,
    nativeProduct,
    run,
} from './test-support/native-product.mjs';
import { COUNTER_PROBES, PAGE_PROBES } from './test-support/page-probes.mjs';

const PROFILES = ['angular-pwa', 'react-spa'];
const ADDED = [...CASES, ...FAULTS, ...APPLICATION];
const verdicts = new Map(
    [...code, ...views, ...styles, ...counters].map(([id, angular, react]) => [
        id,
        { 'angular-pwa': angular, 'react-spa': react ?? angular },
    ])
);

// Une règle propre à une seule fiche porte son nom ; sinon le message la
// désigne. Une règle officielle sans fiche garde son identifiant.
const owners = new Map();
for (const { id, rules, required } of interfaceReferences())
    for (const rule of [...rules, ...(required?.names ?? [])])
        owners.set(rule, [...(owners.get(rule) ?? []), id]);
const messages = new Map(
    INTERFACE_GUIDE.map(({ id, message }) => [message, id])
);
// Les règles reprises du lot 2 gardent leur propre message d'outil.
for (const { variants } of interfaceRules().rows)
    for (const { id, options } of variants)
        for (const { message } of options)
            if (message) messages.set(message, id);
messages.set("L'entrée de la coque n'est pas une API de l'interface.", 'coque');
function fiche({ rule, message }) {
    if (/^@typescript-eslint\/no-unsafe-/.test(rule)) return 'any';
    const text = message
        .replace(/^Unexpected use of '[^']+'\. /, '')
        .replace(/^'[^']+' is restricted from being used\. /, '')
        .replace(
            /^'[^']+' import(?: from '[^']+')? is restricted from being used(?: by a pattern)?\. /,
            ''
        )
        .replace(/ \([\w-]+\)$/, '');
    const named = messages.get(text);
    if (named) return named;
    const [owner, ...others] = owners.get(rule) ?? [];
    return owner && !others.length ? owner : rule;
}

// Sondes et écritures ajoutées, dans l'ordre, avec leur page porteuse.
function entries(profile) {
    const angular = profile === 'angular-pwa';
    const probes = [...PAGE_PROBES, ...COUNTER_PROBES].map((probe) => {
        const verdict = verdicts.get(probe.id)[profile];
        const file = verdict.source ? 'vue.tsx' : probe.file;
        return { ...probe, file, verdict, text: verdict.source ?? probe.text };
    });
    const added = ADDED.filter(
        ({ profile: only }) => !only || only === profile
    );
    return [...probes, ...added]
        .filter(({ verdict }) => verdict.kind !== 'sans objet')
        .map((entry, index) => ({
            ...entry,
            ...place(entry, angular, index),
        }));
}

async function judge(root, cwd, args, output) {
    const result = await run(process.execPath, args, {
        cwd,
        env: nativeEnv(root),
        maxBuffer: 64 * 1024 * 1024,
        timeout: 300_000,
    }).then(
        (value) => ({ ...value, code: 0 }),
        (error) => {
            if (typeof error.code !== 'number') throw error;
            return error;
        }
    );
    assert.doesNotMatch(
        result.stdout + result.stderr,
        /No cached ProjectGraph|The rule will be skipped/
    );
    return { code: result.code, reports: await output(result) };
}

test('corpus : un verdict par sonde et par pile, sans oubli ni reste', () => {
    const probes = [...PAGE_PROBES, ...COUNTER_PROBES];
    assert.equal(
        [...code, ...views, ...styles, ...counters].length,
        verdicts.size
    );
    assert.deepEqual(
        [...verdicts.keys()].sort(),
        probes.map(({ id }) => id).sort()
    );
    const known = new Set([
        ...INTERFACE_GUIDE.map(({ id }) => id),
        'prefer-const',
        '@typescript-eslint/no-unused-vars',
        '@typescript-eslint/no-unnecessary-type-assertion',
        '@typescript-eslint/unbound-method',
        '@angular-eslint/template/interactive-supports-focus',
        'jsx-a11y-x/anchor-is-valid',
        'jsx-a11y-x/media-has-caption',
        'jsx-a11y-x/no-noninteractive-element-interactions',
    ]);
    const all = [
        ...[...verdicts].flatMap(([id, pair]) =>
            PROFILES.map((profile) => [id + ' ' + profile, pair[profile]])
        ),
        ...ADDED.map(({ id, verdict }) => [id, verdict]),
    ];
    for (const [id, { kind, fiches, raison }] of all) {
        for (const name of fiches) assert.ok(known.has(name), id + name);
        assert.equal(new Set(fiches).size, fiches.length, id);
        assert.equal(kind === 'refus', !raison?.trim(), id);
        if (kind === 'refus') assert.ok(fiches.length, id);
    }
    for (const { id, file } of probes)
        if (!file.endsWith('.html') && !COUNTER_PROBES.some((p) => p.id === id))
            assert.ok(!verdicts.get(id)['react-spa'].source, id);
});

// Une fiche publiée mais jamais active ne protège rien. Les contrôles
// d'arbre, les essais unitaires et les parcours ont leurs propres preuves.
test('corpus : chaque fiche bloquante refuse une faute sur chaque pile', () => {
    const groups = {
        'angular-pwa': /^(?:R |R[HT]$|AR arbre|AR racine|[UP]$)/,
        'react-spa': /^(?:A |A[HT]$|AR arbre|AR racine|[UP]$)/,
    };
    for (const profile of PROFILES) {
        const proven = new Set([
            ...Object.keys(ELSEWHERE[profile]),
            ...entries(profile)
                .filter(({ verdict }) => verdict.kind === 'refus')
                .map(({ verdict }) => verdict.fiches[0]),
        ]);
        assert.deepEqual(
            INTERFACE_GUIDE.filter(
                ({ id, level, group }) =>
                    level === 'E' &&
                    !groups[profile].test(group) &&
                    !proven.has(id)
            ).map(({ id }) => id),
            [],
            profile
        );
    }
});

// Le corpus est jugé une fois par pile. Ce jugement vaut pour toute
// application de la pile si la configuration n'a pas d'autre source : la
// preuve native compare déjà les fichiers installés à ceux du rendu.
function configuration(files, app) {
    const pending = ['eslint.config.mjs', 'stylelint.config.mjs'].map((name) =>
        posix.join(interfaceRoot(app), name)
    );
    const closure = {};
    while (pending.length) {
        const path = pending.pop();
        if (Object.hasOwn(closure, path)) continue;
        const source = files[path];
        assert.equal(typeof source, 'string', path);
        closure[path] = source;
        const tree = ts.createSourceFile(
            path,
            source,
            ts.ScriptTarget.Latest,
            true
        );
        // Une lecture à l'exécution échapperait à la comparaison.
        (function visit(node) {
            assert.ok(
                node.kind !== ts.SyntaxKind.ImportKeyword ||
                    !ts.isCallExpression(node.parent),
                path
            );
            if (ts.isIdentifier(node) && node.parent.name !== node)
                assert.ok(!['process', 'require'].includes(node.text), path);
            const name = node.moduleSpecifier?.text;
            if (name?.startsWith('.'))
                pending.push(posix.join(posix.dirname(path), name));
            else if (name) assert.ok(!isBuiltin(name), path + ' ' + name);
            ts.forEachChild(node, visit);
        })(tree);
    }
    return closure;
}

for (const profile of PROFILES)
    test(`configuration : la pile et le nom de l’application, rien d’autre (${profile})`, async (t) => {
        const products = [];
        for (const [domain, session] of [
            ['observatory', true],
            ['equipment-hire', true],
            ['equipment-hire', false],
        ])
            products.push(await nativeProduct(t, profile, { domain, session }));
        const [reference, ...others] = products.map(({ files }) =>
            configuration(files, 'app')
        );
        assert.ok(
            Object.keys(reference).some((path) => path.includes(profile)),
            'module de règles de la pile'
        );
        for (const other of others) assert.deepEqual(other, reference);
        const renamed = Object.fromEntries(
            Object.entries(configuration(products[0].files, 'other')).map(
                (entry) =>
                    entry.map((text) => text.replace(/\bother\b/g, 'app'))
            )
        );
        assert.deepEqual(renamed, reference);
    });

for (const profile of PROFILES) {
    test('corpus jugé : ' + profile, { timeout: 600_000 }, async (t) => {
        const { root } = await nativeProduct(t, profile);
        const cwd = join(root, interfaceRoot('app'));
        const directory = 'src/corpus';
        await mkdir(join(cwd, directory));
        const witnesses = PAGES[profile].map(([name, source]) => ({
            id: 'page saine ' + name,
            path: 'saine-' + name,
            source,
            range: [1, 0],
            verdict: { kind: 'passe', fiches: [] },
        }));
        const sheet = [...witnesses, ...entries(profile)];
        for (const { path, source } of sheet)
            await writeFile(join(cwd, directory, path), source, { flag: 'wx' });
        // ESLint lit les frontières dans le graphe que Nx garde en cache.
        const graph = await run(
            process.execPath,
            [join(root, 'node_modules/nx/dist/bin/nx.js'), 'show', 'projects'],
            { cwd: root, env: nativeEnv(root), timeout: 120_000 }
        );
        assert.match(graph.stdout, /^app-interface$/m);
        const report = join(root, 'corpus-eslint.json');
        const eslint = await judge(
            root,
            cwd,
            [
                join(root, 'node_modules/eslint/bin/eslint.js'),
                '--config=eslint.config.mjs',
                '--max-warnings=0',
                '--format=json',
                '--output-file',
                report,
                directory,
            ],
            async () => JSON.parse(await readFile(report, 'utf8'))
        );
        assert.equal(eslint.code, 1);
        const stylelint = await judge(
            root,
            cwd,
            [
                join(root, 'node_modules/stylelint/bin/stylelint.mjs'),
                '--config=stylelint.config.mjs',
                '--max-warnings=0',
                '--formatter=json',
                directory + '/*.css',
            ],
            ({ stderr }) => JSON.parse(stderr)
        );
        assert.equal(stylelint.code, 2);
        const found = new Map([
            ...eslint.reports.map((item) => {
                assert.deepEqual(item.suppressedMessages, [], item.filePath);
                return [
                    item.filePath,
                    item.messages.map(({ ruleId, ...rest }) => ({
                        ...rest,
                        rule: ruleId ?? 'analyse',
                        blocking: rest.severity === 2 && !rest.fatal,
                    })),
                ];
            }),
            ...stylelint.reports.map((item) => {
                assert.ok(!item.ignored, item.source);
                assert.deepEqual(item.parseErrors, [], item.source);
                assert.deepEqual(item.invalidOptionWarnings, []);
                return [
                    item.source,
                    item.warnings.map((warning) => ({
                        ...warning,
                        message: warning.text,
                        blocking: warning.severity === 'error',
                    })),
                ];
            }),
        ]);
        assert.equal(found.size, sheet.length);
        const gaps = [];
        for (const { id, path, range, verdict } of sheet) {
            const items = found.get(join(cwd, directory, path));
            assert.ok(items, id + ' : fichier non jugé');
            const names = [...new Set(items.map(fiche))].sort();
            const expected = [...verdict.fiches].sort();
            // Angular retire <style> de l'arbre : le message porte alors sur
            // le document entier, sans ligne de la sonde.
            const outside = items.filter(
                (item) =>
                    !item.blocking ||
                    (fiche(item) !== 'template-style-text' &&
                        (item.line < range[0] || item.line > range[1]))
            );
            if (names.join() !== expected.join() || outside.length)
                gaps.push(
                    `${id} : attendu ${verdict.kind} [${expected}], obtenu [${names}]` +
                        (outside.length
                            ? ' hors de la sonde ' + JSON.stringify(outside)
                            : '')
                );
        }
        assert.deepEqual(gaps, []);
        t.diagnostic(
            `${profile} : ${sheet.length} fichiers, ` +
                ['refus', 'passe']
                    .map(
                        (kind) =>
                            sheet.filter((item) => item.verdict.kind === kind)
                                .length +
                            ' ' +
                            kind
                    )
                    .join(', ')
        );
    });
}
