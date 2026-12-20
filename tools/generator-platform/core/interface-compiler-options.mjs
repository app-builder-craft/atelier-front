// Les bibliothèques et la coque héritent de strict dans tsconfig.base.json.
export const angularCompiler = Object.freeze({
    noPropertyAccessFromIndexSignature: true,
    isolatedModules: true,
    emitDecoratorMetadata: false,
});
export const angularTemplates = Object.freeze({
    enableI18nLegacyMessageIdFormat: false,
    strictInjectionParameters: true,
    strictInputAccessModifiers: true,
    strictTemplates: true,
});
export const reactCompiler = Object.freeze({
    jsx: 'react-jsx',
    allowJs: false,
    allowSyntheticDefaultImports: true,
    strict: true,
});
