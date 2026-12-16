// Cette fonction autonome est aussi émise dans le contrôle Angular du produit.
// Une extraction avant création réserve un fichier par nom d'application.
// Une application publiée conserve le chemin scellé dans ses sources.
export function catalogPath(uri, app, sources) {
    if (!/^[a-z][a-z0-9-]*$/.test(app)) throw new Error('MESSAGE_CHECK_APP');
    const scoped = uri.replace(/\.json$/, '') + '.' + app + '.json';
    if (
        sources === undefined ||
        sources.some(
            (entry) => entry.genre === 'texts' && entry.path === scoped
        )
    )
        return scoped;
    return uri;
}
