import assert from 'node:assert/strict';
import { realpath, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { nativeEnv, nativeProduct, run } from './native-product.mjs';

function report({ stdout, stderr }, diagnostic) {
    if (stdout) diagnostic(stdout);
    if (stderr) diagnostic(stderr);
    for (const text of [stdout, stderr]) {
        assert.doesNotMatch(
            text,
            /No cached ProjectGraph|The rule will be skipped/
        );
    }
}

// Nx détermine sa racine dès l’import. Isoler les caches et les modules de
// chaque produit avant même le chargement de sa configuration ESLint.
export async function testInProduct(url, profile, title, inspect) {
    const marker = 'C6 terminé ' + profile;
    if (process.argv[2] === '--c6-product') {
        if (process.argv[3] === profile) {
            await inspect(process.cwd(), console.log);
            console.log(marker);
        }
        return;
    }
    test(title, async (t) => {
        const { root } = await nativeProduct(t, profile);
        const result = await run(
            process.execPath,
            [fileURLToPath(url), '--c6-product', profile],
            { cwd: root, env: nativeEnv(root), timeout: 90000 }
        );
        report(result, (text) => t.diagnostic(text));
        assert.ok(result.stdout.endsWith(marker + '\n'), result.stdout);
    });
}

// Même témoin que M7. Le silence du greffon ne prouve pas que le graphe
// contient les deux applications, ni que la règle est effectivement active.
export async function checkBoundary(root, cwd, lint, diagnostic) {
    const plugin = createRequire(import.meta.resolve('@nx/eslint-plugin'));
    assert.equal(
        await realpath(plugin('@nx/devkit').workspaceRoot),
        await realpath(root)
    );
    const path = join(cwd, 'src/frontiere-nx.ts');
    const good = "export * from '@socle/app';\n";
    await writeFile(path, good, { flag: 'wx' });
    const graph = await run(
        process.execPath,
        [join(root, 'node_modules/nx/dist/bin/nx.js'), 'show', 'projects'],
        { cwd: root, env: nativeEnv(root), timeout: 60000 }
    );
    report(graph, diagnostic);
    for (const name of ['app-interface', 'app-socle', 'other-socle'])
        assert.ok(graph.stdout.split(/\r?\n/).includes(name), graph.stdout);
    const inspect = async (source, expected) => {
        const reports = await lint.lintText(source, { filePath: path });
        assert.equal(reports.length, 1);
        const [report] = reports;
        assert.equal(report.filePath, path);
        assert.equal(report.fatalErrorCount, 0);
        assert.deepEqual(report.suppressedMessages, []);
        assert.deepEqual(
            report.messages.map(
                ({ ruleId, messageId, message, line, column, severity }) => ({
                    ruleId,
                    messageId,
                    message,
                    line,
                    column,
                    severity,
                })
            ),
            expected ? [expected] : []
        );
    };
    await inspect(good);
    await inspect("export * from '@socle/other';\n", {
        ruleId: '@nx/enforce-module-boundaries',
        messageId: 'onlyTagsConstraintViolation',
        severity: 2,
        message:
            'A project tagged with "app:app" can only depend on libs tagged with "app:app"',
        line: 1,
        column: 1,
    });
    await inspect(good);
}
