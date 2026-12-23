import { SOCLE_JOURNAL } from '../core/socle-names.mjs';

const levels = ['debug', 'info', 'warn'];

// La permission de sortie est limitée au module scellé, jamais aux pages.
export const journalLint = {
    files: [SOCLE_JOURNAL],
    rules: { 'no-console': ['error', { allow: levels }] },
};

// Angular CLI définit ngDevMode à false lors de l’optimisation, Vite fait de
// même de DEV : une branche gardée par cette condition quitte la production.
export const developmentMode = (angular) =>
    angular
        ? {
              mode: "(typeof ngDevMode === 'undefined' || ngDevMode !== false) && isDevMode()",
              prelude:
                  "import { isDevMode } from '@angular/core';\ndeclare const ngDevMode: unknown;\n",
          }
        : { mode: 'import.meta.env.DEV', prelude: '' };

export function socleJournal(profile) {
    const angular = profile === 'angular-pwa';
    // Des exports ESM directs permettent l’élimination des appels vides.
    const { mode, prelude } = developmentMode(angular);
    return `${angular ? prelude : 'declare global { interface ImportMetaEnv { DEV: boolean } interface ImportMeta { readonly env: ImportMetaEnv } }\n'}${levels
        .map(
            (level) => `export function ${level}(message: string): void {
    if (${mode}) console.${level}(message);
}`
        )
        .join('\n')}
`;
}
