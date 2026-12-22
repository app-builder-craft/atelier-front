import { interfaceGroups } from './interface-file-types.mjs';
import { isDeepStrictEqual } from 'node:util';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import angular from 'angular-eslint';
import ts from 'typescript-eslint';
import nx from '@nx/eslint-plugin';
import jsx from 'eslint-plugin-jsx-a11y';
import { TEXT_RULES } from '../renderers/text-lint-rules.mjs';
import { reactTextRules } from '../renderers/react-text-lint-rules.mjs';
import { INTERFACE_RESTRICTED_SYNTAX } from '../renderers/product-import-policy.mjs';
import { importSyntaxRules } from '../renderers/client-bundle-config.mjs';
import {
    sourceGlob,
    projectSources,
    LIBRARY_FILES,
    SPEC_FILE,
} from '../renderers/product-source-weight.mjs';
import {
    LAYER_CONSTRAINTS,
    appConstraint,
    socleCoqueAlias,
    RELAY_API_PREFIX,
} from './socle-names.mjs';
import { unitInversionOptions } from './interface-code.mjs';
import { presentation } from './interface-presentation.mjs';
import { INTERFACE_GUIDE } from './interface-guide.mjs';
export { INTERFACE_GUIDE };
const plugins = {
    '@nx': nx,
    '@typescript-eslint': ts.plugin,
    '@angular-eslint': angular.tsPlugin,
    '@angular-eslint/template': angular.templatePlugin,
    'jsx-a11y': jsx,
};
const guide = new Map(INTERFACE_GUIDE.map((item) => [item.id, item]));
const severity = { E: 'error', W: 'warn', N: 'configuration' };
const sourceGroups = {
    'AR code': projectSources,
    'AR TS': ['**/*.ts', '**/*.tsx'],
    'A ts': ['**/*.ts'],
    'A html': ['**/*.html'],
    'R tsx': ['**/*.tsx'],
    T: sourceGlob,
    AT: interfaceGroups.AT,
    RT: interfaceGroups.RT,
    AH: interfaceGroups.AH,
    RH: ['**/*.tsx'],
    H: ['**/*.html', '**/*.tsx'],
    P: ['src/**/*.e2e.ts'],
    U: LIBRARY_FILES.reactTest.filter((pattern) => SPEC_FILE.test(pattern)),
};
const textPaths = {
    traduction: ['angularTemplate'],
    bloc: ['angularHtml.0'],
    déclaration: ['angularHtml.1'],
    gabarit: ['angularHtml.2'],
    interpolation: ['angularHtml.3'],
    attribut: ['angularHtml.4'],
    icu: ['angularCode.0'],
    'compilateur-statique': [
        'angularCompilerImports.0',
        'angularCompilerImports.1',
    ],
    'compilateur-dynamique': ['angularInterface.0', 'angularInterface.1'],
    'angular-inline-template': ['angularInterface.2'],
    'angular-template-url': ['angularInterface.3'],
    'texte-jsx': ['react'],
};

function textOptions(texts, react) {
    const expected = Object.entries(texts).flatMap(([key, value]) =>
        Array.isArray(value) ? value.map((_, i) => key + '.' + i) : [key]
    );
    expected.push('react');
    const paths = Object.values(textPaths).flat();
    if (
        expected.length !== paths.length ||
        new Set(paths).size !== paths.length ||
        expected.some((path) => !paths.includes(path)) ||
        !react.length
    )
        throw new Error('INTERFACE_RULE_COVERAGE');
    return Object.fromEntries(
        Object.entries(textPaths).map(([id, refs]) => [
            id,
            refs.flatMap((path) =>
                path === 'react'
                    ? react
                    : path.split('.').reduce((v, k) => v[k], texts)
            ),
        ])
    );
}

