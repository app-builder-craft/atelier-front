#!/usr/bin/env node
// Deux produits fictifs, leurs bundles et leur politique, servis par nginx.
// Usage : node tools/generator-platform/check-session-language.mjs
//          [--mutations | --drop TRAJET | --development]
// NGINX_BIN permet de jouer avec nginx natif sur une machine sans Docker.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
    cp,
    mkdtemp,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, expect } from '@playwright/test';
import { stage, waitReady, withRelay } from './check-nginx-relay.mjs';
import { STACKS } from './check-session-browser.mjs';
import { at } from './core/session-example.mjs';
import {
    loginResponse,
    setPointer,
} from './proof-support/session-browser-backend.mjs';
import { userInputs } from './proof-support/session-browser-pages.mjs';
import { languageStack } from './proof-support/session-language-product.mjs';
import { frameService, success } from './proof-support/frame-service.mjs';
import { frameSubject } from './proof-support/frame-subject.mjs';
import { createChallengeProduct } from './test-support/session-challenge-product.mjs';
import { nxTarget } from './test-support/native-product.mjs';
import {
    RELAY_FILES,
    relayServiceTable,
} from './renderers/external-relay-renderer.mjs';
import { EXTERNAL_CSP_HEADER_PATH } from './renderers/external-content-security-policy.mjs';
import { relayEnvshPath } from './core/external-application-paths.mjs';
import { sessionRenderConfiguration } from './core/application-design-session.mjs';

async function listen(handler, host = '127.0.0.1') {
    const server = createServer(handler);
    server.listen(0, host);
    await once(server, 'listening');
    return {
        port: server.address().port,
        close: () => {
            server.closeAllConnections();
            return new Promise((done) => server.close(done));
        },
    };
}

async function localRelay(binary, root, stack, backend, run) {
    const reserve = await listen();
    const port = reserve.port;
    await reserve.close();
    const { variable } = stack.table[0];
    const template = stack.relay.template
        .replace('listen 8080;', `listen 127.0.0.1:${port};`)
        .replace('/usr/share/nginx/html', `"${root}/html"`)
        .replace(
            /include [^;]*\/(content-security-policy|security-headers)\.conf;/g,
            'include "' + root + '/nginx-conf/$1.conf";'
        )
        .replaceAll('${' + variable + '}', `http://127.0.0.1:${backend.port}/`)
        .replace(/\$\{[A-Z_]+_UPSTREAMS_VALIDATED\}/, '1');
    await writeFile(
        join(root, 'nginx.conf'),
        `
        daemon off;
        pid nginx.pid;
        error_log stderr;
        events {}
        http {
            access_log off;
            types {
                text/html html; text/css css; text/javascript js mjs;
                image/svg+xml svg; application/json json; application/manifest+json webmanifest;
            }
            ${template}
        }
    `
    );
    const nginx = spawn(
        binary,
        ['-e', 'stderr', '-p', root, '-c', 'nginx.conf'],
        {
            stdio: 'inherit',
        }
    );
    const closed = once(nginx, 'exit');
    try {
        await Promise.race([
            waitReady(port, stack.sourceLocale),
            closed.then(([code]) => {
                throw new Error('nginx a quitté le banc : ' + code);
            }),
        ]);
        await run(port);
    } finally {
        nginx.kill();
        await closed;
    }
}

