import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { nativeProduct } from './native-product.mjs';

// Charger la configuration du projet d'interface, qui hérite de la racine
// rendue. Ne pas reconstruire une configuration de test à partir des sélecteurs.
export async function checkInterfaceTexts(t, profile, valid, invalid) {
    const { root } = await nativeProduct(t, profile);
    const cwd = join(root, 'libs/app-interface');
    const filePath = join(
        cwd,
        profile === 'angular-pwa' ? 'src/page.html' : 'src/page.tsx'
    );
    const lint = new ESLint({
        cwd,
        overrideConfigFile: join(cwd, 'eslint.config.mjs'),
    });
    const config = await lint.calculateConfigForFile(filePath);
    assert.equal(config.linterOptions.noInlineConfig, true);
    const [severity, ...rules] = config.rules['no-restricted-syntax'];
    assert.equal(severity, 2);
    const pairs = rules.map(({ selector, message }) =>
        JSON.stringify([selector, message])
    );
    assert.equal(new Set(pairs).size, pairs.length);
    for (const code of valid) {
        const [report] = await lint.lintText(code, { filePath });
        assert.deepEqual(report.messages, [], code);
    }
    for (const [code, literal, message] of invalid) {
        const [report] = await lint.lintText(code, { filePath });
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
