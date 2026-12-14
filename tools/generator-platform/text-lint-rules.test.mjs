import assert from 'node:assert/strict';
import test from 'node:test';
import angular from 'angular-eslint';
import { Linter } from 'eslint';
import { TEXT_RULES } from './renderers/text-lint-rules.mjs';

test('le parseur Angular mesure les refus des textes nus et des liaisons littérales', () => {
    const lint = new Linter();
    const options = [
        {
            files: ['**/*.html'],
            languageOptions: { parser: angular.templateParser },
            plugins: { '@angular-eslint/template': angular.templatePlugin },
            rules: {
                '@angular-eslint/template/i18n': [
                    'error',
                    TEXT_RULES.angularTemplate,
                ],
                'no-restricted-syntax': ['error', ...TEXT_RULES.angularHtml],
            },
        },
    ];
    const messages = (template) =>
        lint.verify(template, options, { filename: 'page.html' });
    const good = '<h1 i18n="Titre@@page.title">Bonjour</h1>';
    assert.deepEqual(messages(good), []);
    assert.ok(
        messages('<h1>Bonjour</h1>').some(
            ({ ruleId }) => ruleId === '@angular-eslint/template/i18n'
        )
    );
    for (const template of [
        "<h1>{{ 'Bonjour' }}</h1>",
        `<button [attr.aria-label]="'Fermer'"></button>`,
    ])
        assert.ok(
            messages(template).some(
                ({ ruleId }) => ruleId === 'no-restricted-syntax'
            ),
            JSON.stringify(messages(template))
        );
    for (const [attribute, id] of [
        ['Titre', 'i18nCustomIdOnElement'],
        ['@@page.title', 'i18nMissingDescription'],
    ]) {
        assert.ok(
            messages(`<h1 i18n="${attribute}">Bonjour</h1>`).some(
                ({ messageId }) => messageId === id
            ),
            id
        );
    }
});