async function relay(stack, backend, run) {
    const root = await mkdtemp(join(tmpdir(), 'relais-langue-'));
    try {
        await stage(root, stack.relay, { prefix: stack.prefix });
        await rm(join(root, 'html'), { recursive: true, force: true });
        await cp(stack.build, join(root, 'html'), { recursive: true });
        if (process.env.NGINX_BIN)
            await localRelay(process.env.NGINX_BIN, root, stack, backend, run);
        else
            await withRelay(
                root,
                stack.table[0].variable,
                `http://host.docker.internal:${backend.port}/`,
                run,
                {
                    prefix: stack.prefix,
                    locale: stack.sourceLocale,
                    relayArgs: ['--add-host=host.docker.internal:host-gateway'],
                }
            );
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}

const other = (locale) => (locale === 'en' ? 'fr' : 'en');
const menuLabel = (locale) =>
    locale === 'en' ? 'Reference service' : 'Service de référence';
const REQUIRED = [
    'enter',
    'agree',
    'catalogue',
    'public-catalogue',
    'retrieve',
    'refresh',
    'signal',
    'revoke',
];
const CHALLENGE = ['challenge-enter', 'challenge-repeat', 'challenge-check'];
const HOST =
    process.platform === 'linux' && !process.env.NGINX_BIN
        ? '0.0.0.0'
        : '127.0.0.1';
const PROFILES = process.argv.includes('--stack')
    ? process.argv[process.argv.indexOf('--stack') + 1]
    : undefined;
const DROP = process.argv.includes('--drop')
    ? process.argv[process.argv.indexOf('--drop') + 1]
    : undefined;
const keyOf = (method, path) => method + ' ' + path;
const rawLanguage = (request) =>
    request.headersDistinct['accept-language'] ?? [];
const MUTATIONS = process.argv.includes('--mutations');
const DEVELOPMENT = process.argv.includes('--development');

function languageCheck(requests, role, locale) {
    const found = requests.filter((call) => call.role === role);
    assert.ok(found.length, role + ' absent');
    for (const call of found)
        assert.deepEqual(call.language, [locale], role + ' Accept-Language');
}

async function stripLanguage(page, role, roleOf) {
    await page.route('**/api/**', (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(
            /^\/api\/[^/]+/,
            ''
        );
        const headers = request.headers();
        if (roleOf(request.method(), path) === role)
            headers['accept-language'] = undefined;
        return route.continue({ headers });
    });
}

async function directBackend(stack) {
    const operations = new Map(
        stack.contract.operations.map(({ id, ...op }) => [
            id.slice(stack.domain.length + 1),
            op,
        ])
    );
    const retrieve = operations.get('retrieve');
    const fileType = retrieve.responses.find(({ status }) => status === 200)
        .body.media_type;
    const roleOf = (method, path) => {
        if (method === 'GET' && path === '/sessions') return 'refresh';
        if (method === 'GET' && path === '/sessions/signal') return 'signal';
        if (
            method === 'GET' &&
            new RegExp(
                '^' + retrieve.path.replace(/\{[^}]+\}/g, '[^/]+') + '$'
            ).test(path)
        )
            return 'retrieve';
        return REQUIRED.find((role) => {
            const op = operations.get(role);
            return op && keyOf(op.method, op.path) === keyOf(method, path);
        });
    };
    const inputs = userInputs(stack.fixture.enterInput);
    const requests = [];
    let legacy = false;
    let delay;
    let agreed = false;
    const { config, fixture } = stack;
    function projection(user, locale) {
        const wire = loginResponse({ fixture, config }, user);
        const body = wire.payload ?? wire;
        const [menu] = at(body, config.projection.menu_pointer);
        setPointer(menu, config.menu.label_pointer, menuLabel(locale));
        return { wire, body };
    }
    const backend = await listen(async (request, response) => {
        const path = new URL(request.url, 'http://local').pathname;
        const role = roleOf(request.method, path);
        const language = rawLanguage(request);
        const locale = legacy ? 'fr' : language[0] === 'en' ? 'en' : 'fr';
        const authorization = request.headers.authorization;
        const validator = request.headers['if-none-match'];
        requests.push({ role, language, authorization, validator });
        const token = authorization?.replace('Bearer jeton-', '');
        const json = (status, body) => {
            response.writeHead(status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'private, no-store',
                ...(legacy
                    ? {}
                    : { 'Content-Language': locale, Vary: 'Accept-Language' }),
            });
            response.end(JSON.stringify(body));
        };
        if (role === 'enter') {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const input = JSON.parse(Buffer.concat(chunks).toString());
            const user = Object.keys(inputs).find(
                (name) => JSON.stringify(inputs[name]) === JSON.stringify(input)
            );
            if (user) {
                if (user === 'etape') agreed = false;
                return json(200, projection(user, locale).wire);
            }
            return json(401, {});
        }
        if (role === 'public-catalogue') return json(200, stack.catalogue);
        if (
            !Object.hasOwn(inputs, token) &&
            !(role === 'retrieve' && retrieve.access.mode === 'public')
        )
            return json(401, {});
        if (role === 'retrieve') {
            response.writeHead(200, { 'Content-Type': fileType });
            return response.end('fichier fictif');
        }
        if (role === 'catalogue') return json(200, stack.catalogue);
        if (role === 'signal') {
            response.writeHead(200, { 'Content-Type': 'text/event-stream' });
            return response.write('event: relis\ndata:\n\n');
        }
        if (role === 'refresh') {
            await delay;
            const { body } = projection(
                agreed && token === 'etape' ? 'un' : token,
                locale
            );
            const tokenField = config.projection.token_pointer.slice(1);
            delete body[tokenField];
            const etag = '"' + locale + '"';
            response.setHeader('ETag', etag);
            if (validator === etag) {
                response.writeHead(304, {
                    'Cache-Control': 'private, no-store',
                    ...(legacy ? {} : { Vary: 'Accept-Language' }),
                });
                return response.end();
            }
            return json(200, body);
        }
        if (role === 'agree') agreed = true;
        if (role === 'revoke' || role === 'agree')
            return json(200, fixture.commandResult);
        return json(404, {});
    }, HOST);
    return {
        ...backend,
        requests,
        roleOf,
        legacy: (value) => {
            legacy = value;
        },
        delay: (value) => {
            delay = value;
        },
    };
}

