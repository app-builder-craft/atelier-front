#!/usr/bin/env node
// X4-config : harnais du relais nginx (conception v3, § 6). Il rend le relais
// d'une coque extérieure fictive et le sert avec l'image officielle épinglée,
// par son entrypoint, exactement comme la commande de référence du README. Un
// second conteneur de la même image joue le service fictif et renvoie ce
// qu'il reçoit. Réseau utilisateur Docker dédié ; aucune adresse réelle.
// Usage : node check-nginx-relay.mjs [--mutations]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
    chmod,
    mkdir,
    mkdtemp,
    readFile,
    rm,
    writeFile,
} from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import { escapeRegExp, signatureName } from './core/atelier-signature.mjs';
import { relayEnvshPath } from './core/external-application-paths.mjs';
import { prefixInitials, productForms } from './core/product-identity.mjs';
import { coqueRoot } from './core/socle-names.mjs';
import { renderAngularPwaShell } from './renderers/angular-pwa-shell-renderer.mjs';
import {
    EXTERNAL_CSP_HEADER_PATH,
    externalCspHeader,
} from './renderers/external-content-security-policy.mjs';
import {
    RELAY_FILES,
    nginxImage,
    relayServiceTable,
} from './renderers/external-relay-renderer.mjs';
import { renderReactSpaShell } from './renderers/react-spa-shell-renderer.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';

// Préfixe du produit fictif du harnais : les initiales de son appli, comme le
// préfixe proposé par défaut. Les fonctions exportées prennent le préfixe du
// produit servi (harnais du navigateur) ; par défaut, celui-ci.
const APP = 'relay-harness';
export const HARNESS_PREFIX = prefixInitials(APP);
const forms = productForms(HARNESS_PREFIX);
// Script d'entrée du relais : source unique, `core/external-application-paths.mjs`.
const envshName = (prefix) => {
    const path = relayEnvshPath(prefix);
    return path.slice(path.lastIndexOf('/') + 1);
};
const ENVSH = envshName(HARNESS_PREFIX);
const filterOf = (prefix) => `^${productForms(prefix).env}`;
const FILTER = filterOf(HARNESS_PREFIX);
const SECRET = signatureName('harness-secret');
// Dossier de l'hôte qui porte les fichiers montés dans le dossier nginx du
// produit : un nom neutre, sans lien avec la signature ni le préfixe.
export const HOST_CONF = 'nginx-conf';
const BUNDLE = '/main-ABC123.js';

function docker(args, { timeout = 60_000 } = {}) {
    const result = spawnSync('docker', args, { encoding: 'utf8', timeout });
    return {
        status: result.status,
        timedOut: Boolean(result.error) || result.signal !== null,
        output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
    };
}

function ok(args, options) {
    const result = docker(args, options);
    assert.equal(result.status, 0, `docker ${args[0]} ${args[1] ?? ''}`);
    return result.output.trim();
}

export function get(port, path, headers = {}) {
    return new Promise((done, fail) => {
        const sent = request(
            { host: '127.0.0.1', port, path, headers, method: 'GET' },
            (response) => {
                let body = '';
                response.setEncoding('utf8');
                response.on('data', (chunk) => (body += chunk));
                response.on('end', () => {
                    const all = {};
                    for (let i = 0; i < response.rawHeaders.length; i += 2) {
                        const name = response.rawHeaders[i].toLowerCase();
                        (all[name] ??= []).push(response.rawHeaders[i + 1]);
                    }
                    done({ status: response.statusCode, headers: all, body });
                });
            }
        );
        sent.on('error', fail);
        sent.end();
    });
}

// Coque à session rendue par profil (lot 2, étape D, commit 13 : la coque
// React porte son relais et sa politique).
const SHELL_RENDERERS = Object.freeze({
    'angular-pwa': renderAngularPwaShell,
    'react-spa': renderReactSpaShell,
});

