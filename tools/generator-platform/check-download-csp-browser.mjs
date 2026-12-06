#!/usr/bin/env node
// Lot 2, ADR 0109 (« Preuves ») : un fichier téléchargé est ENREGISTRÉ par
// l'aide du socle sous la CSP RÉELLE de la coque extérieure, dans Chromium.
// - Pour chaque domaine de la fixture de session, la lecture de fichier est
//   compilée et RENDUE par ce générateur ; son décodeur et l'aide
//   `saveDownloadedFile`, extraite de la façade rendue, sont transpilés tels
//   quels. Seul l'import du module de session du socle est redirigé vers sa
//   classe d'erreur, la seule chose que le décodeur en importe.
// - Un serveur Node local (127.0.0.1, port libre) sert la page, ses modules et
//   l'API sous l'en-tête `Content-Security-Policy` rendu par la MÊME source que
//   la coque (`externalCspHeader`).
// - Les DEUX piles (v1 § 12.7 ; lot 2, étape D, commit 13 : React y entre
//   avec sa politique) : l'aide est extraite de la façade rendue par la pile,
//   servie sous la politique de son profil.
// - Chromium (Playwright du verrou) clique. Attendus : un événement `download`
//   par domaine, au nom tiré de `filename*`, octets identiques ; un type de
//   média faux n'enregistre rien ; 0 `securitypolicyviolation` ; témoin de
//   l'écoute : un aperçu `blob:` est refusé par `img-src`.
// - `--mutations` : contre-épreuves. Sous une CSP qui bloque, la preuve
//   ROUGIT, et pour la cause attendue (`DOWNLOAD_CSP_MUTANTS`). Une
//   contre-épreuve verte, ou rouge pour une autre cause, fait échouer le
//   contrôle.
// Rien n'est écrit sur le disque : le compte rendu va sur la sortie standard.
// Usage : node tools/generator-platform/check-download-csp-browser.mjs [--mutations]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { compileListQueryV2ExecutionModel } from './core/list-query-v2-compiler.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { externalCspHeader } from './renderers/external-content-security-policy.mjs';
import { renderReactExternalListQuery } from './renderers/react-external-list-query.mjs';
import { pascalCase } from './renderers/shared.mjs';
import { FIXTURE_PREFIX } from './test-support/application-design-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import { entityFileDefinitions } from './test-support/session-file-fixture.mjs';

// Noms attendus, tirés de `filename*` (UTF-8) ; le repli ASCII `filename`
// diffère, donc un nom lu au mauvais endroit se voit.
export const DOWNLOAD_FILE_NAMES = Object.freeze({
    observatory: 'relevé €.png',
    'equipment-hire': 'contrat signé.pdf',
});

const SESSION_MODULE = '@fixture/session';
// Rendu de la lecture de fichier par profil : décodeur NEUTRE (le même pour
// les deux piles), aide d'enregistrement de la façade de la pile.
export const DOWNLOAD_PROFILES = Object.freeze({
    'angular-pwa': renderAngularExternalListQuery,
    'react-spa': renderReactExternalListQuery,
});
const SAVE_TIMEOUT_MS = 15_000;
const MUTANT_SAVE_TIMEOUT_MS = 5_000;
const NO_SAVE_WAIT_MS = 2_000;
const WITNESS_TIMEOUT_MS = 5_000;

// Remplace la valeur d'une directive présente UNE fois dans la politique.
export function replaceDirective(csp, name, value) {
    const parts = csp.split('; ');
    const sites = parts.flatMap((part, index) =>
        part.startsWith(`${name} `) ? [index] : []
    );
    assert.equal(
        sites.length,
        1,
        `directive ${name} : ${sites.length} site(s)`
    );
    parts[sites[0]] = `${name} ${value}`;
    return parts.join('; ');
}

