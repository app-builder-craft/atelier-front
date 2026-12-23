import { SOCLE_JOURNAL } from '../core/socle-names.mjs';

const levels = ['debug', 'info', 'warn'];

// La permission de sortie est limitée au module scellé, jamais aux pages.
export const journalLint = {
    files: [SOCLE_JOURNAL],
    rules: { 'no-console': ['error', { allow: levels }] },
};

export function socleJournal(profile) {
    const angular = profile === 'angular-pwa';
    // Angular CLI définit ngDevMode à false lors de l’optimisation.
    // Des exports ESM directs permettent l’élimination des appels vides.
    const mode = angular
        ? "(typeof ngDevMode === 'undefined' || ngDevMode !== false) && isDevMode()"
        : 'import.meta.env.DEV';
    const prelude = angular
        ? "import { isDevMode } from '@angular/core';\ndeclare const ngDevMode: unknown;"
        : 'declare global { interface ImportMetaEnv { DEV: boolean } interface ImportMeta { readonly env: ImportMetaEnv } }';
    return `${prelude}
${levels
    .map(
        (level) => `export function ${level}(message: string): void {
    if (${mode}) console.${level}(message);
}`
    )
    .join('\n')}
`;
}