// Fichiers du relais et site statique fictif, lus dans la coque rendue du
// profil : gabarit, en-têtes, script d'entrée et politique servie.
export async function relayFixture({
    prefix = HARNESS_PREFIX,
    profile = 'angular-pwa',
} = {}) {
    assert.ok(Object.hasOwn(SHELL_RENDERERS, profile), `profil ${profile}`);
    const data = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    try {
        const experience = data.design.experiences[0];
        const shell = await SHELL_RENDERERS[profile]({
            design: data.design,
            experienceId: experience.id,
            appName: APP,
            designPath: 'design/observatory.json',
            designSha256: 'a'.repeat(64),
            externalWorkspace: true,
            prefix,
        });
        const table = relayServiceTable(
            sessionRenderConfiguration(data.design, experience),
            prefix
        );
        // Lot 2 (V5.1) : le rendu est relatif au produit ; les fichiers du
        // relais vivent dans la coque. Un fichier absent du rendu est un refus
        // nommé, jamais un `undefined` écrit plus loin.
        const owned = (path) => {
            const content = shell.files[`${coqueRoot(APP)}/${path}`];
            assert.equal(
                typeof content,
                'string',
                `relay file missing from the rendered shell: ${path}`
            );
            return content;
        };
        return {
            table,
            prefix,
            files: {
                template: owned(RELAY_FILES.template),
                headers: owned(RELAY_FILES.headers),
                envsh: owned(relayEnvshPath(prefix)),
                csp: owned(EXTERNAL_CSP_HEADER_PATH),
            },
        };
    } finally {
        await rm(data.root, { recursive: true, force: true });
    }
}

const FAKE_SERVICE = `server {
    listen 8000;
    default_type text/plain;
    location = /ok { add_header Cache-Control "max-age=60"; return 200 "ok"; }
    location = /nocache { return 200 "nocache"; }
    location = /redirect { return 302 http://svc:8000/x; }
    location = /cookie { add_header Set-Cookie "s=1; Path=/"; return 200 "cookie"; }
    location / {
        return 200 "path=$request_uri|host=$http_host|xfp=$http_x_forwarded_proto|xfh=$http_x_forwarded_host|xff=$http_x_forwarded_for|xfprefix=$http_x_forwarded_prefix|connection=$http_connection|protocol=$server_protocol";
    }
}
`;

export async function stage(
    root,
    files,
    { envshMode = 0o755, prefix = HARNESS_PREFIX } = {}
) {
    const ENVSH = envshName(prefix);
    await mkdir(join(root, 'templates'), { recursive: true });
    await mkdir(join(root, HOST_CONF), { recursive: true });
    await mkdir(join(root, 'html'), { recursive: true });
    await mkdir(join(root, 'svc'), { recursive: true });
    await writeFile(
        join(root, 'templates', 'default.conf.template'),
        files.template
    );
    await writeFile(
        join(root, HOST_CONF, 'content-security-policy.conf'),
        files.csp
    );
    await writeFile(
        join(root, HOST_CONF, 'security-headers.conf'),
        files.headers
    );
    await writeFile(join(root, ENVSH), files.envsh);
    await chmod(join(root, ENVSH), envshMode);
    await writeFile(join(root, 'svc', 'default.conf'), FAKE_SERVICE);
    for (const [name, text] of Object.entries({
        'index.html': '<!doctype html><title>relay</title>',
        'sw.js': 'self.addEventListener("fetch", () => undefined);',
        'manifest.webmanifest': '{}',
        [BUNDLE.slice(1)]: 'export {};',
    }))
        await writeFile(join(root, 'html', name), text);
}

// Arguments de la commande de référence (README), sans -p ni nom.
function relayArgs(
    root,
    env,
    { mountEnvsh = true, prefix = HARNESS_PREFIX } = {}
) {
    const ENVSH = envshName(prefix);
    const forms = productForms(prefix);
    return [
        ...Object.entries(env).flatMap(([key, value]) => [
            '--env',
            `${key}=${value}`,
        ]),
        '-v',
        `${root}/templates:/etc/nginx/templates:ro`,
        '-v',
        `${root}/${HOST_CONF}/content-security-policy.conf:${forms.nginxDir}content-security-policy.conf:ro`,
        '-v',
        `${root}/${HOST_CONF}/security-headers.conf:${forms.nginxDir}security-headers.conf:ro`,
        ...(mountEnvsh
            ? ['-v', `${root}/${ENVSH}:/docker-entrypoint.d/${ENVSH}:ro`]
            : []),
        '-v',
        `${root}/html:/usr/share/nginx/html:ro`,
    ];
}

// La racine d'un relais localisé négocie la langue (302). La disponibilité
// exige un vrai 200 sur le document du bundle que le banc va ouvrir.
export const relayIndexPath = (locale) =>
    locale ? '/' + locale + '/index.html' : '/index.html';

