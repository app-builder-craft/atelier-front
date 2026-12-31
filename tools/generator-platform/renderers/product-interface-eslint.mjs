import { journalLint } from './socle-journal-renderer.mjs';
import { posix } from 'node:path';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import {
    appConstraint,
    DOCUMENT_TITLE_MODULE,
    interfaceAlias,
} from '../core/socle-names.mjs';
import { anchorRules } from '../core/interface-code.mjs';
import { FOCUS_RULE, focusOptions } from '../core/interface-focus.mjs';
import {
    interfaceReferences,
    interfaceRules,
} from '../core/interface-rules.mjs';
import {
    LIBRARY_FILES,
    projectSources,
    SPEC_FILE,
} from './product-source-weight.mjs';
import {
    deferredFrameRestriction,
    importSyntax,
    shellRestrictions,
} from './client-bundle-config.mjs';
import {
    angularTextLintGroups,
    angularTypeScriptSyntax,
} from './text-lint-rules.mjs';

// Le tsconfig de test comprend aussi des déclarations et, en React,
// la configuration Vite. Seules les specs de l'interface reçoivent Vitest.
function unitTests(angular, syntax, jsxSyntax) {
    const includes = angular
        ? LIBRARY_FILES.angularTest
        : LIBRARY_FILES.reactTest;
    const files = includes.filter((pattern) => SPEC_FILE.test(pattern));
    const rules = Object.fromEntries(
        interfaceReferences()
            .filter(
                (entry) =>
                    entry.group === 'U' &&
                    entry.required?.engine === '@vitest/eslint-plugin'
            )
            .flatMap(({ required, severity }) =>
                required.names.map((name) => ['vitest/' + name, severity])
            )
    );
    const { rows } = interfaceRules();
    const { variants } = rows.find(
        (row) => row.group === 'U' && row.rule === 'no-restricted-syntax'
    );
    const options = JSON.stringify(variants.flatMap((entry) => entry.options));
    const restricted = (patterns, inherited) => `
    {
        files: ${JSON.stringify(patterns)},
        rules: { 'no-restricted-syntax': ['error', ${inherited}, ...${options}] },
    },`;
    const ts = restricted(
        files.filter((pattern) => pattern.endsWith('.ts')),
        syntax
    );
    const tsx = angular
        ? ''
        : restricted(
              files.filter((pattern) => pattern.endsWith('.tsx')),
              jsxSyntax
          );
    return `
    {
        files: ${JSON.stringify(files)},
        plugins: { vitest },
        rules: { ...vitest.configs.recommended.rules, ...${JSON.stringify(rules)} },
    },${ts}${tsx}`;
}

function journeyTests(code, syntax) {
    const { rows, groups } = interfaceRules();
    const options = Object.fromEntries(
        rows
            .filter(({ group }) => group === 'P')
            .map(({ rule, variants }) => [
                rule,
                variants.flatMap((variant) => variant.options),
            ])
    );
    // Les options d'une règle déjà active sont remplacées par ESLint.
    return `
    {
        files: ${JSON.stringify(groups.P)},
        plugins: { playwright },
        rules: {
            'playwright/no-page-pause': 'error',
            'no-restricted-properties': [
                ...${code}.rules['no-restricted-properties'],
                ...${JSON.stringify(options['no-restricted-properties'])},
            ],
            'no-restricted-syntax': [
                'error', ${syntax},
                ...${JSON.stringify(options['no-restricted-syntax'])},
            ],
        },
    },`;
}

