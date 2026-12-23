import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';

import { interfaceRoot } from './core/socle-names.mjs';
import { renderThemeTailwind } from './renderers/theme-tailwind-renderer.mjs';
import {
    nativeEnv,
    nativeProduct,
    run,
} from './test-support/native-product.mjs';
import {
    checkGridVerdict,
    checkGridCss,
    steps,
    gridPage,
} from './test-support/m7-grid-cases.mjs';

for (const profile of ['angular-pwa', 'react-spa']) {
    test('C5 — sortie des utilitaires de grille ' + profile, async (t) => {
        const { root } = await nativeProduct(t, profile);
        const cwd = join(root, interfaceRoot('app'));
        const outputs = [];
        for (const [index, step] of steps.entries()) {
            const { file, body } = gridPage(profile, step);
            const page = join(cwd, file);
            await mkdir(dirname(page), { recursive: true });
            await writeFile(page, body);
            const source = [
                '@import "tailwindcss/theme.css" layer(theme);',
                '@import "tailwindcss/utilities.css" layer(utilities) source(none);',
                '@source "./' + file + '";',
                renderThemeTailwind(),
            ].join('\n');
            const { css } = await postcss([
                tailwind({ optimize: false }),
            ]).process(source, { from: join(cwd, 'sonde-' + index + '.css') });
            const output = 'sonde-' + index + '.css';
            const path = join(cwd, output);
            await writeFile(path, css, { flag: 'wx' });
            const bytes = await readFile(path);
            assert.deepEqual(bytes, Buffer.from(css));
            const current = bytes.toString('utf8');
            checkGridCss(current, step);
            const result = await run(
                process.execPath,
                [
                    join(root, 'node_modules/stylelint/bin/stylelint.mjs'),
                    '--config=stylelint.compiled.config.mjs',
                    '--formatter=json',
                    output,
                ],
                { cwd, env: nativeEnv(root), timeout: 60000 }
            ).then(
                (value) => ({ ...value, code: 0 }),
                (error) => {
                    if (error.code !== 2) throw error;
                    return error;
                }
            );
            assert.deepEqual(
                await readFile(path),
                bytes,
                'CSS changé pendant le contrôle'
            );
            const reports = JSON.parse(result.stderr);
            assert.equal(reports.length, 1);
            const [report] = reports;
            assert.equal(report.source, path);
            assert.notEqual(report.ignored, true);
            assert.deepEqual(report.parseErrors ?? [], []);
            assert.deepEqual(report.invalidOptionWarnings ?? [], []);
            assert.equal(report.errored, step.alpha);
            checkGridVerdict(current, step, result.code, report.warnings);
            outputs.push({
                css: current,
                code: result.code,
                warnings: report.warnings,
            });
        }
        // Ces contre-exemples portent sur la transformation du test uniquement.
        const [initial, mixed, restored] = outputs;
        const reject = (css, step, reason) =>
            assert.throws(() => checkGridCss(css, step), reason);
        reject('', steps[0], /CSS vide/);
        reject(
            mixed.css.replace(
                'background-color: var(--socle-color-primary)',
                'background-color: transparent'
            ),
            steps[1],
            /repli du mélange/
        );
        reject(
            mixed.css.replace(
                'color-mix(in lab, red, red)',
                'color-mix(in lab, blue, red)'
            ),
            steps[1],
            /condition du mélange/
        );
        reject(
            mixed.css.replace(
                'color-mix(in oklab,',
                'transparent; background-color: color-mix(in oklab,'
            ),
            steps[1],
            /contenu du mélange/
        );
        reject(
            '/* ' + initial.css.replaceAll('*/', '* /') + ' */',
            steps[0],
            /utilitaire absent/
        );
        assert.throws(
            () =>
                checkGridVerdict(
                    initial.css,
                    steps[2],
                    initial.code,
                    initial.warnings
                ),
            /largeur périmée/
        );
        reject(mixed.css, steps[0], /couleurs cumulées/);
        reject(initial.css, steps[1], /couleurs cumulées/);
        reject(initial.css + '\n' + mixed.css, steps[1], /couleurs cumulées/);
        reject(mixed.css + '\n' + initial.css, steps[0], /couleurs cumulées/);
        reject(initial.css + '\n' + restored.css, steps[2], /largeur périmée/);
        reject(
            restored.css + '\n' + restored.css,
            steps[2],
            /sélecteur dupliqué/
        );
        assert.throws(
            () =>
                checkGridCss(
                    restored.css.replace(/width:\s*39rem/, 'height: 39rem'),
                    steps[2]
                ),
            assert.AssertionError
        );
    });
}
