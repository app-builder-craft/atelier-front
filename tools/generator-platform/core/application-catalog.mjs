// Ces fonctions autonomes sont aussi émises dans le contrôle Angular.
// Seule la création sans extraction peut adopter un catalogue manuel.
export function catalogPath(uri, app, bound) {
    if (!/^[a-z][a-z0-9-]*$/.test(app)) throw new Error('MESSAGE_CHECK_APP');
    if (bound === uri) return uri;
    return uri.replace(/\.json$/, '') + '.' + app + '.json';
}

// Le manifeste historique classe le catalogue et le glossaire sous « texts ».
// Leur ordre et le nom des fichiers ne déterminent pas leur rôle.
export async function boundCatalog(sources, readJson) {
    let bound;
    for (const { genre, path } of sources ?? []) {
        if (genre !== 'texts') continue;
        const { kind } = await readJson(path);
        if (kind === 'glossary') continue;
        if (kind !== 'message-catalog' || bound)
            throw new Error('TEXTS_CATALOG_AMBIGUOUS ' + path);
        bound = path;
    }
    return bound;
}
