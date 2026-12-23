import assert from 'node:assert/strict';
import { test } from 'node:test';
import { THEME_ROLE_USAGE } from './core/theme-model.mjs';
import { TEXT_RULES } from './renderers/text-lint-rules.mjs';
import { reactTextRules } from './renderers/react-text-lint-rules.mjs';
import { readColorGrammar } from './core/css-color-guard.mjs';
import {
    checkGuide,
    checkPrerequisites,
    deferred,
    INTERFACE_GUIDE,
    interfaceRules,
    nativeRuleNames,
    validateInterfaceRules,
} from './core/interface-rules.mjs';
import { checkNativeRule } from './core/interface-native-rules.mjs';

const react = reactTextRules();
const base = interfaceRules({ react });
test('table saine puis une seule anomalie par cas', () => {
    const { rows } = base;
    validateInterfaceRules(rows, { react });
    const index = rows.findIndex((row) => row.rule === 'no-restricted-imports');
    assert.notEqual(index, -1);
    const row = rows[index];
    const change = (patch) =>
        rows.map((item, i) => (i === index ? { ...item, ...patch } : item));
    const variant = (patch) =>
        change({
            variants: [
                ...row.variants.slice(0, 1),
                { ...row.variants[1], ...patch },
            ],
        });
    for (const [mutant, diagnostic] of [
        [[...rows, row], /INTERFACE_RULE_DUPLICATE/],
        [variant({ decision: '' }), /INTERFACE_RULE_DECISION/],
        [variant({ decision: 'référence inconnue' }), /INTERFACE_RULE_SOURCE/],
        [variant({ example: '' }), /INTERFACE_RULE_EXAMPLE/],
        [
            change({ rule: '@typescript-eslint/no-restricted-imports' }),
            /INTERFACE_RULE_GROUP/,
        ],
        [change({ rule: 'unknown-interface-rule' }), /INTERFACE_RULE_GROUP/],
        [
            variant({ message: row.variants[0].message }),
            /INTERFACE_RULE_MESSAGE/,
        ],
        [rows.filter((item) => item !== row), /INTERFACE_RULE_COVERAGE/],
    ])
        assert.throws(
            () => validateInterfaceRules(mutant, { react }),
            diagnostic
        );
});

test('chaque règle ESLint de la table existe au verrou et n’est pas dépréciée', () => {
    const names = nativeRuleNames();
    for (const name of ['no-eval', '@nx/enforce-module-boundaries'])
        assert.ok(names.includes(name), name);
    for (const name of names) checkNativeRule(name);
    assert.throws(
        () => checkNativeRule('@typescript-eslint/no-restricted-imports'),
        /INTERFACE_RULE_DEPRECATED/
    );
    for (const name of ['unknown-interface-rule', '@nx/unknown', 'unknown/a'])
        assert.throws(() => checkNativeRule(name), /INTERFACE_RULE_UNKNOWN/);
});

test('les rôles suivent les couples et fill dépend indirectement de color', () => {
    const usage = structuredClone(THEME_ROLE_USAGE);
    const role = 'fixture-foreground';
    assert.ok(!base.roles.includes(role));
    usage[0].pairs[0][0] = role;
    assert.ok(interfaceRules({ usage, react }).roles.includes(role));
    assert.ok(base.colorProperties.includes('fill'));
    assert.ok(!readColorGrammar('fill', true, false).types.has('color'));
    assert.ok(base.fontProperties.includes('font-family'));
    assert.ok(base.legacyAttributes.hr.includes('color'));
    assert.equal(base.legacyAttributes.button, undefined);
    assert.equal(base.legacyAttributes['mat-button'], undefined);
    assert.ok(!base.colorProperties.includes('opacity'));
});

