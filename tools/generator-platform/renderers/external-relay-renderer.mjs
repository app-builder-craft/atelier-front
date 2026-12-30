// X4-config : relais de même origine de la coque extérieure (topologie A,
// conception v3). Le navigateur ne connaît que `/api/<service_id>/` ; les
// adresses des services ne vivent que dans les variables `<P>_UPSTREAM_*` de
// l'opérateur, lues par nginx au démarrage. Une seule table de chemins,
// générée depuis la conception, est lue à l'identique par la fabrique de
// SESSION_ENDPOINTS, le gabarit nginx, le script de validation et le proxy de
// développement.
import {
    pinnedNginxImage,
    readNginxHarnessDockerfile,
} from '../check-nginx-image.mjs';
import { relayEnvshPath } from '../core/external-application-paths.mjs';
import { RELAY_API_PREFIX } from '../core/socle-names.mjs';
import { productForms } from '../core/product-identity.mjs';
import { sessionServices } from './angular-application-session-renderer.mjs';

export { relayEnvshPath };

// Noms du relais dérivés du préfixe du produit : variables de l'opérateur
// (`<P>_`), variables nginx et fonctions shell (`<p>_`), dossier nginx, script
// d'entrée (source unique : `core/external-application-paths.mjs`).
function relayNames(prefix) {
    const forms = productForms(prefix);
    const envsh = relayEnvshPath(prefix);
    return {
        ENV: forms.env,
        SNAKE: forms.snake,
        NGINX_DIR: forms.nginxDir,
        ENVSH: envsh.slice(envsh.lastIndexOf('/') + 1),
    };
}

// Préfixes réservés par le relais et son mandataire de développement : chacun
// nomme le mécanisme qui crée la collision et la variable concernée (règle :
// espace de noms vivant du processus lecteur, ou famille dynamique de nginx).
export const RELAY_RESERVED_PREFIXES = Object.freeze([
    Object.freeze({
        prefix: 'nginx',
        mechanism:
            "l'entrypoint de l'image nginx lit et possède l'espace NGINX_* ; le relais y exporterait <P>_UPSTREAMS_VALIDATED et l'opérateur y poserait <P>_UPSTREAM_*",
        variable: 'NGINX_ENVSUBST_FILTER',
    }),
    Object.freeze({
        prefix: 'http',
        mechanism:
            'famille dynamique $http_<en-tête> de nginx : $<p>_cache_control deviendrait un en-tête de requête',
        variable: '$http_cache_control',
    }),
    Object.freeze({
        prefix: 'arg',
        mechanism:
            'famille dynamique $arg_<nom> de nginx : $<p>_cache_control deviendrait un paramètre de requête',
        variable: '$arg_cache_control',
    }),
    Object.freeze({
        prefix: 'cookie',
        mechanism:
            'famille dynamique $cookie_<nom> de nginx : $<p>_relay_guard deviendrait un cookie',
        variable: '$cookie_relay_guard',
    }),
    Object.freeze({
        prefix: 'ng',
        mechanism:
            "le processus du CLI Angular, qui lit <P>_DEV_PROXY_FILE, possède l'espace NG_*",
        variable: 'NG_PERSISTENT_BUILD_CACHE',
    }),
    Object.freeze({
        prefix: 'node',
        mechanism:
            "le même processus Node, qui lit <P>_DEV_PROXY_FILE, possède l'espace NODE_*",
        variable: 'NODE_OPTIONS',
    }),
]);

export const RELAY_FILES = Object.freeze({
    template: 'deploy/nginx/templates/default.conf.template',
    headers: 'deploy/security-headers.conf',
    readme: 'deploy/README.md',
    endpoints: 'src/app/session/relay-endpoints.ts',
    devProxy: 'proxy.conf.mjs',
    devExample: 'proxy.local.example.json',
});

// Amont permis dans ce lot : http seulement (T6), chemin facultatif, `/`
// final imposé (E7), ni identifiants, ni requête, ni fragment.
export const UPSTREAM_PATTERN =
    '^http://[a-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~-]+)*/$';