async function browserCase(
    browser,
    origin,
    stack,
    backend,
    locale,
    { legacy = false, drop } = {}
) {
    const context = await browser.newContext({
        locale: other(locale),
        serviceWorkers: 'block',
    });
    const offset = backend.requests.length;
    backend.legacy(legacy);
    let release;
    try {
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        if (drop) await stripLanguage(page, drop, backend.roleOf);
        function calls(role, from = offset) {
            return backend.requests
                .slice(from)
                .filter((call) => call.role === role);
        }
        const seen = (role) =>
            expect
                .poll(() => calls(role).length, {
                    message: role,
                    timeout: 8000,
                })
                .toBeGreaterThan(0);
        const enterPath = stack.config.routes.find(
            ({ page_id }) => page_id === stack.config.reconnect_page_id
        ).path;
        const doc = await page.goto(origin + '/' + locale + enterPath);
        assert.match(
            doc.headers()['content-security-policy'],
            /connect-src 'self'/
        );
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        const button = (name) =>
            page.getByRole('button', { name, exact: true });
        const text = (fr, en) => (locale === 'fr' ? fr : en);
        const login = page.waitForResponse((response) => {
            const path = new URL(response.url()).pathname.replace(
                /^\/api\/[^/]+/,
                ''
            );
            return (
                backend.roleOf(response.request().method(), path) === 'enter'
            );
        });
        // Avec la relecture disponible, les droits et la session survivent au rechargement.
        await button(text('Utilisateur un', 'Test user un')).click();
        await seen('enter');
        languageCheck(calls('enter'), 'enter', locale);
        const entered = await login;
        assert.deepEqual(
            await entered.headerValues('vary'),
            legacy ? [] : ['Accept-Language']
        );
        assert.equal(
            await entered.headerValue('content-language'),
            legacy ? null : locale
        );
        await seen('refresh');
        languageCheck(calls('refresh'), 'refresh', locale);
        await expect(
            page
                .locator('#application-navigation')
                .getByText(menuLabel(legacy ? 'fr' : locale))
        ).toBeAttached();
        const address = '/catalogue?essai=1#atelier-content';
        await page.goto(origin + '/' + locale + address);
        await expect(
            page.getByRole('heading', {
                name: text('Catalogue de référence', 'Reference catalogue'),
            })
        ).toBeVisible();
        await seen('catalogue');
        await button('Public').click();
        await button(text('Fichier', 'File')).click();
        for (const role of [
            'public-catalogue',
            'retrieve',
            'refresh',
            'signal',
        ])
            await seen(role);
        const checked = (from, language, roles) => {
            for (const role of roles)
                languageCheck(calls(role, from), role, language);
        };
        checked(offset, locale, [
            'enter',
            'catalogue',
            'public-catalogue',
            'retrieve',
            'refresh',
            'signal',
        ]);
        assert.equal(calls('public-catalogue')[0].authorization, undefined);
        assert.ok(calls('catalogue')[0].authorization);
        if (!legacy && !drop) {
            const draft = page.getByRole('textbox', {
                name: text('Brouillon', 'Draft'),
            });
            await draft.click();
            await draft.fill('texte saisi');
            const link = page.locator(`a[hreflang="${other(locale)}"]`);
            const staying = page.waitForEvent('dialog').then(async (dialog) => {
                assert.equal(dialog.type(), 'beforeunload');
                await dialog.dismiss();
            });
            await Promise.all([staying, link.click()]);
            await expect(draft).toHaveValue('texte saisi');
            const start = backend.requests.length;
            backend.delay(
                new Promise((done) => {
                    release = done;
                })
            );
            page.once('dialog', (dialog) => dialog.accept());
            await link.click({ noWaitAfter: true });
            await page.waitForURL(origin + '/' + other(locale) + address);
            await expect(
                page
                    .locator('#application-navigation')
                    .getByText(menuLabel(locale))
            ).toHaveCount(0);
            await expect
                .poll(() => calls('refresh', start).length)
                .toBeGreaterThan(0);
            assert.equal(calls('refresh', start)[0].validator, undefined);
            assert.equal(
                calls('refresh', start)[0].authorization,
                calls('refresh')[0].authorization
            );
            release();
            await expect(
                page
                    .locator('#application-navigation')
                    .getByText(menuLabel(other(locale)))
            ).toBeAttached();
            await expect(
                page.getByRole('heading', {
                    name: text('Reference catalogue', 'Catalogue de référence'),
                })
            ).toBeVisible();
            for (const role of ['catalogue', 'signal'])
                await expect
                    .poll(() => calls(role, start).length)
                    .toBeGreaterThan(0);
            checked(start, other(locale), ['refresh', 'catalogue', 'signal']);
            assert.equal(calls('agree', start).length, 0);
        }
        const beforeLogout = backend.requests.length;
        await page
            .getByRole('button', {
                name: /^(Sign out|Se déconnecter|Déconnexion)$/i,
            })
            .click();
        await expect.poll(() => calls('revoke', beforeLogout).length).toBe(1);
        checked(beforeLogout, !legacy && !drop ? other(locale) : locale, [
            'revoke',
        ]);
        await page.goto(origin + '/' + locale + enterPath);
        await button(text('Utilisateur étape', 'Test user etape')).click();
        await button(text('Valider l’étape', 'Confirm step')).click();
        await seen('agree');
        checked(offset, locale, ['agree']);
    } finally {
        release?.();
        backend.delay(undefined);
        await context.close();
    }
}