// Contre-épreuves : la CSP réelle, modifiée pour bloquer, et la cause exacte
// attendue de l'échec, état du clic compris (`[clic : …]`, l'état posé par la
// page). `sandbox` sans `allow-downloads` bloque l'enregistrement LUI-MÊME :
// l'aide a été appelée (`saved:save-observatory`), sans violation signalée.
// Correction après les relecteurs A et B (A-8, B-2) : une sandbox qui
// bloquerait les scripts (`[clic : aucun]`) n'est plus cette cause.
// `connect-src 'none'` bloque la lecture du fichier : violation
// `connect-src`, l'aide n'est jamais appelée.
export const DOWNLOAD_CSP_MUTANTS = Object.freeze([
    Object.freeze({
        id: 'sandbox-sans-allow-downloads',
        csp: (csp) => `${csp}; sandbox allow-scripts allow-same-origin`,
        cause: /^aucun enregistrement : observatory \(violations : aucune\) \[clic : saved:save-observatory\]$/,
    }),
    Object.freeze({
        id: 'connect-src-none',
        csp: (csp) => replaceDirective(csp, 'connect-src', "'none'"),
        cause: /^aucun enregistrement : observatory \(violations : connect-src\) \[clic : aucun\]$/,
    }),
]);

const transpile = (source) =>
    ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
        reportDiagnostics: false,
    }).outputText;