// Image officielle épinglée : seule source, le Dockerfile du harnais, lu par
// le seul analyseur de sa ligne FROM (NGINX-FRAICHEUR, C3).
export function nginxImage(source = readNginxHarnessDockerfile()) {
    const pinned = pinnedNginxImage(source);
    if (!pinned) throw new Error('nginx harness: image is not pinned');
    return pinned.reference;
}

const variableOf = (serviceId, ENV) =>
    `${ENV}UPSTREAM_${serviceId.toUpperCase().replaceAll('-', '_')}`;

// Table des chemins, ordonnée, depuis les services de la session.
export function relayServiceTable(config, prefix) {
    const { ENV } = relayNames(prefix);
    const table = [...sessionServices(config)]
        .map(([serviceId, contractId]) => {
            if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(serviceId))
                throw new Error(
                    `application shell: relay service id is not a path segment: ${serviceId}`
                );
            return {
                service_id: serviceId,
                contract_id: contractId,
                path: `${RELAY_API_PREFIX}/${serviceId}/`,
                variable: variableOf(serviceId, ENV),
                ...(config.refresh?.service_id === serviceId &&
                config.refresh.signalPath
                    ? { signal_path: config.refresh.signalPath }
                    : {}),
            };
        })
        .sort((left, right) => left.service_id.localeCompare(right.service_id));
    if (new Set(table.map((entry) => entry.variable)).size !== table.length)
        throw new Error('application shell: relay variables collide');
    return table;
}

// Invariant d'échappement (§ 3.5) : seules les variables de l'opérateur, en
// majuscules `<P>_*`, sont écrites `${…}` ; nginx garde ses variables en
// minuscules, jamais entre accolades.
function serviceBlock(entry, SNAKE, signal = false) {
    const prefix = entry.path.slice(0, -1);
    return `    location ${signal ? '= ' + prefix + entry.signal_path : '^~ ' + entry.path} {
        proxy_pass \${${entry.variable}}${signal ? entry.signal_path.slice(1) : ''};
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_cookie_path / ${entry.path};
        proxy_set_header Host $proxy_host;
        proxy_set_header X-Forwarded-Proto $${SNAKE}forwarded_proto;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Prefix ${prefix};
        ${
            signal
                ? `proxy_set_header Authorization $http_authorization;
        proxy_buffering off;
        proxy_cache off;
        gzip off;
        proxy_read_timeout 45s;`
                : 'proxy_read_timeout 60s;'
        }
    }
`;
}

export function renderNginxTemplate(table, prefix) {
    const { ENV, SNAKE, NGINX_DIR } = relayNames(prefix);
    return `# Généré par la coque extérieure (X4-config), possédé et scellé.
# Rendu au démarrage par l'image officielle (/etc/nginx/templates, filtre
# NGINX_ENVSUBST_FILTER=^${ENV}) : seules les variables ${ENV}* de l'opérateur
# sont substituées. Aucune location ne porte d'add_header (un seul niveau).
map $uri $${SNAKE}cache_control {
    default "no-cache";
    /index.html "no-cache";
    /sw.js "no-cache";
    /manifest.webmanifest "no-cache";
    "~^${RELAY_API_PREFIX}/" "";
    "~*\\.(?:js|css|svg|png|woff2)$" "public, max-age=31536000, immutable";
}

map $http_x_forwarded_proto $${SNAKE}forwarded_proto {
    default $scheme;
    https https;
}

server {
    listen 8080;${table.some((entry) => entry.signal_path) ? '\n    http2 on;' : ''}
    root /usr/share/nginx/html;
    server_tokens off;
    absolute_redirect off;
    client_max_body_size 10m;
    # Garde : sans le script de validation, la variable n'est pas substituée et
    # nginx refuse une variable inconnue. Les noms de variables nginx ignorent
    # la casse : la cible du set ne doit jamais être ${SNAKE}upstreams_validated.
    set $${SNAKE}relay_guard "\${${ENV}UPSTREAMS_VALIDATED}";

    include ${NGINX_DIR}content-security-policy.conf;
    include ${NGINX_DIR}security-headers.conf;
    add_header Cache-Control $${SNAKE}cache_control always;

${table.flatMap((entry) => [serviceBlock(entry, SNAKE), ...(entry.signal_path ? [serviceBlock(entry, SNAKE, true)] : [])]).join('\n')}
    location ^~ ${RELAY_API_PREFIX}/ {
        return 404;
    }

    location = ${RELAY_API_PREFIX} {
        return 404;
    }

    location / {
        try_files $uri /index.html;
    }
}
`;
}