test('chaque restriction de texte reste rattachée à son producteur', () => {
    const texts = structuredClone(TEXT_RULES);
    texts.angularHtml.push({
        selector: 'Element[name="fixture"]',
        message: 'Témoin orphelin',
    });
    assert.throws(
        () => interfaceRules({ texts, react }),
        /INTERFACE_RULE_COVERAGE/
    );
    const get = (id) =>
        base.rows
            .flatMap((row) => row.variants)
            .find((entry) => entry.id === id);
    assert.equal(get('texte-jsx').options[0], react[0]);
    assert.equal(get('bloc').options[0], TEXT_RULES.angularHtml[0]);
    const a = get('compilateur-statique'),
        b = get('compilateur-dynamique');
    assert.notEqual(a.message, b.message);
    for (const { options, message } of [a, b]) {
        assert.equal(options.length, 2);
        assert.ok(options.every((option) => option.message === message));
    }
});
test('le guide conserve les contrôles disponibles et identifie les moteurs à venir', async () => {
    checkGuide();
    await checkPrerequisites();
    assert.throws(
        () =>
            checkGuide(
                INTERFACE_GUIDE.filter((entry) => entry.id !== 'débogueur')
            ),
        /INTERFACE_RULE_COVERAGE/
    );
    assert.equal(deferred.find((entry) => entry.id === 'hex').step, 4);
    assert.equal(deferred.find((entry) => entry.id === 'assertion').step, 6);
    assert.equal(
        INTERFACE_GUIDE.find((entry) => entry.id === 'a-href-internal').level,
        'W'
    );
});

test('les motifs du guide couvrent chaque mission et séparent les conseils', async () => {
    const { interfaceReferences } = await import('./core/interface-rules.mjs');
    const refs = interfaceReferences();
    assert.equal(new Set(refs.map((entry) => entry.family)).size, 8);
    assert.equal(
        refs.find((item) => item.id === 'hex').required.engine,
        'stylelint'
    );
    assert.equal(
        refs.find((item) => item.id === 'assertion').required.engine,
        '@vitest/eslint-plugin'
    );
    assert.ok(
        refs
            .filter((item) => item.family === 'conseils')
            .every((item) => item.severity === 'warn')
    );
    assert.ok(
        refs
            .find((item) => item.id === 'fenêtre')
            .rules.includes('no-restricted-globals')
    );
});
test('rejet à la source, avant construction de la configuration', () => {
    const change = (patch) =>
        INTERFACE_GUIDE.map((entry, index) =>
            index === 0 ? { ...entry, ...patch } : entry
        );
    assert.throws(
        () => checkGuide(change({ decision: '15.4.999 V9999' })),
        /INTERFACE_RULE_DECISION/
    );
    assert.throws(
        () => checkGuide(change({ group: 'profil-inventé' })),
        /INTERFACE_RULE_GROUP/
    );
    assert.throws(
        () =>
            checkGuide(change({ example: 'import depuis OrmePro' }), [
                'ormepro',
            ]),
        /INTERFACE_RULE_PRODUCT/
    );
    assert.throws(
        () => checkGuide(change({ product: 'OrmePro' })),
        /INTERFACE_RULE_PRODUCT/
    );
    const rows = base.rows.map((row) =>
        row.group === 'A html' && row.rule === 'no-restricted-syntax'
            ? { ...row, rule: 'no-console' }
            : row
    );
    assert.throws(
        () => validateInterfaceRules(rows, { react }),
        /INTERFACE_RULE_GROUP/
    );
});

