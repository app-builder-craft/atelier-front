// L-5 (V5.5) : un projet porte une cible `test` si, et seulement si, ses
// fichiers rendus contiennent au moins une spec. Source unique de la règle,
// lue par le rendu ET par la liste des contrôles natifs (C-B2, C-A3).
export const LIBRARY_FILES = Object.freeze({
    angular: ['src/**/*.ts'],
    angularExcluded: [
        'src/**/*.spec.ts',
        'src/**/*.test.ts',
        'src/**/*.e2e.ts',
        'src/essais/**',
    ],
    react: ['src/**/*.ts', 'src/**/*.tsx'],
    reactExcluded: [
        'src/**/*.e2e.ts',
        'src/essais/**',
        'src/**/*.spec.ts',
        'src/**/*.test.ts',
        'src/**/*.spec.tsx',
        'src/**/*.test.tsx',
    ],
    angularTest: ['src/**/*.spec.ts', 'src/**/*.d.ts'],
    reactTest: [
        'vite.config.mts',
        'src/**/*.spec.ts',
        'src/**/*.spec.tsx',
        'src/**/*.d.ts',
    ],
});
export const SPEC_FILE = /\.spec\.tsx?$/;

// Même couverture des modules par l'inventaire, TypeScript et ESLint.
const extensions = Object.freeze([
    'js',
    'jsx',
    'mjs',
    'cjs',
    'ts',
    'tsx',
    'mts',
    'cts',
]);
export const sourceGlob = '**/*.{' + extensions.join(',') + '}';
export const projectSources = '**/src/' + sourceGlob;
const stylesAndTemplates = ['html', 'css', 'scss'];
// Même en zone libre, la résolution des modules reste contrôlée par le produit.
export const reservedSourceName = /^(?:package|tsconfig.*)\.json$/is;
export const sourcePattern = [
    ...extensions,
    ...stylesAndTemplates,
    'json',
].join('|');
export const scriptPattern = extensions.join('|');

export const productSourceWeight =
    () => `async function sources(directory, found, expected) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = resolve(directory, entry.name);
        assert.equal(entry.isSymbolicLink(), false, 'Lien dans les sources');
        if (entry.isDirectory()) {
            if (directory===root ? !ignored.has(entry.name) : !workingTree(directory, entry.name)) await sources(path, found, expected);
        } else if (entry.isFile() && /\\.(?:${scriptPattern}|${stylesAndTemplates.join('|')})$/.test(entry.name)) {
            const content = await readFile(path, 'utf8');
            const lines = content.split('\\n').length - (content.endsWith('\\n') ? 1 : 0);
            if (expected.has(path)) assert.equal(hash(content),expected.get(path),'Octets du socle');
            else if (lines > 800) drift('Poids source : ' + path.slice(root.length + 1) + ', ' + lines + ' lignes pour 800 au plus');
            found.push([path, content]);
        }
    }
}

`;