export function renderSecurityHeaders() {
    return `# Généré par la coque extérieure (X4-config), possédé et scellé.
# Inclus au niveau server du relais, à côté de la politique de contenu.
add_header X-Content-Type-Options "nosniff" always;
add_header Cross-Origin-Resource-Policy "same-origin" always;
add_header Referrer-Policy "no-referrer" always;
add_header X-Frame-Options "DENY" always;
add_header Permissions-Policy "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()" always;
`;
}

// Sourcé par l'entrypoint officiel avant 20-envsubst-on-templates.sh. Il
// n'écrit jamais une valeur, seulement le nom de la variable en défaut, et
// n'exporte `<P>_UPSTREAMS_VALIDATED` qu'en cas de succès.
export function renderUpstreamsEnvsh(table, prefix) {
    const { ENV, SNAKE } = relayNames(prefix);
    return `# Généré par la coque extérieure (X4-config), possédé et scellé.
# Sourcé par l'entrypoint officiel de nginx avant le rendu des gabarits.
# N'écrit jamais une valeur : seulement le nom de la variable en défaut.
${SNAKE}fail() {
    echo "$1" >&2
    exit 1
}
[ "\${NGINX_ENVSUBST_FILTER-}" = '^${ENV}' ] || ${SNAKE}fail ${ENV}ENVSUBST_FILTER_INVALID
${SNAKE}check() {
    eval "${SNAKE}state=\\\${$1+set}"
    [ "$${SNAKE}state" = set ] || ${SNAKE}fail "$1_MISSING"
    eval "${SNAKE}value=\\\${$1}"
    [ -n "$${SNAKE}value" ] || ${SNAKE}fail "$1_EMPTY"
    [ "$(printf '%s' "$${SNAKE}value" | wc -l)" -eq 0 ] || ${SNAKE}fail "$1_INVALID"
    printf '%s' "$${SNAKE}value" | grep -Eqx '${UPSTREAM_PATTERN}' || ${SNAKE}fail "$1_INVALID"
}
${table.map((entry) => `${SNAKE}check ${entry.variable}`).join('\n')}
unset ${SNAKE}state ${SNAKE}value
export ${ENV}UPSTREAMS_VALIDATED=1
`;
}

// Ce qui diffère d'un profil à l'autre (lot 2, étape D, commit 13) : la tête
// et la queue du module des liaisons (Angular : fournisseur de
// SESSION_ENDPOINTS ; React : module TypeScript neutre, ses liaisons passées
// à `createSocle` par la coque), la sortie de la construction et la forme du
// proxy de développement (Angular CLI : `pathRewrite` ; Vite : `rewrite`).
const RELAY_PROFILES = Object.freeze({
    'angular-pwa': Object.freeze({
        endpointsHead: `import { type Provider } from '@angular/core';
import { SESSION_ENDPOINTS, type SessionEndpoint } from './session.types';
`,
        endpointsTail: `
export const RELAY_ENDPOINTS: Provider = { provide: SESSION_ENDPOINTS, useFactory: relayEndpoints };
`,
        build: (appName) => `dist/apps/${appName}/browser`,
        devEntry: `            target: url.origin,
            pathRewrite: { ['^' + path]: url.pathname },
            changeOrigin: true,
            ws: false,`,
    }),
    'react-spa': Object.freeze({
        endpointsHead: `import type { SessionEndpoint } from './session.types';
`,
        endpointsTail: '',
        build: (appName) => `dist/apps/${appName}`,
        devEntry: `            target: url.origin,
            changeOrigin: true,
            ws: false,
            rewrite: (requested) => url.pathname + requested.slice(path.length),`,
    }),
});

