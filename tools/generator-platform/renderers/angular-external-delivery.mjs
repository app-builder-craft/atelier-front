import { replaceExactly, replaceSequence } from './replace-exactly.mjs';
import { productForms } from '../core/product-identity.mjs';

export function angularExternalDelivery(files, catalog, prefix, hasSession) {
    files['src/index.html'] = replaceExactly(
        files['src/index.html'],
        /<title>[^<]*<\/title>/,
        '<title></title>'
    );
    files['src/main.ts'] = replaceExactly(
        files['src/main.ts'],
        "const SERVICE_WORKER_URL = '/sw.js';",
        "const SERVICE_WORKER_URL = new URL('sw.js', document.baseURI).href;"
    );
    let worker = replaceExactly(
        files['public/sw.js'],
        /const CACHE = ([^;]+);/g,
        (_, cache) => 'const CACHE = ' + cache + ' + self.registration.scope;'
    );
    // La coque sans session utilise aussi index.html en repli de navigation.
    worker = replaceExactly(
        worker,
        "'/index.html'",
        "'./index.html'",
        hasSession ? 1 : 2
    );
    worker = replaceExactly(
        worker,
        "'/manifest.webmanifest'",
        "'./manifest.webmanifest'"
    );
    worker = replaceExactly(worker, "'/icon.svg'", "'./icon.svg'");
    worker = replaceExactly(worker, "'/'", "'./'");
    // La forme attendue vient du contrat, indépendamment du texte à transformer.
    if (hasSession)
        worker = replaceExactly(
            worker,
            /const STATIC = (\[[^;]+\]);/g,
            (_, paths) =>
                'const STATIC = ' +
                paths +
                '.map((path) => new URL(path, self.registration.scope).pathname);'
        );
    files['public/sw.js'] = worker;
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
        replaceSequence(template, [
            [
                'map $uri',
                `map $http_accept_language $${snake}locale {
    default ${catalog.source_locale};
${languages.map((locale) => `    "~*^${locale}(?:[-,;]|$)" ${locale};`).join('\n')}
}

map $uri $${snake}vary_language {
    default "Accept-Language";
    "~^/api/" "";
    "~^/(?:${languages.join('|')})/" "";
}

map $uri`,
            ],
            [
                '    default "no-cache";',
                `    default "no-cache";
    "~^/(?:${languages.join('|')})/(?:index\\.html|sw\\.js|manifest\\.webmanifest)$" "no-cache";`,
            ],
            [
                '    add_header Cache-Control',
                `    add_header Vary $${snake}vary_language always;
    add_header Cache-Control`,
            ],
            [
                / {4}location \/ \{\n {8}try_files \$uri \/index\.html;\n {4}}/,
                `    location ~ ^/(${languages.join('|')})$ { return 302 /$1/$is_args$args; }\n` +
                    locations +
                    `\n    location / { return 302 /$${snake}locale$request_uri; }`,
            ],
        ]);
    for (const [path, content] of Object.entries(files))
        if (path.endsWith('default.conf.template'))
            files[path] = route(content);
}