// ESLint d'un projet de l'appli (coque, socle, interface) : celui de la pile,
// plus les frontières natives (commit 2, v4 §V4.3) : la règle
// `@nx/enforce-module-boundaries` REDÉCLARÉE en entier (ESLint 10 remplace
// les options d'une règle redéclarée), contraintes de couche de la racine
// (données importées) et contrainte de l'appli. L'interface refuse en plus
// l'entrée réservée à la coque (`no-restricted-imports`, données de la
// racine ; une seule entrée par règle et par groupe, E-2 du lot 5). Les
// imports relatifs vers un autre projet sont refusés par la même règle
// (`noRelativeOrAbsoluteImportsAcrossLibraries`, index 8 de la v4).
export function projectEslint({ profile, layer, appName, root }) {
    const base = posix.join(posix.relative(root, '.'), 'eslint.config.mjs');
    const interfaceLayer = layer === 'interface';
    const names = [
        'LAYER_CONSTRAINTS',
        ...(interfaceLayer
            ? [
                  'INTERFACE_RESTRICTED_SYNTAX',
                  'SOCLE_COQUE_RESTRICTION',
                  'INTERFACE_CODE',
              ]
            : []),
    ];
    const layerRule = (allow, deferred) =>
        `'@nx/enforce-module-boundaries': ['error', { allow: ${JSON.stringify(allow)}, ${deferred ? `checkDynamicDependenciesExceptions: ${JSON.stringify([deferred])}, ` : ''}depConstraints: [...LAYER_CONSTRAINTS, ${JSON.stringify(appConstraint(appName))}] }]`;
    const imports = importSyntax(layer, appName);
    const angular = profile === 'angular-pwa';
    const code = interfaceLayer ? `INTERFACE_CODE['${profile}']` : '';
    const sourceSyntax =
        imports +
        (interfaceLayer
            ? `...INTERFACE_RESTRICTED_SYNTAX, ...${code}.code`
            : '');
    // La version 6.10.2 refusait la présence d'autoFocus, quelle que soit sa
    // valeur. Le fork laisse passer false et "false". La coque et le socle,
    // écrits par l'atelier, n'en ont pas.
    const autoFocus = {
        selector: 'JSXAttribute[name.name="autoFocus"]',
        message: 'Ne pas employer autoFocus.',
    };
    const jsxSyntax =
        imports +
        (interfaceLayer
            ? `...INTERFACE_RESTRICTED_SYNTAX, ...${code}.code, ...${code}.jsx, ...${JSON.stringify([...anchorRules(profile), autoFocus])}, `
            : '') +
        '...TEXT_RULES.react';
    const units = interfaceLayer
        ? unitTests(
              angular,
              angular
                  ? angularTypeScriptSyntax(layer, imports, code)
                  : sourceSyntax,
              jsxSyntax
          )
        : '';
    const journeys = interfaceLayer
        ? journeyTests(
              code,
              angular
                  ? angularTypeScriptSyntax(layer, imports, code)
                  : sourceSyntax
          )
        : '';
    const interfaceImports = interfaceLayer
        ? "import globals from 'globals';\nimport vitest from '@vitest/eslint-plugin';\nimport playwright from 'eslint-plugin-playwright';\n"
        : '';
    const typed = interfaceLayer
        ? `
    { languageOptions: { parserOptions: { tsconfigRootDir:import.meta.dirname } } },
    ...ts.configs.recommendedTypeChecked.map(config=>({...config,files:${angular ? "['**/*.ts']" : "['**/*.ts','**/*.tsx']"}})),
    {
        files:${angular ? "['**/*.ts']" : "['**/*.ts','**/*.tsx']"},
        languageOptions: { globals: globals.browser, parserOptions: {projectService:true} },
        rules: ${code}.rules,
    },`
        : '';
    const rules = [
        ...shellRestrictions(layer, appName),
        ...(imports
            ? [
                  `            'no-restricted-syntax': ['error', ${sourceSyntax}],`,
              ]
            : []),
        `            ${layerRule([])},`,
        ...(interfaceLayer
            ? [
                  `            'no-restricted-imports': ['error', { patterns: [...SOCLE_COQUE_RESTRICTION.patterns, ...${code}.patterns], paths: [${angular ? '...TEXT_RULES.angularCompilerImports, ' : ''}...${code}.paths] }],`,
                  // Revue de l'étape A, B-3 : formes de Vite hors de la règle
                  // de Nx, fermées par deux règles standard.
                  "            '@typescript-eslint/triple-slash-reference': ['error', { lib: 'never', path: 'never', types: 'never' }],",
              ]
            : []),
    ];
    const frontiers = `
    {
        files: ['${projectSources}'],
        rules: {
${rules.join('\n')}
        },
    },${layer === 'socle' ? '\n    ' + JSON.stringify(journalLint) + ',' : ''}`;
    const pages = interfaceAlias(appName);
    const deferredFrame =
        layer === 'coque'
            ? `
    {
        files: ['src/app/app.ts'],
        rules: {
            ${layerRule([], pages)},
            ${deferredFrameRestriction(appName, pages)},
        },
    },`
            : '';
    if (profile === 'angular-pwa')
        return `${interfaceImports}import angular from 'angular-eslint';
import ts from 'typescript-eslint';
import base, { ${[...names, 'TEXT_RULES'].join(', ')} } from '${base}';

export default ts.config(
    ...base,${typed}
    { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' } },
    {
        files: ['**/*.ts'],
        extends: [angular.configs.tsRecommended],
        processor: angular.processInlineTemplates,
        rules: {
            '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'app', style: 'camelCase' }],
            '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'app', style: 'kebab-case' }],
        },
    },
    {
        files: ['**/*.html'],
        extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    },${frontiers}${deferredFrame}${angularTextLintGroups(layer, imports, code, anchorRules(profile))}${units}${journeys}
);
`;
    // Lot 2, étape D, commit 12 (cadrage, point 5 A ; décision du propriétaire
    // Q5) : accessibilité BLOQUANTE en React dès la naissance du socle, par la
    // configuration RECOMMANDÉE de jsx-a11y-x (point 7 C) au niveau erreur, sous
    // `max-warnings 0` (cible `lint` de chaque projet).
    const viteSupport =
        layer === 'coque'
            ? `
    {
        files: ['vite.config.mts'],
        rules: {
            ${layerRule([posix.relative(root, SIGNATURE_FILES.support + '/' + DOCUMENT_TITLE_MODULE)])},
        },
    },`
            : '';
    return `${interfaceImports}${interfaceLayer ? "import ts from 'typescript-eslint';\n" : ''}import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import reactHooks from 'eslint-plugin-react-hooks';
import baseConfig, { ${[...names, 'TEXT_RULES'].join(', ')} } from '${base}';

export default [
    ...baseConfig,${typed}
    { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' } },
    {
        files: ['**/*.ts', '**/*.tsx'],
        plugins: reactHooks.configs.flat.recommended.plugins,
        rules: reactHooks.configs.flat.recommended.rules,
    },
    { ...jsxA11y.configs.recommended, files: ['**/*.tsx'] },
    { files: ['**/*.tsx'], rules: ${JSON.stringify({ [FOCUS_RULE]: ['error', focusOptions] })} },${frontiers}${viteSupport}
    {
        files: ['**/*.tsx'],
        rules: { 'no-restricted-syntax': ['error', ${jsxSyntax}] },
    },${units}${journeys}
];
`;
}
