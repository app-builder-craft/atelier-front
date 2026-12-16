import { checkInterfaceTexts } from './test-support/text-lint-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Linter } from 'eslint';
import ts from 'typescript-eslint';
import { reactTextRules } from './renderers/react-text-lint-rules.mjs';
import { routerTextAttributes } from './renderers/react-router-text-attributes.mjs';

test('le catalogue est exigé pour le texte JSX, les libellés et les emplacements', () => {
    const navigation = routerTextAttributes();
    assert.ok(navigation.paths.has('to'));
    assert.ok(navigation.paths.has('path'));
    assert.ok(navigation.slots.has('element'));
    assert.ok(navigation.tokens.get('prefetch').has('intent'));
    const rules = reactTextRules(navigation);
    const lint = new Linter();
    const verify = (source) =>
        lint.verify(
            source,
            [
                {
                    files: ['**/*.tsx'],
                    languageOptions: {
                        parser: ts.parser,
                        parserOptions: { ecmaFeatures: { jsx: true } },
                    },
                    linterOptions: { noInlineConfig: true },
                    rules: { 'no-restricted-syntax': ['error', ...rules] },
                },
            ],
            { filename: 'probe.tsx' }
        );
    for (const valid of [
        '<Route path="/a" element={<Navigate to={ok ? "/a" : "/b"} />} />',
        '<Link to="/a" prefetch="intent" aria-current="page">{m.hello()}</Link>',
        '<Route element={ok ? <p>{m.hello()}</p> : null} />',
    ])
        assert.deepEqual(verify(valid), [], valid);
    for (const invalid of [
        '<p>Bonjour</p>',
        '<p>{f("Bonjour")}</p>',
        '<p>{String("Bonjour")}</p>',
        '<p>{f(`Bonjour`)}</p>',
        '<button {...{"aria-label": "Fermer"}} />',
        '<Field {...{label: `Nom`}} />',
        '<Field label={f("Bonjour")} />',
        '<p>{"Bonjour"}</p>',
        '<p>{`Total ${n}`}</p>',
        '<Field label="Nom" />',
        '<input aria-placeholder="Nom" />',
        '<Field label={ok ? "Nom" : null} />',
        '<Field label={label ?? "Nom"} />',
        '<Button variant="primary" />',
        '<Route element={"Nom"} />',
        '<Route element={ok && "Nom"} />',
        '<Route element={ok ? `Nom` : null} />',
        '<Navigate to="Lire la suite" />',
        '<Link to="/a" prefetch="Bonjour" />',
        '/* eslint-disable */ <p>Bonjour</p>',
    ])
        assert.ok(
            verify(invalid).some(
                ({ ruleId }) => ruleId === 'no-restricted-syntax'
            ),
            invalid
        );
});

test('K1 React : appels de route, attributs étalés et lettres Unicode sur une interface rendue', async (t) => {
    const message = 'Utiliser un message du catalogue pour le texte visible.';
    await checkInterfaceTexts(
        t,
        'react-spa',
        [
            '<div {...{className:"panel"}}/>',
            '<div {...{className:`panel`}}/>',
            '<div {...{"className": "panel"}}/>',
            '<p>{caption}</p>',
            '<p>{m["app.title"]()}</p>',
            '<Route element={ok ? <Navigate to="/a" /> : null} />',
            '<Route element={state === "ready" ? m.hello() : null} />',
            '<Link to="/a" prefetch="intent">{m.hello()}</Link>',
        ],
        [
            ['<Route element={String("Bonjour")} />', '"Bonjour"', message],
            [
                '<Route element={ok ? String("Bonjour") : null} />',
                '"Bonjour"',
                message,
            ],
            [
                '<Route element={ok ? null : String(`保存`)} />',
                '`保存`',
                message,
            ],
            ['<p>مرحبا</p>', 'مرحبا', message],
            ['<button aria-label="保存"/>', '"保存"', message],
            ['<p>{String("Привет")}</p>', '"Привет"', message],
            [
                '<button {...{className:"panel","aria-label":"Fermer"}}/>',
                '"Fermer"',
                message,
            ],
            ['<p>{name + "保存"}</p>', '"保存"', message],
        ]
    );
});