function journeyBindings() {
    const suspended = ['skip', 'only', 'fixme'];
    const groupMember = '/^(' + suspended.join('|') + ')$/';
    const restriction = (id, selector) => [
        id,
        [{ selector, message: guide.get(id).message }],
    ];
    const testProperty = (id, names) => [
        id,
        names.map((property) => ({
            object: 'test',
            property,
            message: guide.get(id).message,
        })),
    ];
    const describe =
        'MemberExpression[object.type="MemberExpression"]' +
        '[object.object.type="Identifier"][object.object.name="test"]' +
        ':matches([object.computed=false][object.property.name="describe"],' +
        '[object.computed=true][object.property.value="describe"])' +
        `:matches([computed=false][property.name=${groupMember}],` +
        `[computed=true][property.value=${groupMember}])`;
    const emptyTest =
        'CallExpression[callee.type="Identifier"][callee.name="test"]' +
        ' > :matches(ArrowFunctionExpression, FunctionExpression).arguments:last-child' +
        ' > BlockStatement.body[body.length=0]';
    return [
        [
            'no-restricted-properties',
            'P',
            [
                testProperty('parcours-suspendu', suspended),
                testProperty('parcours-inversé', ['fail']),
            ],
        ],
        [
            'no-restricted-syntax',
            'P',
            [
                restriction('parcours-groupe-suspendu', describe),
                restriction('parcours-vide', emptyTest),
            ],
        ],
    ];
}

// Une seule configuration par règle et par groupe. Les variantes gardent
// leur explication propre, sans recopier les sélecteurs du produit.
function inherited(texts, react, appName) {
    const options = textOptions(texts, react);
    const imports = importSyntaxRules('interface', appName);
    return [
        [
            '@nx/enforce-module-boundaries',
            'AR code',
            [
                [
                    'frontière',
                    [
                        {
                            allow: [],
                            depConstraints: [
                                ...LAYER_CONSTRAINTS,
                                appConstraint(appName),
                            ],
                        },
                    ],
                ],
            ],
        ],
        [
            'no-restricted-imports',
            'AR code',
            [
                ['coque', [socleCoqueAlias('*')]],
                ['compilateur-statique', options['compilateur-statique']],
            ],
        ],
        [
            '@typescript-eslint/triple-slash-reference',
            'AR TS',
            [['référence', [{ lib: 'never', path: 'never', types: 'never' }]]],
        ],
        [
            'no-restricted-syntax',
            'AR code',
            [
                ['client', imports.slice(0, 3)],
                ['dynamic-import-computed', imports.slice(3)],
                ['vite-glob', [INTERFACE_RESTRICTED_SYNTAX[0]]],
                ['vite-worker', [INTERFACE_RESTRICTED_SYNTAX[1]]],
                ['meta', INTERFACE_RESTRICTED_SYNTAX.slice(2)],
            ],
        ],
        [
            '@angular-eslint/template/i18n',
            'A html',
            [['traduction', options.traduction]],
        ],
        ...journeyBindings(),
        ['no-restricted-syntax', 'U', [['inversion', unitInversionOptions()]]],
        ...['A html', 'A ts', 'R tsx'].map((group) => [
            'no-restricted-syntax',
            group,
            Object.entries(options).filter(
                ([id]) =>
                    guide.get(id).group === group &&
                    !['traduction', 'compilateur-statique'].includes(id)
            ),
        ]),
    ];
}

export function checkNativeRule(name) {
    const index = name.lastIndexOf('/');
    const rule =
        index === -1
            ? builtinRules.get(name)
            : plugins[name.slice(0, index)]?.rules?.[name.slice(index + 1)];
    if (!rule?.meta) throw new Error('INTERFACE_RULE_UNKNOWN ' + name);
    if ('deprecated' in rule.meta)
        throw new Error('INTERFACE_RULE_DEPRECATED ' + name);
}

