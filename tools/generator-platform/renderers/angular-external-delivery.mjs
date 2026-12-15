import { productForms } from '../core/product-identity.mjs';

export function angularExternalDelivery(files, catalog, prefix) {
    files['src/index.html'] = files['src/index.html'].replace(
        /<title>[^<]*<\/title>/,
        '<title></title>'
    );
    files['src/main.ts'] = files['src/main.ts'].replace(
        "const SERVICE_WORKER_URL = '/sw.js';",
        "const SERVICE_WORKER_URL = new URL('sw.js', document.baseURI).href;"
    );
    const worker = files['public/sw.js'];
    if (worker)
        files['public/sw.js'] = worker
            .replace(
                /const CACHE = ([^;]+);/,
                'const CACHE = $1 + self.registration.scope;'
            )
            .replaceAll("'/index.html'", "'./index.html'")
            .replaceAll("'/manifest.webmanifest'", "'./manifest.webmanifest'")
            .replaceAll("'/icon.svg'", "'./icon.svg'")
            .replaceAll("'/'", "'./'")
            // Le worker de session utilise la même liste pour cache.addAll
            // et le filtrage des GET. Résoudre les chemins relatifs une fois.
            .replace(
                /const STATIC = (\[[^;]+\]);/,
                'const STATIC = $1.map((path) => new URL(path, self.registration.scope).pathname);'
            );
    localizeRelay(files, catalog, prefix);
}

export function localizeRelay(files, catalog, prefix) {
    const languages = [catalog.source_locale, ...catalog.target_locales];
    const snake = productForms(prefix).snake;
    const locations = languages
        .map(
            (locale) =>
                `    location /${locale}/ { try_files $uri /${locale}/index.html; }`
        )
        .join('\n');
    const route = (template) =>
        template
            .replace(
                'map $uri',
                `map $http_accept_language $${snake}locale {
    default ${catalog.source_locale};
${languages.map((locale) => `    "~*^${locale}(?:[-,;]|$)" ${locale};`).join('\n')}
}

map $uri $${snake}vary_language {
    default "Accept-Language";
    "~^/(?:${languages.join('|')})/" "";
}

map $uri`
            )
            .replace(
                '    default "no-cache";',
                `    default "no-cache";
    "~^/(?:${languages.join('|')})/(?:index\\.html|sw\\.js|manifest\\.webmanifest)$" "no-cache";`
            )
            .replace(
                '    add_header Cache-Control',
                `    add_header Vary $${snake}vary_language always;
    add_header Cache-Control`
            )
            .replace(
                / {4}location \/ \{\n {8}try_files \$uri \/index\.html;\n {4}}/,
                locations +
                    `\n    location / { return 302 /$${snake}locale$request_uri; }`
            );
    for (const [path, content] of Object.entries(files))
        if (path.endsWith('default.conf.template'))
            files[path] = route(content);
}
