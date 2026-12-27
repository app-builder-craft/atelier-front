import {
    SOCLE_TEXTS_DIR,
    DOCUMENT_TITLE_DATA,
    DOCUMENT_TITLE_MODULE,
} from '../core/socle-names.mjs';
import { replaceExactly, replaceSequence } from './replace-exactly.mjs';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';

export function adaptReactLocales(files, project, app, catalog) {
    const locales = [catalog.source_locale, ...catalog.target_locales];
    const { build } = project.targets;
    // forwardAllArgs est désactivé pour isoler les arguments de chaque langue.
    // Sans --config explicite, Vite peut réussir avec sa configuration par défaut.
    const { config, ...options } = build.options;
    for (const locale of locales) {
        project.targets['bundle-' + locale] = {
            executor: 'nx:run-commands',
            cache: false,
            defaultConfiguration: 'production',
            configurations: build.configurations,
            options: {
                ...options,
                command: `${build.command} --config ${config}`,
                env: { VITE_LOCALE: locale },
                forwardAllArgs: false,
            },
        };
    }
    project.targets.build = {
        executor: 'nx:run-commands',
        cache: false,
        defaultConfiguration: 'production',
        configurations: build.configurations,
        dependsOn: [
            ...new Set([
                ...(build.dependsOn ?? []),
                ...locales.map((locale) => 'bundle-' + locale),
            ]),
        ],
        options: { command: 'node -e "void 0"', forwardAllArgs: false },
    };
    const titleModule =
        '../../' + SIGNATURE_FILES.support + '/' + DOCUMENT_TITLE_MODULE;
    const titles = `../../libs/${app}-socle/${SOCLE_TEXTS_DIR}/${DOCUMENT_TITLE_DATA}`;
    const relativeOutput = `../../dist/apps/${app}/`;
    const noScript = catalog.messages['socle.noscript'];
    const escape = (value) =>
        Array.from(value, (char) => '&#' + char.codePointAt(0) + ';').join('');
    files['index.html'] = replaceSequence(files['index.html'], [
        [/<html lang="[^"]+">/, '<html lang="%VITE_LOCALE%">'],
        [/<title>[^<]*<\/title>/, '<title></title>'],
        ['<base href="/" />', '<base href="/%VITE_LOCALE%/" />'],
    ]);
    if (noScript) {
        const warning = (locale) =>
            locale === catalog.source_locale
                ? noScript.source
                : noScript.translations[locale].message;
        files['index.html'] = replaceExactly(
            files['index.html'],
            /<noscript>.*?<\/noscript>/s,
            '<noscript>' +
                locales
                    .map(
                        (locale) =>
                            `<p lang="${locale}">${escape(warning(locale))}</p>`
                    )
                    .join('') +
                '</noscript>'
        );
    }
    if (files['public/icon.svg'])
        files['public/icon.svg'] = replaceExactly(
            files['public/icon.svg'],
            / aria-label="[^"]*"/,
            ''
        );
    files['vite.config.mts'] =
        `import { readFileSync } from 'node:fs';
import { insertDocumentTitle } from '${titleModule}';
const locale = process.env['VITE_LOCALE'] ?? ${JSON.stringify(catalog.source_locale)};
const titles: Record<string, string> = JSON.parse(readFileSync(new URL('${titles}', import.meta.url), 'utf8'));
const documentTitle = {
    name: 'socle-document-title',
    transformIndexHtml: { order: 'pre' as const, handler(html: string) {
        return insertDocumentTitle(html.replaceAll('%VITE_LOCALE%', locale), titles, locale);
    } },
};
` +
        replaceSequence(files['vite.config.mts'], [
            [
                /export default defineConfig\([^\n]*?=> \(\{/,
                (opening) =>
                    opening +
                    "\n    base: '/' + locale + '/',\n    define: { 'import.meta.env.VITE_LOCALE': JSON.stringify(locale) },",
            ],
            ['plugins: [react()', 'plugins: [documentTitle, react()'],
            // Vite 8.4 place le verrou de construction dans le cache.
            // Deux langues ont des sorties distinctes et peuvent tourner ensemble.
            [
                `cacheDir: '../../node_modules/.vite/apps/${app}',`,
                `cacheDir: '../../node_modules/.vite/apps/${app}/' + locale,`,
            ],
            [
                `outDir: '../../dist/apps/${app}',`,
                `outDir: '${relativeOutput}' + locale,`,
            ],
        ]);
    files['src/app/route-title.tsx'] = `import { useEffect } from 'react';

export function RouteTitle({ value }: { value: string }) {
    useEffect(() => { document.title = value; }, [value]);
    return null;
}
`;
    files['src/main.tsx'] = replaceExactly(
        files['src/main.tsx'],
        '<BrowserRouter>',
        '<BrowserRouter basename={"/" + LOCALE}>'
    );
}