export function validateInterfaceRules(
    rows,
    { texts = TEXT_RULES, react = reactTextRules(), appName = 'app' } = {}
) {
    const bindings = inherited(texts, react, appName);
    const validGroups = {
        '@nx/enforce-module-boundaries': ['AR code'],
        'no-restricted-imports': ['AR code'],
        '@typescript-eslint/triple-slash-reference': ['AR TS'],
        '@angular-eslint/template/i18n': ['A html'],
        'no-restricted-properties': ['P'],
        'no-restricted-syntax': [
            'AR code',
            'A html',
            'A ts',
            'R tsx',
            'P',
            'U',
        ],
    };
    const seen = new Set(),
        messages = new Set(),
        ids = new Set();
    for (const { rule, group, variants } of rows) {
        checkNativeRule(rule);
        if (!validGroups[rule]?.includes(group))
            throw new Error('INTERFACE_RULE_GROUP ' + rule);
        const key = group + ' ' + rule;
        if (seen.has(key)) throw new Error('INTERFACE_RULE_DUPLICATE ' + key);
        seen.add(key);
        for (const entry of variants) {
            const {
                id,
                decision,
                example,
                message,
                options,
                severity: level,
            } = entry;
            if (ids.has(id)) throw new Error('INTERFACE_RULE_DUPLICATE ' + id);
            ids.add(id);
            if (level === 'error' && !decision?.trim())
                throw new Error('INTERFACE_RULE_DECISION ' + id);
            if (level === 'error' && !example?.trim())
                throw new Error('INTERFACE_RULE_EXAMPLE ' + id);
            if (!message?.trim() || messages.has(message))
                throw new Error('INTERFACE_RULE_MESSAGE ' + id);
            messages.add(message);
            const source = guide.get(id);
            const expectedGroup = [
                'meta',
                'dynamic-import-computed',
                'compilateur-statique',
            ].includes(id)
                ? 'AR code'
                : source?.group;
            const bound = bindings
                .find(
                    ([name, target]) => name === rule && target === group
                )?.[2]
                .find(([key]) => key === id);
            if (group !== expectedGroup || !bound)
                throw new Error('INTERFACE_RULE_GROUP ' + id);
            if (
                !source ||
                !isDeepStrictEqual(bound[1], options) ||
                !isDeepStrictEqual(entry.paths, textPaths[id] ?? []) ||
                Object.entries(source).some(
                    ([key, value]) => entry[key] !== value
                ) ||
                source.family !== entry.family ||
                level !== severity[source.level] ||
                !options?.length ||
                options.some((value) => !value)
            )
                throw new Error('INTERFACE_RULE_SOURCE ' + id);
        }
    }
    for (const id of [
        ...Object.keys(textPaths),
        'frontière',
        'client',
        'coque',
        'référence',
        'vite-glob',
        'vite-worker',
        'meta',
        'dynamic-import-computed',
        'parcours-suspendu',
        'parcours-inversé',
        'parcours-groupe-suspendu',
        'parcours-vide',
        'inversion',
    ])
        if (!ids.has(id)) throw new Error('INTERFACE_RULE_COVERAGE ' + id);
}

export function interfaceRules({
    profile,
    usage: roleUsage,
    texts = TEXT_RULES,
    appName = 'app',
    react = reactTextRules(),
} = {}) {
    checkGuide();
    const rows = inherited(texts, react, appName).map(
        ([rule, group, items]) => ({
            rule,
            group,
            files: sourceGroups[group],
            variants: items.map(([id, options]) => {
                const entry = guide.get(id);
                return {
                    ...entry,
                    severity: severity[entry.level],
                    options,
                    paths: textPaths[id] ?? [],
                };
            }),
        })
    );
    validateInterfaceRules(rows, { texts, react, appName });
    return {
        rows: profile === undefined ? rows : profileRows(rows, profile),
        groups: sourceGroups,
        library: LIBRARY_FILES,
        spec: SPEC_FILE,
        relay: RELAY_API_PREFIX,
        ...presentation(roleUsage),
    };
}