function relayProfile(profile) {
    if (!Object.hasOwn(RELAY_PROFILES, profile ?? ''))
        throw new Error(`application shell: no relay for profile ${profile}`);
    return RELAY_PROFILES[profile];
}

export function renderRelayEndpoints(table, profile) {
    const { endpointsHead, endpointsTail } = relayProfile(profile);
    const services = table
        .map(
            (entry) =>
                `    { contract_id: ${JSON.stringify(entry.contract_id)}, service_id: ${JSON.stringify(entry.service_id)}, path: ${JSON.stringify(entry.path)} },`
        )
        .join('\n');
    return `${endpointsHead}
// Généré par la coque extérieure (X4-config) : chemins de même origine,
// relayés par le serveur. Aucune adresse de service n'est connue du
// navigateur.
export const RELAY_SERVICES = [
${services}
] as const;

export function relayEndpoints(): readonly SessionEndpoint[] {
    if (typeof location === 'undefined' || !['http:', 'https:'].includes(location.protocol)) return Object.freeze([]);
    return Object.freeze(
        RELAY_SERVICES.map((service) =>
            Object.freeze({ contract_id: service.contract_id, service_id: service.service_id, base_url: new URL(service.path, location.origin).href })
        )
    );
}
${endpointsTail}`;
}

export function renderRelayReadme({ appName, table, prefix, profile }) {
    const { build } = relayProfile(profile);
    const { ENV, NGINX_DIR, ENVSH } = relayNames(prefix);
    const variables = table
        .map((entry) => `    --env ${entry.variable} \\\n`)
        .join('');
    return `# Relais de même origine — ${appName}

Généré par la coque extérieure (X4-config), possédé et scellé. Le navigateur
ne connaît que des chemins de même origine ; les adresses des services ne
vivent que dans les variables de l'opérateur, jamais dans ce dépôt.

| Chemin | Variable |
| --- | --- |
${table.map((entry) => `| \`${entry.path}\` | \`${entry.variable}\` |`).join('\n')}

Chaque variable vaut \`http://hôte[:port]/\` ou \`http://hôte[:port]/chemin/\`,
avec un \`/\` final. Une valeur absente, vide ou d'une autre forme fait refuser
le démarrage, avec un message qui nomme la variable sans sa valeur.

## Commande de référence

Après \`nx run ${appName}:build:production\`, depuis la racine du produit. Les
variables viennent d'un fichier d'environnement **hors du produit**.

\`\`\`sh
docker run --rm -p 8080:8080 \\
    --env-file <fichier hors du produit> \\
    --env NGINX_ENVSUBST_FILTER='^${ENV}' \\
${variables}    -v "$PWD/apps/${appName}/deploy/nginx/templates:/etc/nginx/templates:ro" \\
    -v "$PWD/apps/${appName}/deploy/content-security-policy.conf:${NGINX_DIR}content-security-policy.conf:ro" \\
    -v "$PWD/apps/${appName}/deploy/security-headers.conf:${NGINX_DIR}security-headers.conf:ro" \\
    -v "$PWD/apps/${appName}/deploy/nginx/docker-entrypoint.d/${ENVSH}:/docker-entrypoint.d/${ENVSH}:ro" \\
    -v "$PWD/${build(appName)}:/usr/share/nginx/html:ro" \\
    ${nginxImage()}
\`\`\`

La terminaison TLS (et HSTS) est devant ce conteneur ; il fait confiance à
\`X-Forwarded-Proto\` reçu. La coque ne se republie pas : un produit créé avant
X4-config ne reçoit ces fichiers qu'en recréant son application.

## Développement local

\`nx serve ${appName}\` relaie les mêmes chemins par \`proxy.conf.mjs\`, avec
les cibles lues dans le fichier désigné par \`${ENV}DEV_PROXY_FILE\`, **hors du
produit** (forme : \`proxy.local.example.json\`). Différence connue : le proxy
de développement ne réécrit pas un \`Location\` absolu renvoyé par un service.
`;
}