async function challenge(browser, parent, { profile }) {
    const product = await createChallengeProduct(
        join(parent, 'challenge-' + profile),
        profile,
        { shape: 'account', mode: 'members' }
    );
    const result = await nxTarget(
        product.productRoot,
        product.app,
        DEVELOPMENT ? 'build:development' : 'build:production'
    );
    assert.equal(result.code, 0, result.output.slice(-5000));
    const subject = await frameSubject(product);
    const service = frameService(subject);
    const prefix = 'ns';
    const config = sessionRenderConfiguration(
        subject.design,
        subject.experience
    );
    const owned = (path) =>
        readFile(join(product.productRoot, 'apps', product.app, path), 'utf8');
    const stack = {
        prefix,
        sourceLocale: subject.locale,
        build: subject.build,
        table: relayServiceTable(config, prefix),
        relay: {
            template: await owned(RELAY_FILES.template),
            headers: await owned(RELAY_FILES.headers),
            csp: await owned(EXTERNAL_CSP_HEADER_PATH),
            envsh: await owned(relayEnvshPath(prefix)),
        },
    };
    assert.equal(stack.table.length, 1);
    const steps = [
        service.steps.enter,
        service.steps.repeat,
        service.steps.check,
    ];
    assert.ok(steps.every(Boolean));
    const roleOf = (method, path) =>
        CHALLENGE[
            steps.findIndex(
                (step) => step.path === path && step.method === method
            )
        ];
    const replies = [service.pending(), service.sent(), service.opened()];
    const statuses = [
        service.challengeStatus,
        success(steps[1]).status,
        config.producer.response_status,
    ];
    const requests = [];
    const backend = await listen((request, response) => {
        request.resume();
        const role = roleOf(
            request.method,
            new URL(request.url, 'http://local').pathname
        );
        const language = rawLanguage(request);
        requests.push({ role, language });
        const index = CHALLENGE.indexOf(role);
        if (index === -1) {
            response.writeHead(404);
            return response.end();
        }
        response.writeHead(statuses[index], {
            'Content-Type': 'application/json',
            'Content-Language': language[0] === 'en' ? 'en' : 'fr',
        });
        return response.end(JSON.stringify(replies[index]));
    }, HOST);
    try {
        await relay(stack, backend, async (port) => {
            const origin = 'http://127.0.0.1:' + port;
            async function visit(locale, drop) {
                const offset = requests.length;
                const context = await browser.newContext({
                    locale: other(locale),
                    serviceWorkers: 'block',
                });
                try {
                    const page = await context.newPage();
                    if (drop) await stripLanguage(page, drop, roleOf);
                    const doc = await page.goto(
                        origin + '/' + locale + subject.signIn.path
                    );
                    assert.match(
                        doc.headers()['content-security-policy'],
                        /connect-src 'self'/
                    );
                    async function click(role, locator) {
                        await locator.click();
                        await expect
                            .poll(() =>
                                requests
                                    .slice(offset)
                                    .some((call) => call.role === role)
                            )
                            .toBe(true);
                        languageCheck(requests.slice(offset), role, locale);
                    }
                    const form = page.locator('main form');
                    const submit = form.locator('button[type=submit]');
                    await form
                        .locator('[autocomplete=username]')
                        .fill(service.account('visitor'));
                    await form
                        .locator('[autocomplete=current-password]')
                        .fill(service.secret());
                    await click(CHALLENGE[0], submit);
                    await click(
                        CHALLENGE[1],
                        form.locator('button[type=button]')
                    );
                    await form
                        .locator('[autocomplete=one-time-code]')
                        .fill(service.code());
                    await click(CHALLENGE[2], submit);
                    await page.waitForURL(
                        origin + '/' + locale + subject.landing.path
                    );
                } finally {
                    await context.close();
                }
            }
            for (const locale of DEVELOPMENT
                ? ['fr']
                : DROP
                  ? ['en']
                  : ['en', 'fr'])
                await visit(locale, DROP);
            if (MUTATIONS)
                for (const role of CHALLENGE)
                    await assert.rejects(visit('en', role), {
                        message: new RegExp(role + ' Accept-Language'),
                    });
        });
        console.log(
            'PASS défi',
            profile,
            DEVELOPMENT
                ? 'source fr en développement'
                : MUTATIONS
                  ? CHALLENGE.length + ' mutations'
                  : ''
        );
    } finally {
        await backend.close();
    }
}

