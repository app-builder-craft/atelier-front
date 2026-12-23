// Première application réelle (F20, F21) : la règle de textes ne vérifie, sur
// un élément natif, que les attributs que HTML et ARIA donnent à lire ; sur un
// composant, elle reste stricte. Le format d'un tube n'est pas un texte.
import assert from 'node:assert/strict';
import test from 'node:test';

import angular from 'angular-eslint';
import axe from 'axe-core';
import { Linter } from 'eslint';
import ts from 'typescript-eslint';

import {
    READ_ARIA,
    technicalAttributes,
} from './renderers/native-text-attributes.mjs';
import { reactTextRules } from './renderers/react-text-lint-rules.mjs';
import { TEXT_RULES } from './renderers/text-lint-rules.mjs';

const lint = new Linter();
const templates = [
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
const views = [
    {
        files: ['**/*.tsx'],
        languageOptions: {
            parser: ts.parser,
            parserOptions: { ecmaFeatures: { jsx: true } },
        },
        rules: { 'no-restricted-syntax': ['error', ...reactTextRules()] },
    },
];
const judge = (text, options, filename) => {
    const messages = lint.verify(text, options, { filename });
    assert.ok(!messages.some(({ fatal }) => fatal), JSON.stringify(messages));
    return messages.map(({ message }) => message);
};
const html = (text) => judge(text, templates, 'page.html');
const jsx = (text) => judge(text, views, 'page.tsx');

// Les mêmes éléments natifs sur les deux piles : [Angular, React].
const TECHNICAL = [
    ['<th scope="col"></th>', '<th scope="col" />'],
    ['<th scope="row"></th>', '<th scope="row" />'],
    ['<a rel="noopener"></a>', '<a rel="noopener" />'],
    ['<svg><path d="M0 0h4z"/></svg>', '<svg><path d="M0 0h4z" /></svg>'],
    [
        '<svg><path stroke-linecap="round"/></svg>',
        '<svg><path strokeLinecap="round" /></svg>',
    ],
    [
        '<svg preserveAspectRatio="none"></svg>',
        '<svg preserveAspectRatio="none" />',
    ],
    ['<button type="button"></button>', '<button type="button" />'],
    ['<input autocomplete="email">', '<input autoComplete="email" />'],
    ['<input inputmode="numeric">', '<input inputMode="numeric" />'],
    ['<img loading="lazy" alt="">', '<img loading="lazy" alt="" />'],
    ['<td headers="total"></td>', '<td headers="total" />'],
    ['<option value="north"></option>', '<option value="north" />'],
    [
        '<input type="radio" value="north">',
        '<input type="radio" value="north" />',
    ],
    [
        '<button aria-keyshortcuts="Control+P"></button>',
        '<button aria-keyshortcuts="Control+P" />',
    ],
    [`<th [attr.scope]="'col'"></th>`, '<th scope={"col"} />'],
    ['<th [attr.scope]="`col`"></th>', '<th scope={`col`} />'],
];
const READ = [
    ['<p title="Aide"></p>', '<p title="Aide" />'],
    ['<img alt="Plan">', '<img alt="Plan" />'],
    ['<th abbr="Pop."></th>', '<th abbr="Pop." />'],
    ['<input placeholder="Nom">', '<input placeholder="Nom" />'],
    ['<option label="Nord"></option>', '<option label="Nord" />'],
    [
        '<a download="regions.csv" href="/a"></a>',
        '<a download="regions.csv" href="/a" />',
    ],
    ['<table summary="Bilan"></table>', '<table summary="Bilan" />'],
    ...READ_ARIA.map((name) => [
        `<p ${name}="Aide"></p>`,
        `<p ${name}="Aide" />`,
    ]),
    [
        '<input type="submit" value="Envoyer">',
        '<input type="submit" value="Envoyer" />',
    ],
    [
        `<input type="reset" [value]="'Vider'">`,
        '<input type="reset" value={"Vider"} />',
    ],
    // Un attribut que les normes ne connaissent pas, sur un élément natif.
    ['<button appTip="Aide"></button>', '<button tip="Aide" />'],
    // Un composant peut donner à lire une entrée au nom d'un attribut natif.
    [
        '<app-total prefix="Total : "></app-total>',
        '<Total prefix="Total : " />',
    ],
    [
        `<app-total [prefix]="'Total'"></app-total>`,
        '<Total prefix={"Total"} />',
    ],
    ['<app-field scope="Nord"></app-field>', '<Field scope="Nord" />'],
    ['<app-field caption="Nom"></app-field>', '<Field caption="Nom" />'],
    ['<app-field caption="Nom"></app-field>', '<Ui.Field caption="Nom" />'],
];

test('élément natif : un attribut technique n’est pas un texte, deux piles', () => {
    for (const [template, view] of TECHNICAL) {
        assert.deepEqual(html(template), [], template);
        assert.deepEqual(jsx(view), [], view);
    }
});

test('ce qui se lit reste refusé une fois, deux piles', () => {
    for (const [template, view] of READ) {
        assert.equal(html(template).length, 1, template);
        assert.equal(jsx(view).length, 1, view);
    }
    // Traduit, il passe.
    assert.deepEqual(
        html(
            '<input type="submit" value="Envoyer" i18n-value="Envoi@@envoi"><app-total prefix="Total" i18n-prefix="Total@@total"></app-total>'
        ),
        []
    );
});

test('la liste fermée vient des normes, le vocabulaire natif des types', () => {
    const { ariaAttrs } = axe.utils.getStandards();
    // Une propriété de texte d'ARIA est lue, ou est un raccourci clavier.
    assert.deepEqual(
        Object.keys(ariaAttrs).filter(
            (name) => ariaAttrs[name].type === 'string'
        ),
        [...READ_ARIA, 'aria-keyshortcuts'].sort()
    );
    const { names } = technicalAttributes();
    for (const name of ['title', 'alt', 'label', 'content', 'defaultValue'])
        assert.ok(!names.includes(name), name);
    for (const name of ['colspan', 'stroke-width', 'viewBox', 'xlink:href'])
        assert.ok(names.includes(name), name);
});

test('F21 : le format d’un tube Angular n’est pas un texte', () => {
    for (const valid of [
        "<p>{{ day | date: 'mediumDate' }}</p>",
        "<p>{{ day | date: 'd MMMM y' : 'UTC' : 'fr' }}</p>",
        "<p>{{ price | currency: 'EUR' : 'symbol' : '1.0-0' : 'fr' }}</p>",
        "<p>{{ rate | percent: '1.0-1' : 'fr' }}</p>",
        `<p [title]="day | date: 'short'"></p>`,
        "@let when = day | date: 'short'; <p>{{ when }}</p>",
        "@if (day | date: 'short'; as when) {<p>{{ when }}</p>}",
    ])
        assert.deepEqual(html(valid), [], valid);
    for (const invalid of [
        // Un mot cité dans un format se lit.
        `<p>{{ day | date: "d 'de' MMMM" }}</p>`,
        "<p>{{ name | orDefault: 'Inconnu' }}</p>",
        "<p>{{ 'Bonjour' | uppercase }}</p>",
        "<p>{{ 'Bonjour' | date }}</p>",
        "<p>{{ price | currency: 'EUR' : 'francs' }}</p>",
        "<p>{{ day | date: (ok ? 'Oui' : format) }}</p>",
    ])
        assert.equal(html(invalid).length, 1, invalid);
});
