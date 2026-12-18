import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

export function appOutputPath(product, app, profile, locale) {
    return join(
        product,
        'dist',
        'apps',
        app,
        ...(profile === 'angular-pwa' ? ['browser'] : []),
        ...(locale ? [locale] : [])
    );
}

export async function outputLocales(root) {
    const entries = await readdir(root, { withFileTypes: true });
    if (entries.some((entry) => entry.isFile() && entry.name === 'index.html'))
        return [undefined];
    return entries
        .filter(
            (entry) =>
                entry.isDirectory() &&
                /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|[0-9]{3}))?$/.test(
                    entry.name
                )
        )
        .map((entry) => entry.name)
        .sort();
}
