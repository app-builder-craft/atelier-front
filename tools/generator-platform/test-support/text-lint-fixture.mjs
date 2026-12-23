import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import ts from 'typescript';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { checkBoundary } from './c6-product-lint.mjs';
import { nativeEnv, nativeProduct, run } from './native-product.mjs';

// Charger la configuration du projet d'interface, qui hérite de la racine
// rendue. Ne pas reconstruire une configuration de test à partir des sélecteurs.
export async function checkInterfaceTexts(t, profile, valid, invalid) {
    const { root } = await nativeProduct(t, profile);
    if (profile === 'angular-pwa')
        return inspect(root, profile, valid, invalid);
    // Le greffon Nx doit être chargé depuis la racine du produit.
    const { stdout, stderr } = await run(
        process.execPath,
        [
            fileURLToPath(import.meta.url),
            JSON.stringify({ profile, valid, invalid }),
        ],
        { cwd: root, env: nativeEnv(root), timeout: 90000 }
    );
    t.diagnostic(stdout);
    if (stderr) t.diagnostic(stderr);
    for (const text of [stdout, stderr])
        assert.doesNotMatch(
            text,
            /No cached ProjectGraph|The rule will be skipped/
        );
    assert.ok(stdout.endsWith('K1 React OK\n'), stdout);
}

if (import.meta.main) {
    const { profile, valid, invalid } = JSON.parse(process.argv[2]);
    assert.equal(profile, 'react-spa');
    await inspect(process.cwd(), profile, valid, invalid);
    console.log('K1 React OK');
}

async function inspect(root, profile, valid, invalid) {
    const cwd = join(root, 'libs/app-interface');
    const filePath = join(
        cwd,
        profile === 'angular-pwa' ? 'src/page.html' : 'src/k1.tsx'
    );
    if (profile === 'react-spa') {
        await writeFile(filePath, valid[0], { flag: 'wx' });
        const project = ts.getParsedCommandLineOfConfigFile(
            join(cwd, 'tsconfig.lib.json'),
            {},
            { ...ts.sys, onUnRecoverableConfigFileDiagnostic: assert.fail }
        );
        assert.deepEqual(project.errors, []);
        assert.ok(project.fileNames.includes(filePath), filePath);
    }
    const lint = new ESLint({
        cwd,
        overrideConfigFile: join(cwd, 'eslint.config.mjs'),
    });
    if (profile === 'react-spa')
        await checkBoundary(root, cwd, lint, console.log);
    const config = await lint.calculateConfigForFile(filePath);
    assert.equal(config.linterOptions.noInlineConfig, true);
    if (profile === 'react-spa')
        assert.equal(config.languageOptions.parserOptions.projectService, true);
    const [severity, ...rules] = config.rules['no-restricted-syntax'];
    assert.equal(severity, 2);
    const pairs = rules.map(({ selector, message }) =>
        JSON.stringify([selector, message])
    );
    assert.equal(new Set(pairs).size, pairs.length);
    // Les noms métier sont locaux au module. Les déclarer après le JSX
    // préserve les positions des diagnostics, même en présence de window.name.
    function source(code) {
        if (profile !== 'react-spa') return code;
        const declarations = [];
        if (/\bm(?:\.|\[)/.test(code))
            declarations.push(
                "declare const m: { 'app.title'(): string; hello(): string };"
            );
        if (/\bname\b/.test(code))
            declarations.push('export {};', 'declare const name: string;');
        if (!declarations.length) return code;
        return [code + ';', ...declarations, ''].join('\n');
    }
    for (const code of valid) {
        const [report] = await lint.lintText(source(code), { filePath });
        assert.equal(
            report.fatalErrorCount,
            0,
            JSON.stringify(report.messages)
        );
        assert.deepEqual(report.messages, [], code);
    }
    for (const [code, literal, message] of invalid) {
        const [report] = await lint.lintText(source(code), { filePath });
        assert.equal(
            report.fatalErrorCount,
            0,
            JSON.stringify(report.messages)
        );
        const column = code.indexOf(literal) + 1;
        assert.ok(column > 0, literal);
        assert.equal(report.errorCount, 1, code);
        assert.deepEqual(
            report.messages.map(
                ({ ruleId, message, severity, line, column }) => [
                    ruleId,
                    message,
                    severity,
                    line,
                    column,
                ]
            ),
            [['no-restricted-syntax', message, 2, 1, column]],
            code
        );
    }
}