// Page, modules et API, rendus par le générateur pour chaque domaine, au
// profil donné (OBLIGATOIRE).
export function renderDownloadAssets(profile) {
    assert.ok(
        Object.hasOwn(DOWNLOAD_PROFILES, profile ?? ''),
        `profil sans preuve du téléchargement : ${profile}`
    );
    assert.deepEqual(
        Object.keys(DOWNLOAD_FILE_NAMES),
        [...SESSION_FIXTURE_DOMAINS],
        'un nom attendu par domaine de la fixture'
    );
    const served = new Map([
        [
            '/session.js',
            {
                type: 'text/javascript',
                body: "export class InvalidPayloadError extends Error { constructor(path, expected) { super(path + ' ' + expected); this.name = 'InvalidPayloadError'; } }\n",
            },
        ],
    ]);
    const imports = [];
    const cases = [];
    const buttons = [];
    const contents = {};
    for (const [index, domain] of SESSION_FIXTURE_DOMAINS.entries()) {
        const backend = entityCommandContract(domain);
        const model = compileListQueryV2ExecutionModel({
            definition: entityFileDefinitions(backend, domain).retrieve,
            backendContractDocument: backend.document,
            backendContractUri: backend.uri,
            profile: 'external',
        });
        const [query] = model.queries;
        const { files } = DOWNLOAD_PROFILES[profile](model, {
            module: SESSION_MODULE,
            token: 'FIXTURE_SERVICE',
        });
        const decoder = transpile(files[`src/${query.id}.decoder.ts`]);
        const sessionImport = new RegExp(`(["'])${SESSION_MODULE}\\1`, 'g');
        assert.equal(
            decoder.match(sessionImport)?.length,
            1,
            `${domain} : un seul import du module de session`
        );
        served.set(`/${domain}/decoder.js`, {
            type: 'text/javascript',
            body: decoder.replace(sessionImport, "'/session.js'"),
        });
        const facade = files[`src/${query.id}.facade.ts`];
        const start = facade.indexOf('export function saveDownloadedFile(');
        const end = facade.indexOf('\n}\n', start);
        assert.ok(
            start >= 0 && end > start,
            `${domain} : aide rendue introuvable`
        );
        served.set(`/${domain}/save.js`, {
            type: 'text/javascript',
            body: transpile(facade.slice(start, end + 3)),
        });
        imports.push(
            `import { decode${pascalCase(query.id)}Response as decode${index} } from '/${domain}/decoder.js';`,
            `import { saveDownloadedFile as save${index} } from '/${domain}/save.js';`
        );
        cases.push(
            `'${domain}': [decode${index}, save${index}, '${query.id}']`
        );
        buttons.push(
            `<button id="save-${domain}" data-domain="${domain}" data-url="/api/${domain}/file">enregistrer</button>`,
            `<button id="wrong-${domain}" data-domain="${domain}" data-url="/api/${domain}/wrong">type faux</button>`
        );
        const bytes = Buffer.from(
            Array.from(
                { length: 4096 },
                (_, position) => (position * 7 + index) % 256
            )
        );
        contents[domain] = { media: query.transport.media_type, bytes };
        served.set(`/api/${domain}/file`, {
            type: query.transport.media_type,
            disposition: `attachment; filename="fallback-${index}.bin"; filename*=UTF-8''${encodeURIComponent(DOWNLOAD_FILE_NAMES[domain])}`,
            body: bytes,
        });
        served.set(`/api/${domain}/wrong`, {
            type: 'text/html',
            disposition: 'attachment; filename="wrong.html"',
            body: '<p>wrong</p>',
        });
    }
    served.set('/app.js', {
        type: 'text/javascript',
        body: `${imports.join('\n')}
const cases = { ${cases.join(', ')} };
for (const button of document.querySelectorAll('button[data-domain]')) {
    button.addEventListener('click', async () => {
        const [decode, save, fallback] = cases[button.dataset.domain];
        const response = await fetch(button.dataset.url);
        try {
            const file = decode({ status: response.status, body: await response.blob(), headers: response.headers });
            save(file, fallback);
            document.body.dataset.last = 'saved:' + button.id;
        } catch (error) {
            document.body.dataset.last = 'refused:' + button.id + ':' + error.name;
        }
    });
}
document.querySelector('#preview').addEventListener('click', () => {
    const image = document.createElement('img');
    image.src = URL.createObjectURL(new Blob(['x'], { type: 'image/png' }));
    document.body.append(image);
});
`,
    });
    served.set('/', {
        type: 'text/html; charset=utf-8',
        body: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>preuve</title><script type="module" src="/app.js"></script></head><body>${buttons.join('')}<button id="preview">aperçu</button></body></html>`,
    });
    return { served, contents };
}

// Sert les fichiers rendus sous `csp`, le temps de `run(base)`.
async function withServer(served, csp, run) {
    const server = createServer((request, response) => {
        const entry = served.get(new URL(request.url, 'http://x').pathname);
        if (!entry) {
            response.writeHead(404, { 'Content-Security-Policy': csp });
            response.end();
            return;
        }
        response.writeHead(200, {
            'Content-Type': entry.type,
            'Content-Security-Policy': csp,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
            ...(entry.disposition
                ? { 'Content-Disposition': entry.disposition }
                : {}),
        });
        response.end(entry.body);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        return await run(`http://127.0.0.1:${server.address().port}`);
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
}

const timedOut = (error, value) => {
    if (error?.name === 'TimeoutError') return value;
    throw error;
};

const directives = (violations) =>
    [...new Set(violations.map((entry) => entry.directive))].join(', ') ||
    'aucune';

// Le scénario dans une page neuve ; lève une erreur au message exact à la
// première attente non tenue.
async function scenario(browser, base, csp, contents, saveTimeout) {
    const context = await browser.newContext({ acceptDownloads: true });
    try {
        await context.addInitScript(() => {
            window.__violations = [];
            document.addEventListener('securitypolicyviolation', (event) =>
                window.__violations.push({
                    directive: event.effectiveDirective,
                    blocked: event.blockedURI,
                })
            );
        });
        const page = await context.newPage();
        const violations = () => page.evaluate(() => window.__violations);
        const landing = await page.goto(`${base}/`);
        if (landing.headers()['content-security-policy'] !== csp)
            throw new Error('CSP du document différente de la CSP servie');
        const downloads = [];
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const [download] = await Promise.all([
                page
                    .waitForEvent('download', { timeout: saveTimeout })
                    .catch((error) => timedOut(error, null)),
                page.click(`#save-${domain}`),
            ]);
            if (!download) {
                // État posé par la page au clic : l'aide a-t-elle été appelée ?
                const click = await page.evaluate(
                    () => document.body.dataset.last ?? 'aucun'
                );
                throw new Error(
                    `aucun enregistrement : ${domain} (violations : ${directives(await violations())}) [clic : ${click}]`
                );
            }
            const name = download.suggestedFilename();
            if (name !== DOWNLOAD_FILE_NAMES[domain])
                throw new Error(`nom enregistré : ${domain} : ${name}`);
            const saved = await readFile(await download.path());
            if (!saved.equals(contents[domain].bytes))
                throw new Error(`octets enregistrés : ${domain}`);
            downloads.push(`${domain} « ${name} » ${saved.length} octets`);
            const wrong = `wrong-${domain}`;
            const none = page
                .waitForEvent('download', { timeout: NO_SAVE_WAIT_MS })
                .then(
                    () => 'enregistré',
                    (error) => timedOut(error, 'aucun')
                );
            await page.click(`#${wrong}`);
            // Fin du clic : le fichier est refusé, ou enregistré à tort.
            await page.waitForFunction(
                (id) =>
                    document.body.dataset.last === `saved:${id}` ||
                    document.body.dataset.last?.startsWith(`refused:${id}:`),
                wrong
            );
            const last = await page.evaluate(() => document.body.dataset.last);
            if (
                !last.startsWith(`refused:${wrong}:`) ||
                (await none) !== 'aucun'
            )
                throw new Error(`type faux enregistré : ${domain} (${last})`);
        }
        const after = await violations();
        if (after.length > 0)
            throw new Error(
                `violations après les enregistrements : ${directives(after)}`
            );
        await page.click('#preview');
        const witness = await page
            .waitForFunction(() => window.__violations.length > 0, null, {
                timeout: WITNESS_TIMEOUT_MS,
            })
            .then(violations, (error) => timedOut(error, []));
        if (witness.length !== 1 || witness[0].directive !== 'img-src')
            throw new Error(
                `témoin de l'écoute : aperçu blob: non refusé par img-src (${directives(witness)})`
            );
        return downloads;
    } finally {
        await context.close();
    }
}

// Une pile : la preuve sous sa politique, puis ses contre-épreuves ; rend le
// nombre d'échecs.
async function proveProfile(browser, profile, mutations) {
    const { served, contents } = renderDownloadAssets(profile);
    const csp = externalCspHeader(FIXTURE_PREFIX, profile);
    let failures = 0;
    console.log(`${profile} ; CSP réelle : ${csp}`);
    try {
        const downloads = await withServer(served, csp, (base) =>
            scenario(browser, base, csp, contents, SAVE_TIMEOUT_MS)
        );
        console.log(
            `✔ ${profile} sous la CSP réelle : ${downloads.join(' ; ')} ; types faux refusés ; 0 violation ; témoin img-src`
        );
    } catch (error) {
        failures++;
        console.error(`✖ ${profile} sous la CSP réelle : ${error.message}`);
    }
    for (const mutant of mutations ? DOWNLOAD_CSP_MUTANTS : []) {
        const mutated = mutant.csp(csp);
        try {
            await withServer(served, mutated, (base) =>
                scenario(
                    browser,
                    base,
                    mutated,
                    contents,
                    MUTANT_SAVE_TIMEOUT_MS
                )
            );
            failures++;
            console.error(
                `✖ ${profile} contre-épreuve ${mutant.id} : SURVIVANTE, la preuve reste verte`
            );
        } catch (error) {
            if (mutant.cause.test(error.message))
                console.log(
                    `✔ ${profile} contre-épreuve ${mutant.id} : rouge (${error.message})`
                );
            else {
                failures++;
                console.error(
                    `✖ ${profile} contre-épreuve ${mutant.id} : cause inattendue (${error.message})`
                );
            }
        }
    }
    return failures;
}

async function main() {
    const mutations = process.argv.includes('--mutations');
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    let failures = 0;
    try {
        console.log(`Chromium ${browser.version()}`);
        for (const profile of Object.keys(DOWNLOAD_PROFILES))
            failures += await proveProfile(browser, profile, mutations);
    } finally {
        await browser.close();
    }
    const profiles = Object.keys(DOWNLOAD_PROFILES).length;
    console.log(
        `${failures === 0 ? '✔' : '✖'} téléchargement sous la CSP réelle, ${profiles} pile(s) : ${failures} échec(s)${mutations ? `, ${DOWNLOAD_CSP_MUTANTS.length * profiles} contre-épreuve(s)` : ''}`
    );
    process.exitCode = failures === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
