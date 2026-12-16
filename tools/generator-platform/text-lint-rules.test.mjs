import assert from 'node:assert/strict';
import test from 'node:test';
import angular from 'angular-eslint';
import { Linter } from 'eslint';
import ts from 'typescript-eslint';
import {
    angularTextLintGroups,
    TEXT_RULES,
} from './renderers/text-lint-rules.mjs';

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
        "@let label = 'Bonjour'; <p>{{ label }}</p>",
        '<p>{{ `Bonjour` }}</p>',
        '<p [title]="`Bonjour`"></p>',
        '<p>{{ tag`Bonjour` }}</p>',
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

test('les décorateurs Angular exigent un gabarit HTML voisin pour toutes les formes de clé', () => {
    const lint = new Linter();
    const verify = (source) =>
        lint.verify(
            source,
            [
                {
                    files: ['**/*.ts'],
                    languageOptions: { parser: ts.parser },
                    rules: {
                        'no-restricted-syntax': [
                            'error',
                            ...TEXT_RULES.angularInterface,
                        ],
                    },
                },
            ],
            { filename: 'probe.ts' }
        );

    assert.deepEqual(
        verify("@Alias({templateUrl: './page.component.html'}) class Page {}"),
        []
    );
    for (const invalid of [
        "@Component({template: '<h1>Titre</h1>'}) class Page {}",
        "@Alias({'template': '<h1>Titre</h1>'}) class Page {}",
        "@Alias({'templateUrl': '../../x.html'}) class Page {}",
        "@Alias({templateUrl: '../../x.html'}) class Page {}",
    ])
        assert.ok(
            verify(invalid).some(
                ({ ruleId }) => ruleId === 'no-restricted-syntax'
            ),
            invalid
        );
});

test('les imports statiques et dynamiques des compilateurs sont refusés dans une interface Angular', () => {
    const lint = new Linter();
    const options = [
        {
            files: ['**/*.ts'],
            languageOptions: { parser: ts.parser },
            rules: {
                'no-restricted-imports': [
                    'error',
                    { paths: TEXT_RULES.angularCompilerImports },
                ],
                'no-restricted-syntax': [
                    'error',
                    ...TEXT_RULES.angularInterface,
                ],
            },
        },
    ];
    for (const name of [
        '@angular/compiler',
        '@angular/platform-browser-dynamic',
    ]) {
        for (const [source, rule] of [
            [`import '${name}';`, 'no-restricted-imports'],
            [`import('${name}');`, 'no-restricted-syntax'],
        ])
            assert.deepEqual(
                lint
                    .verify(source, options, { filename: 'probe.ts' })
                    .map((m) => m.ruleId),
                [rule]
            );
    }
    assert.deepEqual(
        lint.verify("import '@angular/core';", options, {
            filename: 'probe.ts',
        }),
        []
    );
});

test('seule la coque exclut son document de démarrage', () => {
    for (const layer of ['interface', 'socle', 'coque'])
        assert.equal(
            angularTextLintGroups(layer).includes('**/src/index.html'),
            layer === 'coque',
            layer
        );
});