// Prérequis de vérification, distincts de l’activation dans le produit.
// Les règles ESLint déjà disponibles sont vérifiées dès C1.
const prerequisites = {
    stylelint: {
        load: () => import('stylelint'),
        step: 4,
        group: 'S',
        rules: {
            'focus-reserved': [
                'declaration-property-value-disallowed-list',
                'property-no-unknown',
            ],
            hex: ['color-no-hex'],
            nom: ['color-named'],
            fonction: ['function-disallowed-list'],
            système: ['declaration-property-value-disallowed-list'],
            rôle: ['declaration-property-custom-property-allowed-list'],
            famille: [
                'declaration-property-value-allowed-list',
                'declaration-property-custom-property-allowed-list',
                'property-disallowed-list',
            ],
            échelle: [
                'declaration-property-value-allowed-list',
                'declaration-property-custom-property-allowed-list',
            ],
            arrondi: [
                'declaration-property-value-allowed-list',
                'declaration-property-custom-property-allowed-list',
            ],
            élévation: [
                'declaration-property-value-allowed-list',
                'declaration-property-custom-property-allowed-list',
                'function-disallowed-list',
            ],
            'mode-css': [
                'media-feature-name-disallowed-list',
                'property-disallowed-list',
                'function-disallowed-list',
            ],
            'directives-css': ['at-rule-disallowed-list'],
            'adresse-css': [
                'function-url-scheme-allowed-list',
                'function-url-no-scheme-relative',
                'declaration-property-value-disallowed-list',
            ],
            'neutralisation-css': [],
            'police-externe': ['at-rule-disallowed-list'],
            espacement: ['declaration-property-value-allowed-list'],
        },
    },
    '@vitest/eslint-plugin': {
        load: () => import('@vitest/eslint-plugin'),
        step: 6,
        group: 'U',
        rules: {
            'tests-suspendus': ['no-disabled-tests'],
            'tests-isolés': ['no-focused-tests'],
            'tests-à-faire': ['warn-todo'],
            assertion: ['expect-expect'],
        },
    },
};
export const deferred = Object.entries(prerequisites).flatMap(
    ([engine, { step, group, rules }]) =>
        Object.entries(rules).map(([id, names]) => ({
            engine,
            step,
            group,
            id,
            names,
        }))
);
export async function checkPrerequisites(step = 1) {
    for (const { load, step: required, rules } of Object.values(
        prerequisites
    )) {
        if (step < required) continue;
        const module = await load();
        const plugin = module.default ?? module;
        for (const rule of new Set(Object.values(rules).flat())) {
            const resolved = await plugin.rules?.[rule];
            if (!resolved) throw new Error('INTERFACE_RULE_UNKNOWN ' + rule);
            if (resolved.meta && 'deprecated' in resolved.meta)
                throw new Error('INTERFACE_RULE_DEPRECATED ' + rule);
        }
    }
}

