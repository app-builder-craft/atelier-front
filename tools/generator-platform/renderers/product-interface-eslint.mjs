import { journalLint } from './socle-journal-renderer.mjs';
import { posix } from 'node:path';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { appConstraint, DOCUMENT_TITLE_MODULE } from '../core/socle-names.mjs';
import { projectSources } from './product-source-weight.mjs';
import { shellRestrictions, importSyntax } from './client-bundle-config.mjs';
import { angularTextLintGroups } from './text-lint-rules.mjs';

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
    const layerRule = (allow) =>
        `'@nx/enforce-module-boundaries': ['error', { allow: ${JSON.stringify(allow)}, depConstraints: [...LAYER_CONSTRAINTS, ${JSON.stringify(appConstraint(appName))}] }]`;
    const imports = importSyntax(layer, appName);
    const angular = profile === 'angular-pwa';
    const code = interfaceLayer ? `INTERFACE_CODE['${profile}']` : '';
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
                  `            'no-restricted-syntax': ['error', ${imports}${interfaceLayer ? `...INTERFACE_RESTRICTED_SYNTAX, ...${code}.code` : ''}],`,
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
    if (profile === 'angular-pwa')
        return `${interfaceLayer ? "import globals from 'globals';\n" : ''}import angular from 'angular-eslint';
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
    },${frontiers}${angularTextLintGroups(layer, imports, code)}
);
`;
    // Lot 2, étape D, commit 12 (cadrage, point 5 A ; décision du propriétaire
    // Q5) : accessibilité BLOQUANTE en React dès la naissance du socle, par la
    // configuration RECOMMANDÉE de jsx-a11y (point 7 C) au niveau erreur, sous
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
    return `${interfaceLayer ? "import globals from 'globals';\nimport ts from 'typescript-eslint';\n" : ''}import jsxA11y from 'eslint-plugin-jsx-a11y';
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
    { ...jsxA11y.flatConfigs.recommended, files: ['**/*.tsx'] },${frontiers}${viteSupport}
    {
        files: ['**/*.tsx'],
        rules: { 'no-restricted-syntax': ['error', ${imports}${interfaceLayer ? `...INTERFACE_RESTRICTED_SYNTAX, ...${code}.code, ...${code}.jsx, ` : ''}...TEXT_RULES.react] },
    },
];
`;
}
