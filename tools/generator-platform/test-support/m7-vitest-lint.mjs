import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { nativeEnv, run } from './native-product.mjs';
import { mandatory, disabled } from './m7-vitest-cases.mjs';

export const standard = 'eslint.config.mjs';
export async function resolveRules(cwd, file, config = standard) {
    const lint = new ESLint({ cwd, overrideConfigFile: join(cwd, config) });
    return lint.calculateConfigForFile(join(cwd, file));
}

export function active(config) {
    assert.ok(config?.plugins?.vitest);
    assert.equal(config.languageOptions.parserOptions.projectService, true);
    for (const id of mandatory) assert.equal(config.rules[id]?.[0], 2, id);
}

export async function outside(cwd, file, typed = false) {
    const config = await resolveRules(cwd, file);
    if (typed) {
        assert.equal(
            config?.languageOptions.parserOptions.projectService,
            true,
            file
        );
        assert.equal(
            config.rules['@typescript-eslint/no-floating-promises']?.[0],
            2,
            file
        );
    }
    if (!config) return; // Chemin sans groupe applicable.
    assert.equal(Object.hasOwn(config.plugins, 'vitest'), false, file);
    assert.deepEqual(
        Object.keys(config.rules).filter((id) => id.startsWith('vitest/')),
        [],
        file
    );
}

export function verify(result, expected, severity = 2) {
    const { code, report } = result;
    assert.equal(code, expected ? 1 : 0);
    assert.equal(report.errorCount, expected && severity === 2 ? 1 : 0);
    assert.equal(report.warningCount, expected && severity === 1 ? 1 : 0);
    assert.deepEqual(
        report.messages.map(({ ruleId, message, severity, line, column }) => ({
            ruleId,
            message,
            severity,
            line,
            column,
        })),
        expected ? [{ ...expected, severity }] : []
    );
}

export async function inspector(t, root, cwd) {
    const directory = await mkdtemp(join(root, 'vitest-lint-'));
    const options = { cwd, env: nativeEnv(root), timeout: 60000 };
    const graph = await run(
        process.execPath,
        [join(root, 'node_modules/nx/dist/bin/nx.js'), 'show', 'projects'],
        { ...options, cwd: root }
    );
    assert.ok(
        graph.stdout.split(/\r?\n/).includes('app-interface'),
        graph.stdout
    );
    let count = 0;
    return async (file, source, config = standard) => {
        const path = join(cwd, file);
        await writeFile(path, source);
        const output = join(directory, ++count + '.json');
        const { code, stdout, stderr } = await run(
            process.execPath,
            [
                join(root, 'node_modules/eslint/bin/eslint.js'),
                '--config=' + config,
                '--max-warnings=0',
                '--format=json',
                '--output-file',
                output,
                file,
            ],
            options
        ).then(
            (r) => ({ ...r, code: 0 }),
            (error) => {
                if (error.code !== 1) throw error;
                return error;
            }
        );
        const raw = await readFile(output, 'utf8');
        t.diagnostic(
            JSON.stringify({ file, config, count, code, stdout, stderr, raw })
        );
        assert.doesNotMatch(
            stdout + stderr,
            /No cached ProjectGraph|The rule will be skipped/
        );
        const reports = JSON.parse(raw);
        assert.equal(reports.length, 1);
        const [report] = reports;
        assert.equal(report.filePath, path);
        assert.equal(report.fatalErrorCount, 0);
        assert.deepEqual(report.suppressedMessages, []);
        for (const message of report.messages)
            assert.ok(message.ruleId, message.message);
        return { code, report };
    };
}

// Modifier seulement la règle de U dans la copie du groupe déjà rendu.
// La suppression ne doit pas être simulée par une surcharge "off".
export function variant(remove) {
    return [
        "import base from './eslint.config.mjs';",
        'const key = ' + JSON.stringify(disabled) + ';',
        'const groups = base.filter(entry => entry.plugins?.vitest);',
        "if (groups.length !== 1 || groups[0].rules[key] !== 'error') throw Error(key);",
        'const rules = { ...groups[0].rules };',
        remove ? 'delete rules[key];' : "rules[key] = 'warn';",
        'export default base.map(entry => entry === groups[0] ? {...entry, rules} : entry);',
        '',
    ].join('\n');
}