const available = {
    'no-console': ['journal'],
    'no-debugger': ['débogueur'],
    'no-eval': ['évaluation'],
    'no-new-func': ['évaluation'],
    '@typescript-eslint/no-implied-eval': ['évaluation'],
    '@typescript-eslint/no-explicit-any': ['any'],
    '@typescript-eslint/no-deprecated': ['deprecated'],
    '@typescript-eslint/ban-ts-comment': ['directives'],
    '@typescript-eslint/no-floating-promises': ['promesse'],
    'no-restricted-globals': [
        'requête',
        'agent',
        'stockage',
        'fenêtre',
        'cssom',
        'navigation',
    ],
    'no-restricted-properties': [
        'beacon',
        'cookie',
        'stockage',
        'vue',
        'cadre',
        'html-code',
        'parcours-suspendu',
        'parcours-inversé',
    ],
    'no-script-url': ['script-url'],
    'no-restricted-imports': ['http-angular', 'transport', 'privée'],
    '@angular-eslint/template/no-any': ['any-html'],
    '@angular-eslint/template/no-outerhtml': ['html-extérieur'],
    '@angular-eslint/template/no-inline-styles': ['style-ligne'],
    '@angular-eslint/template/alt-text': ['alternative'],
    'jsx-a11y/alt-text': ['alternative'],
    '@angular-eslint/template/click-events-have-key-events': ['clavier'],
    'jsx-a11y/click-events-have-key-events': ['clavier'],
    '@angular-eslint/component-selector': ['sélecteur-angular'],
    '@angular-eslint/directive-selector': ['sélecteur-angular'],
    'no-restricted-syntax': [
        'navigation',
        'transport',
        'inversion',
        'parcours-groupe-suspendu',
        'parcours-vide',
        'adresse',
        'adresse-vue',
        'ambiante',
        'évaluation',
        'http-angular',
        'événement',
        'hôte',
        'écouteur',
        'redirection',
        'clé-meta',
        'base',
        'opener',
        'html-code',
        'html-vue',
        'html-jsx',
        'confiance',
        'cadre',
        'angular-inline-styles',
        'angular-style-url',
        'style-hôte',
        'style-ligne',
        'template-style-text',
        'template-style-element',
        'cssom',
        'création',
        'style-dom',
        'couleur-code',
        'mode-code',
        'presentation-css-value',
        'police-présentation',
        'ombre-svg',
        'héritage-html',
        'a-href-internal',
        'espacement-html',
        'langue-implicite',
        'liaison-hôte',
        'relais',
        'relais-lien',
    ],
};
// Repères admis du cadrage 15, 22, 26, 27 et 39, des décisions L2/L4,
// du plan (P, D) et des analyses initiale (U) et révisée (V).
// Les lignes des producteurs renvoient à la base de lecture avant extraction.
const references = new Set([
    '15.2.A',
    '15.2.A+15.8.E',
    '15.4.1',
    '15.4.1.B',
    '15.4.1.C',
    '15.4.2',
    '15.4.4',
    '15.4.5',
    '15.5.A',
    '15.8.A',
    '15.8.B',
    '15.8.E',
    '27.Q4',
    '27.Q4=A',
    'D1',
    'D11',
    'D12',
    'D13',
    'D4',
    'D8',
    'L10-7',
    'L2',
    'L2+D3',
    'L4',
    'P1317',
    'P1320',
    'P1335',
    'P182',
    'P282',
    'P283',
    'P284',
    'P386-390',
    'P571',
    'P651',
    'P729',
    'U181',
    'U182',
    'U183',
    'U184',
    'U186',
    'U187',
    'U198',
    'U199',
    'U200',
    'U201',
    'U202',
    'U203',
    'U204',
    'U205',
    'U206',
    'U207',
    'U208',
    'U209',
    'U213',
    'U221',
    'U223',
    'U224',
    'U245',
    'U246',
    'U247',
    'U249',
    'U250',
    'U251',
    'U252',
    'U253',
    'U254',
    'U255',
    'U256',
    'U257',
    'U258',
    'U269',
    'U283',
    'U284',
    'U301',
    'U302',
    'U304',
    'U305',
    'U364',
    'V127-130',
    'V128',
    'V139-153',
    'V150',
    'V169',
    'V192-198',
    'V198',
    'V199-206',
    'V203',
    'V204',
    'V210',
    'V378',
    'V419-428',
    'V429-434',
    'V445',
    'V449',
    'V449-454',
    'V460-469',
    'V462-463',
    'V464',
    'V466',
    'V527',
    'V528',
    'V529',
    'V530',
    'V531',
    'V532',
    'V533',
    'V534',
    'V535',
    'V536',
    'V537',
    'V538',
    'V539',
    'V69-112',
    'application-workspace-renderer:523',
    'charte:A-2026-12-07',
    'core/socle-names.mjs:102-125',
    'external-product-layout:368-380',
    'external-product-layout:405-410',
    'product-import-policy:14-25',
    'product-import-policy:3-13',
    'renderers/application-workspace-renderer.mjs:47-66',
    'renderers/client-bundle-config.mjs:61-91',
    'renderers/external-product-layout.mjs:343-350',
    'renderers/external-product-layout.mjs:348-350',
    'renderers/react-text-lint-rules.mjs:15-85',
    'renderers/text-lint-rules.mjs:29-35',
    'renderers/text-lint-rules.mjs:36-45',
    'renderers/text-lint-rules.mjs:46-50',
    'renderers/text-lint-rules.mjs:51-54',
    'renderers/text-lint-rules.mjs:55-58',
    'renderers/text-lint-rules.mjs:59-62',
    'renderers/text-lint-rules.mjs:63-66',
    'renderers/text-lint-rules.mjs:68-73',
    'renderers/text-lint-rules.mjs:78-85',
    'renderers/text-lint-rules.mjs:85-89',
    'renderers/text-lint-rules.mjs:89-93',
    '§22',
    '§26',
    '§39',
]);
const groupNames = new Set([
    ...Object.keys(sourceGroups),
    'S',
    'AR arbre',
    'AR racine',
]);
const families = new Set([
    'journal',
    'fichiers',
    'essais',
    'charte',
    'services',
    'pages',
    'vues',
    'conseils',
]);
export function checkGuide(entries = INTERFACE_GUIDE, productNames = []) {
    const keys = new Map(),
        messages = new Set();
    for (const entry of entries) {
        const {
            id,
            group,
            message,
            level,
            decision,
            example,
            family,
            risk,
            solution,
            mechanism,
        } = entry;
        const expected =
            family === 'conseils'
                ? 'W'
                : ['strict', 'silence', 'hooks'].includes(id)
                  ? 'N'
                  : 'E';
        if (level !== expected) throw new Error('INTERFACE_RULE_LEVEL ' + id);
        if (!groupNames.has(group) || !families.has(family))
            throw new Error('INTERFACE_RULE_GROUP ' + id);
        if (!decision?.split(' ').every((ref) => references.has(ref)))
            throw new Error('INTERFACE_RULE_DECISION ' + id);
        if (
            Object.keys(entry).length !== 10 ||
            Object.values(entry).some(
                (value) =>
                    typeof value !== 'string' ||
                    productNames.some((name) =>
                        value.toLowerCase().includes(name.toLowerCase())
                    )
            )
        )
            throw new Error('INTERFACE_RULE_PRODUCT ' + id);
        if (keys.has(id)) throw new Error('INTERFACE_RULE_DUPLICATE ' + id);
        if (messages.has(message))
            throw new Error('INTERFACE_RULE_MESSAGE ' + id);
        if (
            !Object.hasOwn(severity, level) ||
            ![
                id,
                group,
                message,
                decision,
                example,
                family,
                risk,
                solution,
                mechanism,
            ].every((value) => value?.trim()) ||
            example === solution
        )
            throw new Error('INTERFACE_RULE_SOURCE ' + id);
        keys.set(id, group);
        messages.add(message);
    }
    for (const [rule, ids] of Object.entries(available)) {
        checkNativeRule(rule);
        for (const id of ids)
            if (!keys.has(id)) throw new Error('INTERFACE_RULE_COVERAGE ' + id);
    }
    for (const { id, group } of deferred)
        if (!keys.has(id) || keys.get(id) !== group)
            throw new Error('INTERFACE_RULE_COVERAGE ' + id);
    for (const item of entries)
        if (!isDeepStrictEqual(guide.get(item.id), item))
            throw new Error('INTERFACE_RULE_SOURCE ' + item.id);
    for (const id of guide.keys())
        if (!keys.has(id)) throw new Error('INTERFACE_RULE_COVERAGE ' + id);
}

// Les conseils ne deviennent jamais des erreurs du lint de production.
// La sélection porte sur chaque variante avant émission des options.
// La restriction de la coque est commune, les compilateurs sont propres à Angular.
export function profileRows(rows, profile) {
    if (!['angular-pwa', 'react-spa'].includes(profile))
        throw new Error('INTERFACE_RULE_PROFILE');
    const excluded =
        profile === 'react-spa'
            ? ['A ts', 'A html', 'AH', 'AT']
            : ['R tsx', 'RT', 'RH'];
    return rows
        .map((row) => ({
            ...row,
            variants: row.variants.filter(
                (item) => !excluded.includes(item.group)
            ),
        }))
        .filter((row) => row.variants.length);
}

export function interfaceReferences() {
    const { rows } = interfaceRules();
    return INTERFACE_GUIDE.map((entry) => {
        const rules = Object.entries(available)
            .filter(([, ids]) => ids.includes(entry.id))
            .map(([name]) => name);
        for (const { rule, variants } of rows)
            if (
                variants.some((item) => item.id === entry.id) &&
                !rules.includes(rule)
            )
                rules.push(rule);
        const required = deferred.find((item) => item.id === entry.id);
        return { ...entry, severity: severity[entry.level], rules, required };
    });
}