export function renderDevProxy(table, prefix, profile) {
    const { devEntry } = relayProfile(profile);
    const { ENV } = relayNames(prefix);
    const services = table.map(({ service_id, path }) => ({
        service_id,
        path,
    }));
    return `// Généré par la coque extérieure (X4-config), possédé et scellé. Proxy du
// serveur de développement : même table de chemins et même forme d'amont que
// le relais nginx. Les cibles viennent du fichier désigné par
// ${ENV}DEV_PROXY_FILE, hors du produit ; sans lui, aucun service n'est relayé.
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVICES = ${JSON.stringify(services)};
const UPSTREAM = new RegExp(${JSON.stringify(UPSTREAM_PATTERN)});

function fail(message) {
    throw new Error('${ENV}DEV_PROXY ' + message);
}

export function devProxyConfig(file, productRoot) {
    // Sans fichier, le serveur de développement démarre sans relayer aucun
    // service : on avertit sans bloquer. Un fichier refusé, lui, bloque.
    if (!file) {
        process.stderr.write('${ENV}DEV_PROXY aucun service relayé : définir ${ENV}DEV_PROXY_FILE (voir proxy.local.example.json)\\n');
        return {};
    }
    const real = realpathSync(file);
    const inside = relative(realpathSync(productRoot), real);
    if (!inside.startsWith('..' + sep) && inside !== '..')
        fail('FILE_INSIDE_PRODUCT');
    let targets;
    try {
        targets = JSON.parse(readFileSync(real, 'utf8'));
    } catch {
        fail('FILE_UNREADABLE');
    }
    if (!targets || typeof targets !== 'object' || Array.isArray(targets)) fail('FILE_INVALID');
    const known = new Set(SERVICES.map((service) => service.service_id));
    for (const key of Object.keys(targets)) if (!known.has(key)) fail('UNKNOWN_SERVICE ' + key.replace(/[^a-z0-9-]/g, '?'));
    const config = {};
    for (const { service_id, path } of SERVICES) {
        const upstream = targets[service_id];
        if (typeof upstream !== 'string' || !UPSTREAM.test(upstream)) fail('INVALID ' + service_id);
        const url = new URL(upstream);
        config[path] = {
${devEntry}
        };
    }
    return config;
}

const here = dirname(fileURLToPath(import.meta.url));
export default devProxyConfig(process.env.${ENV}DEV_PROXY_FILE, resolve(here, '..', '..'));
`;
}

export function renderDevProxyExample(table) {
    return (
        JSON.stringify(
            Object.fromEntries(
                table.map((entry, index) => [
                    entry.service_id,
                    `http://localhost:${8001 + index}/`,
                ])
            ),
            null,
            4
        ) + '\n'
    );
}

// Fichiers du relais pour une coque extérieure avec session, au profil de la
// coque (OBLIGATOIRE : absent ou inconnu, refusé).
export function renderExternalRelayFiles({ appName, config, prefix, profile }) {
    relayProfile(profile);
    const table = relayServiceTable(config, prefix);
    return {
        table,
        files: {
            [RELAY_FILES.template]: renderNginxTemplate(table, prefix),
            [RELAY_FILES.headers]: renderSecurityHeaders(),
            [relayEnvshPath(prefix)]: renderUpstreamsEnvsh(table, prefix),
            [RELAY_FILES.readme]: renderRelayReadme({
                appName,
                table,
                prefix,
                profile,
            }),
            [RELAY_FILES.endpoints]: renderRelayEndpoints(table, profile),
            [RELAY_FILES.devProxy]: renderDevProxy(table, prefix, profile),
            [RELAY_FILES.devExample]: renderDevProxyExample(table),
        },
    };
}