test('références héritées et séparation des piles avant consommation', async () => {
    const { profileRows, interfaceReferences } =
        await import('./core/interface-rules.mjs');
    const entries = interfaceReferences();
    for (const { rule, variants } of base.rows)
        for (const { id } of variants)
            assert.ok(
                entries.find((entry) => entry.id === id).rules.includes(rule),
                id
            );
    const navigation = entries.find((entry) => entry.id === 'navigation').rules;
    for (const name of ['no-restricted-globals', 'no-restricted-syntax'])
        assert.ok(navigation.includes(name));
    for (const [id, names] of [
        ['transport', ['no-restricted-imports', 'no-restricted-syntax']],
        [
            'style-ligne',
            [
                '@angular-eslint/template/no-inline-styles',
                'no-restricted-syntax',
            ],
        ],
        ['html-code', ['no-restricted-properties']],
        ['cssom', ['no-restricted-globals']],
    ])
        for (const name of names)
            assert.ok(
                entries.find((item) => item.id === id).rules.includes(name),
                id
            );
    assert.deepEqual(base.groups.RT, ['**/*.ts', '**/*.tsx']);
    const selected = (profile) =>
        profileRows(base.rows, profile).flatMap((row) =>
            row.variants.map((item) => item.id)
        );
    for (const profile of ['angular-pwa', 'react-spa']) {
        const ids = selected(profile);
        assert.deepEqual(
            interfaceRules({ profile, react }).rows,
            profileRows(base.rows, profile)
        );
        assert.ok(ids.includes('coque'));
        assert.equal(
            ids.includes('compilateur-statique'),
            profile === 'angular-pwa'
        );
        assert.equal(ids.includes('texte-jsx'), profile === 'react-spa');
    }
});
test('le groupe et le niveau contrôlés sont ceux de la source candidate', () => {
    const mutate = (id, patch) =>
        INTERFACE_GUIDE.map((item) =>
            item.id === id ? { ...item, ...patch } : item
        );
    assert.throws(
        () => checkGuide(mutate('hex', { group: 'U' })),
        /INTERFACE_RULE_COVERAGE/
    );
    assert.throws(
        () => checkGuide(mutate('hex', { level: 'W' })),
        /INTERFACE_RULE_LEVEL/
    );
    assert.throws(
        () => checkGuide(mutate('espacement', { level: 'E' })),
        /INTERFACE_RULE_LEVEL/
    );
});

test('décision réelle déplacée, sélecteur interverti et changement de règle', () => {
    for (const patch of [{ decision: '15.2.A' }, { family: 'services' }])
        assert.throws(
            () =>
                checkGuide(
                    INTERFACE_GUIDE.map((item) =>
                        item.id === 'focus-reserved'
                            ? { ...item, ...patch }
                            : item
                    )
                ),
            /INTERFACE_RULE_SOURCE/
        );
    for (const patch of [
        { message: 'Autre libellé.' },
        { example: 'Autre extrait.' },
    ]) {
        const rows = structuredClone(base.rows);
        Object.assign(
            rows
                .flatMap((row) => row.variants)
                .find((item) => item.id === 'bloc'),
            patch
        );
        assert.throws(
            () => validateInterfaceRules(rows, { react }),
            /INTERFACE_RULE_SOURCE/
        );
    }
    const rows = structuredClone(base.rows);
    const all = rows.flatMap((row) => row.variants);
    const a = all.find((item) => item.id === 'bloc'),
        b = all.find((item) => item.id === 'déclaration');
    [a.options, b.options] = [b.options, a.options];
    assert.throws(
        () => validateInterfaceRules(rows, { react }),
        /INTERFACE_RULE_SOURCE/
    );
    const other = structuredClone(base.rows);
    const origin = other.find((row) =>
        row.variants.some((item) => item.id === 'client')
    );
    const [client] = origin.variants.splice(
        origin.variants.findIndex((item) => item.id === 'client'),
        1
    );
    other
        .find((row) => row.rule === 'no-restricted-imports')
        .variants.push(client);
    assert.throws(
        () => validateInterfaceRules(other, { react }),
        /INTERFACE_RULE_GROUP/
    );
    assert.deepEqual(deferred.find((item) => item.id === 'espacement').names, [
        'declaration-property-value-allowed-list',
    ]);
});

test('la référence publique reste intacte après une tentative de mutation en place', () => {
    const entry = INTERFACE_GUIDE.find((item) => item.id === 'focus-reserved');
    assert.throws(() => {
        entry.decision = '15.2.A';
    }, TypeError);
    assert.throws(() => INTERFACE_GUIDE.pop(), TypeError);
    checkGuide();
});