const parent = await realpath(
    await mkdtemp(join(tmpdir(), 'produits-langue-'))
);
let browser;
try {
    browser = await chromium.launch();
    const specs = STACKS.filter(
        ({ profile }) => !PROFILES || profile === PROFILES
    );
    assert.ok(
        specs.length && (!DROP || [...REQUIRED, ...CHALLENGE].includes(DROP))
    );
    const jobs =
        DEVELOPMENT || (DROP && CHALLENGE.includes(DROP))
            ? []
            : specs.map(async (spec) => {
                  const stack = await languageStack(parent, spec);
                  console.log(stack.profile, stack.native.join(', '));
                  const backend = await directBackend(stack);
                  try {
                      await relay(stack, backend, async (port) => {
                          const origin = `http://127.0.0.1:${port}`;
                          for (const locale of DROP ? ['en'] : ['en', 'fr'])
                              await browserCase(
                                  browser,
                                  origin,
                                  stack,
                                  backend,
                                  locale,
                                  { drop: DROP }
                              );
                          if (!DROP)
                              await browserCase(
                                  browser,
                                  origin,
                                  stack,
                                  backend,
                                  'en',
                                  { legacy: true }
                              );
                          if (MUTATIONS)
                              for (const role of REQUIRED)
                                  await assert.rejects(
                                      browserCase(
                                          browser,
                                          origin,
                                          stack,
                                          backend,
                                          'en',
                                          { drop: role }
                                      ),
                                      {
                                          message: new RegExp(
                                              role + ' Accept-Language'
                                          ),
                                      }
                                  );
                      });
                      console.log(
                          'PASS langue',
                          stack.profile,
                          MUTATIONS ? REQUIRED.length + ' mutations' : ''
                      );
                  } finally {
                      await backend.close();
                  }
              });
    if (!DROP || CHALLENGE.includes(DROP))
        jobs.push(...specs.map((spec) => challenge(browser, parent, spec)));
    await Promise.allSettled(jobs).then((results) => {
        const failures = results.filter(({ status }) => status === 'rejected');
        if (failures.length)
            throw new AggregateError(
                failures.map(({ reason }) => reason),
                'preuve des langues'
            );
    });
} finally {
    await browser?.close();
    await rm(parent, { recursive: true, force: true });
}