export async function waitReady(port, locale, requestIndex = get) {
    const path = relayIndexPath(locale);
    let last;
    for (let attempt = 0; attempt < 50; attempt += 1) {
        try {
            const response = await requestIndex(port, path);
            last = response.status;
            if (response.status === 200) return;
        } catch {
            // pas encore prêt
        }
        await new Promise((done) => setTimeout(done, 200));
    }
    throw new Error(
        `relais non prêt (${path}, dernier statut HTTP : ${last ?? 'aucun'})`
    );
}

// Adresses IPv6 des interfaces de l'hôte (Linux), une par ligne : adresse,
// rang, préfixe, portée, drapeaux, interface. Ailleurs (Mac), les interfaces
// de Docker vivent dans sa machine virtuelle : rien à lire.
async function hostAddresses() {
    try {
        return await readFile('/proc/net/if_inet6', 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return '';
        throw error;
    }
}

const addressEntries = (table) =>
    table
        .split('\n')
        .map((line) => line.trim().split(/\s+/))
        .filter((fields) => fields.length === 6)
        .map((fields) => ({
            name: fields[5],
            flags: Number.parseInt(fields[4], 16),
        }));

// Docker crée un pont et une interface par conteneur. Linux leur donne une
// adresse PROVISOIRE (IFA_F_TENTATIVE), puis la valide 1 à 2 s plus tard, une
// fois sûr qu'elle est unique (RFC 4862). Pour Chromium, cette validation est
// un changement de réseau : il coupe les connexions qu'il ouvre à cet instant
// (ERR_NETWORK_CHANGED), et la page en cours perd un module. Le relais n'est
// donc rendu qu'avec des adresses fixées. IFA_F_DADFAILED : le noyau a refusé
// l'adresse, elle ne changera plus.
const IFA_F_TENTATIVE = 0x40;
const IFA_F_DADFAILED = 0x08;

export async function waitHostNetwork(known, readAddresses = hostAddresses) {
    let pending;
    for (let attempt = 0; attempt < 50; attempt += 1) {
        pending = addressEntries(await readAddresses()).filter(
            ({ name, flags }) =>
                !known.has(name) &&
                flags & IFA_F_TENTATIVE &&
                !(flags & IFA_F_DADFAILED)
        );
        if (pending.length === 0) return;
        await new Promise((done) => setTimeout(done, 200));
    }
    throw new Error(
        `réseau de l’hôte non fixé : ${pending.length} adresse(s) provisoire(s)`
    );
}

// Arrêt réel du relais (preuve hors ligne du service worker).
export function stopRelay(relay) {
    ok(['stop', relay]);
}

// Une session : réseau, service fictif, relais ; fermeture garantie.
// `relayArgs` (lot 2, étape D, commit 14) : arguments de plus du conteneur du
// relais (la preuve de session joint son faux serveur sur l'hôte).
export async function withRelay(
    root,
    variable,
    upstream,
    action,
    { prefix = HARNESS_PREFIX, locale, relayArgs: extraArgs = [] } = {}
) {
    const id = randomBytes(4).toString('hex');
    const network = signatureName(`relay-${id}`);
    const svc = signatureName(`svc-${id}`);
    const relay = signatureName(`relay-${id}`);
    const known = new Set(
        addressEntries(await hostAddresses()).map(({ name }) => name)
    );
    try {
        ok(['network', 'create', network]);
        ok([
            'run',
            '-d',
            '--name',
            svc,
            '--network',
            network,
            '--network-alias',
            'svc',
            '-v',
            `${root}/svc/default.conf:/etc/nginx/conf.d/default.conf:ro`,
            nginxImage(),
        ]);
        ok([
            'run',
            '-d',
            '--name',
            relay,
            '--network',
            network,
            '-p',
            '127.0.0.1::8080',
            ...extraArgs,
            ...relayArgs(
                root,
                {
                    NGINX_ENVSUBST_FILTER: filterOf(prefix),
                    [variable]: upstream,
                },
                { prefix }
            ),
            nginxImage(),
        ]);
        const port = Number(
            /:(\d+)$/.exec(ok(['port', relay, '8080/tcp']).split('\n')[0])[1]
        );
        await waitReady(port, locale);
        await waitHostNetwork(known);
        return await action(port, network, relay);
    } finally {
        docker(['rm', '-f', relay, svc]);
        docker(['network', 'rm', network]);
    }
}

const SECURITY = {
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
};

export async function runChecks(files, table) {
    const results = {};
    const check = async (name, run) => {
        try {
            await run();
            results[name] = 'PASS';
        } catch (error) {
            results[name] = `FAIL ${String(error.message).split('\n')[0]}`;
        }
    };
    const root = await mkdtemp(join(tmpdir(), signatureName('nginx-relay-')));
    const [service] = table;
    const prefix = service.path;
    try {
        await stage(root, files);
        await withRelay(
            root,
            service.variable,
            'http://svc:8000/',
            async (port, network) => {
                await check('5-nginx-t-via-entrypoint', async () => {
                    const result = docker(
                        [
                            'run',
                            '--rm',
                            '--network',
                            network,
                            ...relayArgs(root, {
                                NGINX_ENVSUBST_FILTER: FILTER,
                                [service.variable]: 'http://svc:8000/',
                            }),
                            nginxImage(),
                            'nginx',
                            '-t',
                        ],
                        { timeout: 30_000 }
                    );
                    assert.equal(
                        result.status,
                        0,
                        result.output.split('\n').slice(-3).join(' ')
                    );
                });
                await check('1-header-matrix', async () => {
                    const expected = {
                        '/': 'no-cache',
                        '/index.html': 'no-cache',
                        '/sw.js': 'no-cache',
                        '/manifest.webmanifest': 'no-cache',
                        [BUNDLE]: 'public, max-age=31536000, immutable',
                        '/enter': 'no-cache',
                        [`${prefix}ok`]: 'max-age=60',
                        [`${prefix}nocache`]: undefined,
                        [`${prefix}x.css`]: undefined,
                        '/api/zzz': undefined,
                        '/api': 'no-cache',
                    };
                    for (const [path, cache] of Object.entries(expected)) {
                        const response = await get(port, path);
                        const headers = response.headers;
                        // Politique exacte, une seule fois : le service worker
                        // prend la sienne dans les en-têtes de /sw.js.
                        assert.deepEqual(
                            headers['content-security-policy'],
                            [externalCspHeader(HARNESS_PREFIX, 'angular-pwa')],
                            path
                        );
                        assert.equal(
                            headers['cross-origin-opener-policy']?.[0],
                            'same-origin',
                            path
                        );
                        for (const [name, value] of Object.entries(SECURITY))
                            assert.deepEqual(
                                headers[name],
                                [value],
                                `${path} ${name}`
                            );
                        assert.match(
                            headers['permissions-policy']?.[0] ?? '',
                            /^accelerometer=\(\)/,
                            path
                        );
                        assert.deepEqual(
                            headers['cache-control'] ?? [],
                            cache === undefined ? [] : [cache],
                            `${path} cache-control`
                        );
                        if (path === '/api/zzz' || path === '/api')
                            assert.equal(response.status, 404, path);
                        if (path === '/sw.js') {
                            assert.equal(response.status, 200, path);
                            assert.match(
                                headers['content-type']?.[0] ?? '',
                                /^(?:application|text)\/javascript\b/,
                                path
                            );
                        }
                        if (path === `${prefix}x.css`)
                            assert.match(
                                response.body,
                                /^path=\/x\.css\|/,
                                path
                            );
                        assert.equal(
                            headers.server?.[0],
                            'nginx',
                            `${path} server_tokens`
                        );
                    }
                });
                await check('2-upstream-receives', async () => {
                    const plain = await get(port, `${prefix}echo/a?b=1`);
                    assert.match(
                        plain.body,
                        /^path=\/echo\/a\?b=1\|host=svc:8000\|xfp=http\|xfh=127\.0\.0\.1\|xff=[0-9.]+\|xfprefix=\/api\/[a-z-]+\|connection=\|protocol=HTTP\/1\.1$/,
                        plain.body
                    );
                    const tls = await get(port, `${prefix}echo`, {
                        'X-Forwarded-Proto': 'https',
                    });
                    assert.match(tls.body, /\|xfp=https\|/);
                });
                await check('3-redirect-and-cookie', async () => {
                    const redirect = await get(port, `${prefix}redirect`);
                    assert.equal(redirect.status, 302);
                    assert.deepEqual(redirect.headers.location, [`${prefix}x`]);
                    const cookie = await get(port, `${prefix}cookie`);
                    assert.deepEqual(cookie.headers['set-cookie'], [
                        `s=1; Path=${prefix}`,
                    ]);
                });
                await check('6-relay-equivalence', async () => {
                    for (const [path, upstream] of [
                        [`${prefix}a/b`, '/a/b'],
                        [`${prefix}`, '/'],
                        [`${prefix}a.css?x=1`, '/a.css?x=1'],
                    ]) {
                        const response = await get(port, path);
                        assert.ok(echoes(response.body, upstream), path);
                    }
                });
            }
        );
        await withRelay(
            root,
            service.variable,
            'http://svc:8000/base/v1/',
            async (port) => {
                await check('2b-upstream-with-path', async () => {
                    const response = await get(port, `${prefix}echo`);
                    assert.match(response.body, /^path=\/base\/v1\/echo\|/);
                });
            }
        );
        await check('13-escaping-invariant-rendered', async () => {
            const rendered = ok(
                [
                    'run',
                    '--rm',
                    ...relayArgs(root, {
                        NGINX_ENVSUBST_FILTER: FILTER,
                        [service.variable]: 'http://svc:8000/',
                    }),
                    nginxImage(),
                    'sh',
                    '-c',
                    '/docker-entrypoint.sh nginx -t >/dev/null 2>&1; cat /etc/nginx/conf.d/default.conf',
                ],
                { timeout: 30_000 }
            );
            for (const name of [
                '$host',
                '$scheme',
                '$uri',
                `$${forms.snake}cache_control`,
                `$${forms.snake}forwarded_proto`,
                '$proxy_add_x_forwarded_for',
            ])
                assert.ok(rendered.includes(name), name);
            assert.equal(
                rendered.includes('${' + forms.env),
                false,
                'variable non substituée'
            );
            assert.ok(rendered.includes('proxy_pass http://svc:8000/;'));
        });
        // 4 : chaque échec arrête le conteneur (code non nul), nomme la
        // variable, n'écrit jamais la valeur.
        const failure = async (name, env, expected, options) => {
            await check(`4-${name}`, async () => {
                const result = docker(
                    [
                        'run',
                        '--rm',
                        ...relayArgs(root, env, options),
                        nginxImage(),
                    ],
                    { timeout: 30_000 }
                );
                assert.equal(
                    result.timedOut,
                    false,
                    'le conteneur ne s’est pas arrêté'
                );
                assert.notEqual(result.status, 0, 'code de sortie nul');
                assert.match(result.output, expected);
                assert.equal(
                    result.output.includes(SECRET),
                    false,
                    'valeur écrite'
                );
            });
        };
        const base = { NGINX_ENVSUBST_FILTER: FILTER };
        const v = service.variable;
        await failure(
            'credentials',
            { ...base, [v]: `http://user:${SECRET}@svc/` },
            new RegExp(`${v}_INVALID`)
        );
        await failure(
            'ftp',
            { ...base, [v]: `ftp://svc/${SECRET}/` },
            new RegExp(`${v}_INVALID`)
        );
        await failure(
            'https',
            { ...base, [v]: `https://svc/${SECRET}/` },
            new RegExp(`${v}_INVALID`)
        );
        await failure(
            'no-trailing-slash',
            { ...base, [v]: `http://svc:8000/${SECRET}` },
            new RegExp(`${v}_INVALID`)
        );
        await failure('missing', { ...base }, new RegExp(`${v}_MISSING`));
        await failure('empty', { ...base, [v]: '' }, new RegExp(`${v}_EMPTY`));
        await failure(
            'filter-absent',
            { [v]: 'http://svc:8000/' },
            new RegExp(escapeRegExp(`${forms.env}ENVSUBST_FILTER_INVALID`))
        );
        // Garde : un amont résolvable (127.0.0.1) pour que seul l'échec de la
        // garde puisse arrêter le conteneur.
        const resolvable = { ...base, [v]: 'http://127.0.0.1:8000/' };
        const guard = new RegExp(
            `unknown "${escapeRegExp(forms.snake)}upstreams_validated" variable`,
            'i'
        );
        await failure('envsh-not-mounted', resolvable, guard, {
            mountEnvsh: false,
        });
        await chmod(join(root, ENVSH), 0o644);
        await failure('envsh-not-executable', resolvable, guard);
        await chmod(join(root, ENVSH), 0o755);
        await rm(join(root, HOST_CONF, 'security-headers.conf'));
        await failure(
            '11-headers-file-absent',
            resolvable,
            /security-headers\.conf/
        );
    } finally {
        await rm(root, { recursive: true, force: true });
    }
    return results;
}

// Le service d'écho répond `path=<chemin reçu>|…` : comparaison exacte du
// préfixe, sans expression régulière (aucun métacaractère à échapper).
export const echoes = (body, upstream) =>
    typeof body === 'string' && body.startsWith(`path=${upstream}|`);

// Contre-mutations nommées : chacune doit faire échouer la vérification visée.
export const MUTATIONS = [
    [
        'retirer always',
        (f) => ({
            ...f,
            headers: f.headers.replace('"nosniff" always;', '"nosniff";'),
        }),
        '1-header-matrix',
    ],
    [
        'proxy_redirect off',
        (f) => ({
            ...f,
            template: f.template.replace(
                'proxy_http_version 1.1;',
                'proxy_http_version 1.1;\n        proxy_redirect off;'
            ),
        }),
        '3-redirect-and-cookie',
    ],
    [
        '/ final non exigé',
        (f) => ({ ...f, envsh: f.envsh.replace(')*/$', ')*/?$') }),
        '4-no-trailing-slash',
    ],
    [
        '/api/ après la regex',
        (f) => ({
            ...f,
            template: f.template
                .replace('    "~^/api/" "";\n', '')
                .replace('immutable";\n', 'immutable";\n    "~^/api/" "";\n'),
        }),
        '1-header-matrix',
    ],
    [
        'entrée /api/ retirée',
        (f) => ({
            ...f,
            template: f.template.replace('    "~^/api/" "";\n', ''),
        }),
        '1-header-matrix',
    ],
    [
        'location = /api retirée',
        (f) => ({
            ...f,
            template: f.template.replace(
                '    location = /api {\n        return 404;\n    }\n',
                ''
            ),
        }),
        '1-header-matrix',
    ],
    [
        'add_header dans une location',
        (f) => ({
            ...f,
            template: f.template.replace(
                'try_files $uri /index.html;',
                'try_files $uri /index.html;\n        add_header X-Location-Probe "1";'
            ),
        }),
        '1-header-matrix',
    ],
    [
        'garde retirée',
        (f) => ({
            ...f,
            template: f.template.replace(
                new RegExp(
                    `^ {4}set \\$${escapeRegExp(forms.snake)}relay_guard .*\\n`,
                    'm'
                ),
                ''
            ),
        }),
        '4-envsh-not-executable',
    ],
    [
        'garde auto-référencée',
        (f) => ({
            ...f,
            template: f.template.replace(
                `set $${forms.snake}relay_guard`,
                `set $${forms.snake}upstreams_validated`
            ),
        }),
        '4-envsh-not-executable',
    ],
    [
        'valeur écrite',
        (f) => ({
            ...f,
            envsh: f.envsh.replace(
                `${forms.snake}fail "$1_INVALID"\n}`,
                `${forms.snake}fail "$1_INVALID $${forms.snake}value"\n}`
            ),
        }),
        '4-credentials',
    ],
    // Retirer `proxy_http_version 1.1` ou `Connection ""` est équivalent sur
    // nginx 1.31.8 (mesuré : l'amont reçoit déjà HTTP/1.1 sans `close`) ; les
    // deux lignes restent explicites contre un changement d'image.
];

async function main() {
    const { files, table } = await relayFixture();
    const results = await runChecks(files, table);
    let failed = 0;
    for (const [name, outcome] of Object.entries(results)) {
        console.log(
            `${outcome.startsWith('PASS') ? 'PASS' : 'FAIL'} nginx-relay/${name}${outcome === 'PASS' ? '' : ' ' + outcome.slice(5)}`
        );
        if (outcome !== 'PASS') failed += 1;
    }
    const only = process.argv
        .find((arg) => arg.startsWith('--mutation='))
        ?.slice('--mutation='.length);
    if (process.argv.includes('--mutations') || only)
        for (const [label, mutate, target] of MUTATIONS) {
            if (only && label !== only) continue;
            const mutated = await runChecks(mutate(files), table);
            const killed = mutated[target] !== 'PASS';
            console.log(
                `${killed ? 'PASS' : 'FAIL'} nginx-relay/mutation ${label} -> ${target} ${killed ? 'red' : 'still green'}`
            );
            if (!killed) failed += 1;
        }
    console.log(`nginx-relay image=${nginxImage()} failed=${failed}`);
    process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
