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
            if (directory!==root || !ignored.has(entry.name)) await sources(path, found, expected);
        } else if (entry.isFile() && /\\.(?:${scriptPattern}|${stylesAndTemplates.join('|')})$/.test(entry.name)) {
            const content = await readFile(path, 'utf8');
            const lines = content.split('\\n').length - (content.endsWith('\\n') ? 1 : 0);
            if (expected.has(path)) assert.equal(hash(content),expected.get(path),'Octets du socle');
            else assert.ok(lines <= 800 && Buffer.byteLength(content) <= 1048576, 'Poids source');
            found.push([path, content]);
        }
    }
}

`;
