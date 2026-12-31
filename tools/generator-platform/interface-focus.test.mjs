// Première application réelle (F22, F18, F27) : un arrêt de tabulation se juge
// de la même façon sur les deux piles ; le jeton de typographie abrégé et le
// multiple de la grille passent. Moteurs réels, règles rendues au produit.
import assert from 'node:assert/strict';
import test from 'node:test';

import angular from 'angular-eslint';
import { Linter } from 'eslint';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import stylelint from 'stylelint';
import ts from 'typescript-eslint';

import { codeRules } from './core/interface-code.mjs';
import { FOCUS_RULE, focusOptions } from './core/interface-focus.mjs';
import { renderAdvice } from './renderers/product-interface-advice.mjs';
import { renderSourceStylelint } from './renderers/source-stylelint.mjs';

const lint = new Linter();
const verify = (text, filename, options) => {
    const messages = lint.verify(text, [options], { filename });
    assert.ok(!messages.some(({ fatal }) => fatal), JSON.stringify(messages));
    return messages.length;
};
const html = (text) =>
    verify(text, 'page.html', {
        files: ['**/*.html'],
        languageOptions: { parser: angular.templateParser },
        rules: {
            'no-restricted-syntax': ['error', ...codeRules('angular-pwa').html],
        },
    });
const jsx = (text) =>
    verify(text, 'page.tsx', {
        files: ['**/*.tsx'],
        languageOptions: {
            parser: ts.parser,
            parserOptions: { ecmaFeatures: { jsx: true } },
        },
        plugins: { 'jsx-a11y-x': jsxA11y },
        rules: {
            [FOCUS_RULE]: ['error', focusOptions],
            'no-restricted-syntax': ['error', ...codeRules('react-spa').jsx],
        },
    });

test('arrêt de tabulation : même verdict sur les deux piles', () => {
    // Le même élément, écrit pour chaque pile ; nombre de refus attendu.
    for (const [element, refused] of [
        ['<div TAB role="region" aria-labelledby="titre"></div>', 0],
        ['<div TAB role="tabpanel" aria-label="x"></div>', 0],
        ['<div TAB role="button"></div>', 0],
        ['<button TAB></button>', 0],
        ['<summary TAB></summary>', 0],
        ['<div tabindex="-1"></div>', 0],
        ['<app-liste TAB></app-liste>', 0],
        ['<div TAB role="region"></div>', 1],
        ['<div TAB aria-label="x"></div>', 1],
        ['<div TAB role="note" aria-label="x"></div>', 1],
        ['<table TAB></table>', 1],
        ['<section TAB aria-label="x"></section>', 1],
    ]) {
        const view = (stop) => element.replace('TAB', stop);
        for (const stop of [
            'tabindex="0"',
            '[tabindex]="0"',
            '[attr.tabindex]="0"',
        ])
            assert.equal(html(view(stop)), refused, view(stop));
        const react = element
            .replace('TAB', 'tabIndex={0}')
            .replace('tabindex="-1"', 'tabIndex={-1}');
        assert.equal(jsx(react), refused, react);
    }
    // Ce que l'exécution seule décide n'est pas jugé.
    assert.equal(html('<div [attr.tabindex]="actif ? 0 : -1"></div>'), 0);
    assert.equal(html('<div tabindex="0" [attr.role]="role"></div>'), 0);
    assert.equal(jsx('<div tabIndex={0} role="region" {...p} />'), 0);
});

const module = (text) =>
    import('data:text/javascript,' + encodeURIComponent(text)).then(
        ({ default: config }) => config
    );
async function styles(config, body) {
    const { results } = await stylelint.lint({
        code: `.a {\n    ${body};\n}\n`,
        config: { ...config, reportUnscopedDisables: undefined },
    });
    assert.deepEqual(results[0].invalidOptionWarnings, []);
    return results[0].warnings.map(({ text }) => text.replace(/ \(.*$/, ''));
}

test('police abrégée : un échelon publié ou l’héritage, rien d’autre', async () => {
    const config = await module(renderSourceStylelint());
    for (const value of [
        'var(--socle-typography-body-small)',
        'var( --socle-typography-title-large )',
        'inherit',
    ])
        assert.deepEqual(await styles(config, `font: ${value}`), [], value);
    for (const value of [
        '12px serif',
        'initial',
        'unset',
        'caption',
        'var(--socle-typography-body-small-size)',
        'var(--socle-spacing-base)',
        'bold var(--socle-typography-body-small)',
    ])
        assert.deepEqual(
            await styles(config, `font: ${value}`),
            ['Utiliser l’échelle typographique.'],
            value
        );
});

test('avis d’espacement : un multiple de la grille, dans les deux ordres', async () => {
    const config = await module(
        renderAdvice('react-spa', 'app')['stylelint.advice.config.mjs']
    );
    for (const value of [
        'calc(4 * var(--socle-spacing-base))',
        'calc(var(--socle-spacing-base) * 4)',
        'var(--socle-spacing-base) calc(2 * var(--socle-spacing-base))',
    ])
        assert.deepEqual(await styles(config, `gap: ${value}`), [], value);
    for (const value of [
        '13px',
        'calc(4 * 3px)',
        'calc(4px + var(--socle-spacing-base))',
        'calc(4 * var(--autre))',
        'calc(4 * 2 * var(--socle-spacing-base))',
    ])
        assert.deepEqual(
            await styles(config, `gap: ${value}`),
            ['Comparer cet écart à la grille d’espacement.'],
            value
        );
});
