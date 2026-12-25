// Parties sans navigateur ni Docker de la preuve de session en navigateur
// (`check-session-browser.mjs`, lot 2, étape D, commit 14). Oracles écrits
// ici :
// - les pages de référence n'emploient que l'API PUBLIQUE du socle
//   (`@socle/<app>`), jamais le stockage, le réseau, `window.open` ni
//   l'interne du socle ; une page par rôle, au module que la carte charge ;
// - le faux serveur rend la réponse de la fixture (enveloppe comprise) avec
//   un jeton propre à chaque utilisateur et les étapes posées ; il exige le
//   Bearer d'un jeton émis ; ses modes `expire` et `refuse-une` ;
// - S1 à S14 sont tous nommés : joués (listes statiques) ou non joués avec
//   leur raison ; le compte attendu en dérive.
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { rm } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

import {
    expectedResults,
    LANGUAGE_CASES,
    sessionBrowser,
    STACKS,
} from './check-session-browser.mjs';
import { checkThemeLogo } from './proof-support/session-browser-theme.mjs';
import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import {
    loginResponse,
    setPointer,
    startBackend,
} from './proof-support/session-browser-backend.mjs';
import {
    PAGE_TITLES,
    referencePages,
    userInputs,
} from './proof-support/session-browser-pages.mjs';
import {
    ALL_ENGINE_CASES,
    CHROMIUM_CASES,
    capturedRecord,
    MEASURES,
    NOT_PLAYED,
    sessionCases,
} from './proof-support/session-browser-scenarios.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';

const PAGES = Object.fromEntries(
    Object.keys(PAGE_TITLES).map((role, index) => [
        role,
        {
            id: `page_${String(index).padStart(16, '0')}`,
            composed: !['dashboard', 'restricted'].includes(role),
        },
    ])
);

test('les contextes de session négocient la langue source et gardent leurs options', () => {
    const browser = sessionBrowser({ newContext: (options) => options }, 'fr');
    assert.deepEqual(browser.newContext(), { locale: 'fr' });
    assert.deepEqual(browser.newContext({ colorScheme: 'light' }), {
        locale: 'fr',
        colorScheme: 'light',
    });
    assert.deepEqual(browser.newContext({ locale: 'en' }), { locale: 'en' });
});

test('S1 à S14 : chacun joué (listes statiques) ou nommé non joué avec sa raison ; compte dérivé', () => {
    assert.ok(CHROMIUM_CASES.includes('RV4'));
    const named = [
        ...CHROMIUM_CASES,
        ...ALL_ENGINE_CASES,
        ...Object.keys(NOT_PLAYED),
    ].map((name) => name.replace(/[- ].*$/, ''));
    for (let index = 1; index <= 14; index += 1)
        assert.ok(named.includes(`S${index}`), `S${index} absent`);
    for (const name of MEASURES)
        assert.ok(ALL_ENGINE_CASES.includes(name), `${name} hors des moteurs`);
    assert.equal(
        expectedResults(STACKS, ['chromium', 'firefox', 'webkit']),
        2 *
            (CHROMIUM_CASES.length +
                LANGUAGE_CASES.length +
                3 +
                3 * ALL_ENGINE_CASES.length +
                // Connexion directe, puis témoins du défi et sans session.
                10 +
                34),
        'compte des résultats'
    );
    assert.equal(
        expectedResults(STACKS.slice(1), ['firefox']),
        ALL_ENGINE_CASES.length
    );
});

test('pages de référence : API publique du socle seulement, une par rôle, deux piles', () => {
    const enterInput = { identity: 'demo', passphrase: 'phrase' };
    for (const profile of ['angular-pwa', 'react-spa']) {
        const files = referencePages({
            profile,
            app: 'app',
            pages: PAGES,
            enterInput,
            rotateInput: {
                current_secret: 'a',
                next_secret: 'b',
                confirmation: 'b',
            },
        });
        assert.equal(
            Object.keys(files).length,
            Object.keys(PAGES).length * (profile === 'angular-pwa' ? 2 : 1)
        );
        for (const [path, content] of Object.entries(files)) {
            assert.match(
                path,
                profile === 'react-spa'
                    ? /^libs\/app-interface\/src\/pages\/page_\d{16}\/page\.tsx$/
                    : /^libs\/app-interface\/src\/pages\/page_\d{16}\/page\.component\.(?:ts|html)$/,
                'module de page hors de la carte'
            );
            for (const forbidden of [
                /sessionStorage|localStorage|indexedDB|document\.cookie/,
                /fetch\(|XMLHttpRequest|HttpClient/,
                /window\.open|opener/,
                /@socle-coque|from '\.\.\/|\/src\/session/,
            ])
                assert.doesNotMatch(
                    content,
                    forbidden,
                    `${path} : ${forbidden}`
                );
            const imports = [...content.matchAll(/from '([^']+)'/g)].map(
                (match) => match[1]
            );
            assert.ok(
                imports.every((name) =>
                    ['react', '@angular/core', '@socle/app'].includes(name)
                ),
                `${path} : ${imports}`
            );
        }
        const enter = Object.entries(files).find(([path]) =>
            path.includes(PAGES.enter.id)
        )[1];
        for (const user of ['demo-un', 'demo-deux', 'demo-etape'])
            assert.ok(enter.includes(`"${user}"`), user);
    }
    assert.throws(
        () =>
            referencePages({
                profile: 'vue',
                app: 'app',
                pages: PAGES,
                enterInput,
            }),
        /profil sans pages de référence/
    );
});

test('les entrées restent des données dans la page TSX de connexion', () => {
    const value = '\'"}</section>';
    const files = referencePages({
        profile: 'react-spa',
        app: 'app',
        pages: { enter: PAGES.enter },
        enterInput: { identity: value },
    });
    const [source] = Object.values(files);
    const page = ts.createSourceFile(
        'page.tsx',
        source,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX
    );
    assert.deepEqual(page.parseDiagnostics, []);
    const users = page.statements
        .flatMap((statement) =>
            ts.isVariableStatement(statement)
                ? [...statement.declarationList.declarations]
                : []
        )
        .find((declaration) => declaration.name.getText() === 'USERS');
    assert.deepEqual(
        JSON.parse(users.initializer.expression.getText()),
        userInputs({ identity: value })
    );
    const handlers = [];
    function visit(node) {
        if (ts.isJsxAttribute(node) && node.name.getText() === 'onClick')
            handlers.push(node.initializer.expression.getText());
        ts.forEachChild(node, visit);
    }
    visit(page);
    assert.deepEqual(handlers, ['() => login(user)']);
});

test('entrées de connexion : trois utilisateurs, seul le premier champ texte change', () => {
    const inputs = userInputs({ identity: 'demo', passphrase: 'phrase', n: 1 });
    assert.deepEqual(Object.keys(inputs), ['un', 'deux', 'etape']);
    assert.deepEqual(inputs.deux, {
        identity: 'demo-deux',
        passphrase: 'phrase',
        n: 1,
    });
    assert.throws(() => userInputs({ n: 1 }), /sans champ texte/);
});

test('faux serveur : réponse de la fixture par utilisateur, étapes posées, enveloppe gardée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const data = await createApplicationSessionFixture({ domain });
        t.after(() => rm(data.root, { recursive: true, force: true }));
        const config = sessionRenderConfiguration(
            data.design,
            data.design.experiences[0]
        );
        const fixture = data;
        const read = (wire, pointer) => {
            const enveloped =
                wire !== data.sessionResult &&
                'payload' in wire &&
                domain === 'observatory';
            let node = enveloped ? wire.payload : wire;
            for (const part of pointer.split('/').slice(1)) node = node[part];
            return node;
        };
        for (const user of ['un', 'deux', 'etape']) {
            const wire = loginResponse({ fixture, config }, user);
            assert.equal(
                read(wire, config.projection.token_pointer),
                `jeton-${user}`,
                `${domain} jeton`
            );
            for (const stage of config.stages) {
                const due =
                    user === 'etape' &&
                    stage.completion.effect === 'acknowledge';
                const value = read(wire, stage.predicate.pointer);
                const pending =
                    stage.predicate.operator === 'is-null'
                        ? value === null
                        : value === true;
                assert.equal(pending, due, `${domain} ${user} ${stage.id}`);
            }
        }
        assert.equal(
            'payload' in loginResponse({ fixture, config }, 'un'),
            'payload' in data.wireResponse,
            `${domain} : enveloppe`
        );
    }
    assert.throws(() => setPointer({ a: {} }, '/a/b/c', 1), /pointeur absent/);
});

const call = (port, method, path, { body, authorization } = {}) =>
    new Promise((done, fail) => {
        const sent = request(
            {
                host: '127.0.0.1',
                port,
                method,
                path,
                headers: {
                    'Content-Type': 'application/json',
                    ...(authorization ? { Authorization: authorization } : {}),
                },
            },
            (response) => {
                let text = '';
                response.setEncoding('utf8');
                response.on('data', (chunk) => (text += chunk));
                response.on('end', () =>
                    done({ status: response.statusCode, text })
                );
            }
        );
        sent.on('error', fail);
        sent.end(body === undefined ? undefined : JSON.stringify(body));
    });

test('faux serveur : Bearer d’un jeton émis exigé ; modes expire et refuse-une ; journal', async (t) => {
    const domain = 'observatory';
    const data = await createApplicationSessionFixture({ domain });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const config = sessionRenderConfiguration(
        data.design,
        data.design.experiences[0]
    );
    const backend = await startBackend({
        domain,
        contract: data.contract,
        config,
        fixture: data,
        catalogue: { items: [] },
        host: '127.0.0.1',
    });
    t.after(() => backend.close());
    const op = (role) =>
        data.contract.operations.find(
            (entry) => entry.id === `${domain}-${role}`
        );
    const inputs = userInputs(data.enterInput);
    assert.equal(
        (
            await call(backend.port, 'POST', op('enter').path, {
                body: { identity: 'x' },
            })
        ).status,
        401
    );
    assert.equal(
        (
            await call(backend.port, 'POST', op('enter').path, {
                body: inputs.un,
            })
        ).status,
        200
    );
    const catalogue = op('catalogue');
    assert.equal(
        (await call(backend.port, catalogue.method, catalogue.path)).status,
        401,
        'sans Bearer'
    );
    assert.equal(
        (
            await call(backend.port, catalogue.method, catalogue.path, {
                authorization: 'Bearer jeton-deux',
            })
        ).status,
        401,
        'jeton non émis'
    );
    assert.equal(
        (
            await call(backend.port, catalogue.method, catalogue.path, {
                authorization: 'Bearer jeton-un',
            })
        ).status,
        200
    );
    backend.setMode('refuse-une');
    assert.equal(
        (
            await call(backend.port, catalogue.method, catalogue.path, {
                authorization: 'Bearer jeton-un',
            })
        ).status,
        403
    );
    assert.equal(
        (
            await call(backend.port, catalogue.method, catalogue.path, {
                authorization: 'Bearer jeton-un',
            })
        ).status,
        200,
        'refuse-une : une seule fois'
    );
    backend.setMode('expire');
    assert.equal(
        (
            await call(backend.port, catalogue.method, catalogue.path, {
                authorization: 'Bearer jeton-un',
            })
        ).status,
        401
    );
    assert.throws(() => backend.setMode('autre'), /mode inconnu/);
    assert.deepEqual(
        backend.requests.map((entry) => entry.role),
        [
            'enter',
            'enter',
            'catalogue',
            'catalogue',
            'catalogue',
            'catalogue',
            'catalogue',
            'catalogue',
        ]
    );
});

test('câblage : script exact, gate obligatoire hors check:all, étape de CI après les navigateurs', async () => {
    const { readFileSync } = await import('node:fs');
    const { parse } = await import('yaml');
    const { REQUIRED_STANDALONE_SCRIPTS } =
        await import('../check-ci-wiring.mjs');
    const { scripts } = JSON.parse(
        readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
    );
    assert.equal(
        scripts['check:session-browser'],
        'node tools/generator-platform/check-session-browser.mjs'
    );
    assert.ok(REQUIRED_STANDALONE_SCRIPTS.includes('check:session-browser'));
    assert.ok(!scripts['check:all'].includes('check:session-browser'));
    const steps = Object.values(
        parse(
            readFileSync(
                new URL('../../.github/workflows/ci.yml', import.meta.url),
                'utf8'
            )
        ).jobs['e2e-smoke'].steps
    );
    const at = (run) => steps.findIndex((step) => step.run === run);
    const chromium = at('bunx playwright install chromium --with-deps');
    const others = at('bunx playwright install firefox webkit --with-deps');
    const proof = at('bun run check:session-browser');
    assert.ok(
        chromium >= 0 && others > chromium && proof > others,
        'après les trois moteurs du job'
    );
    assert.equal(steps[proof].if, undefined, 'jouée à chaque exécution');
    assert.equal(steps[proof]['continue-on-error'], undefined);
});

test('RV1 à RV3 : le serveur applique le contrat, le Bearer et les erreurs de révocation', async (t) => {
    const domain = 'observatory';
    const data = await createApplicationSessionFixture({ domain });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const config = sessionRenderConfiguration(
        data.design,
        data.design.experiences[0]
    );
    const operation_id = domain + '-revoke';
    config.logout_operation_ref = {
        operation_id,
        contract_id: data.contract.contract.id,
    };
    data.contract.operations.push({
        id: operation_id,
        method: 'POST',
        path: '/revoke',
    });
    const backend = await startBackend({
        domain,
        contract: data.contract,
        config,
        fixture: data,
        host: '127.0.0.1',
    });
    t.after(() => backend.close());
    const revoke = () =>
        call(backend.port, 'POST', '/revoke', {
            authorization: 'Bearer jeton-un',
        });
    assert.equal((await revoke()).status, 401);
    const enter = data.contract.operations.find(
        (entry) => entry.id === domain + '-enter'
    );
    assert.equal(
        (
            await call(backend.port, 'POST', enter.path, {
                body: userInputs(data.enterInput).un,
            })
        ).status,
        200
    );
    for (const [mode, status] of [
        ['normal', 200],
        ['unavailable', 503],
        ['expire', 401],
    ]) {
        backend.setMode(mode);
        assert.equal((await revoke()).status, status);
        assert.equal(backend.requests.at(-1).role, 'revoke');
    }
});

test('THÈME : logo déjà chargé, contrôle HTTP sans redirection et décodage sans nouvel événement', async () => {
    const origin = 'https://example.test';
    const path = '/fr/logo.svg';
    const bytes = Buffer.from('<svg/>');
    const decoded = [];
    let status = 200;
    const page = {
        request: {
            async get(url, options) {
                assert.equal(url, origin + path);
                assert.deepEqual(options, { maxRedirects: 0 });
                return {
                    url: () => url,
                    status: () => status,
                    body: async () => bytes,
                };
            },
        },
        evaluate: async (_, src) => decoded.push(src),
    };
    await checkThemeLogo(page, origin, path, bytes);
    await assert.rejects(
        checkThemeLogo(page, origin, path, Buffer.from('autre')),
        /attendu=/
    );
    status = 302;
    await assert.rejects(checkThemeLogo(page, origin, path, bytes), /HTTP 302/);
    assert.deepEqual(decoded, [path]);
});

test('capturedRecord : échec de démarrage décrit sans rejeu ni contenu des réponses', async () => {
    const handlers = {};
    const cause = new Error('titre absent');
    let navigations = 0;
    let closed = false;
    const page = {
        on(name, fn) {
            handlers[name] = fn;
        },
        async goto() {
            navigations++;
            handlers.response({
                request: () => ({ resourceType: () => 'document' }),
                status: () => 200,
            });
            handlers.response({
                request: () => ({ resourceType: () => 'script' }),
                status: () => 404,
            });
            handlers.pageerror(new Error('contenu privé'));
            handlers.requestfailed();
        },
        locator: () => ({
            first: () => ({
                waitFor: async () => {
                    throw cause;
                },
            }),
        }),
        evaluate: async () => ({ boot: true }),
    };
    const browser = {
        newContext: async () => ({
            newPage: async () => page,
            close: async () => {
                closed = true;
            },
        }),
    };
    await assert.rejects(
        capturedRecord(
            browser,
            { origin: 'https://example.test', key: 'privé' },
            'etape'
        ),
        (error) => {
            assert.equal(error.cause, cause);
            assert.equal(
                error.message,
                'capturedRecord/etape HTTP=200 HTTPerrors=1 network=1 pageerrors=1 état={"boot":true}'
            );
            return true;
        }
    );
    assert.equal(navigations, 1);
    assert.ok(closed);
});

test('S1 : diagnostic fermé des cinq attentes, cause gardée, arrêt au premier échec', async () => {
    const labels = [
        'S1/login',
        'S1/dashboard',
        'S1/catalogue',
        'S1/catalogue-F5',
        'S1/lecture-F5',
    ];
    const titles = ['enter', 'dashboard', 'catalogue', 'catalogue'];
    // Points d'attente : le titre visible puis son texte, pour quatre pages,
    // et la fin de la lecture protégée.
    const points = [
        ...labels.slice(0, 4).flatMap((label) => [label, label]),
        labels[4],
    ];
    for (let stop = 0; stop <= points.length; stop++) {
        const cause = new Error('Timeout 15000ms exceeded.\nDétail privé');
        const steps = [];
        let waits = 0;
        let closed = 0;
        const wait = async ({ timeout }) => {
            assert.equal(timeout, 15_000);
            if (++waits === stop) throw cause;
        };
        const backend = { requests: [] };
        const page = {
            async goto(url) {
                steps.push(new URL(url).pathname);
            },
            async reload() {
                steps.push('F5');
            },
            url: () => 'https://fixture.invalid/fr/catalogue?q=1',
            locator: (selector) =>
                selector === 'nav a'
                    ? { count: async () => 1 }
                    : { first: () => ({ waitFor: wait }) },
            async waitForFunction(_, expected, options) {
                assert.equal(
                    expected,
                    waits === 8
                        ? 'success'
                        : PAGE_TITLES[titles[(waits - 1) / 2]]
                );
                await wait(options);
                if (waits === 9)
                    backend.requests.push({
                        role: 'catalogue',
                        authorization: 'Bearer jeton-un',
                    });
            },
            getByRole: () => ({
                async click() {
                    steps.push('connexion');
                },
            }),
        };
        const browser = {
            newContext: async () => ({
                newPage: async () => page,
                close: async () => {
                    closed++;
                },
            }),
        };
        const run = sessionCases({
            backend,
            origin: 'https://fixture.invalid',
        }).S1(browser);
        if (!stop) await run;
        else
            await assert.rejects(run, (error) => {
                assert.equal(error.message, points[stop - 1]);
                assert.equal(error.cause, cause);
                return true;
            });
        assert.equal(waits, stop || points.length);
        assert.equal(closed, 1);
        assert.deepEqual(
            steps,
            ['/', 'connexion', '/catalogue', 'F5'].slice(
                0,
                stop === 0 ? 4 : [1, 1, 2, 2, 3, 3, 4, 4, 4][stop - 1]
            )
        );
    }
});

test('RV1 : diagnostic fermé des trois attentes et restauration du contexte', async () => {
    const labels = [
        'RV1/success/login',
        'RV1/success/dashboard',
        'RV1/success/return',
    ];
    await checkRevocationDiagnostic('RV1', labels, 'page.waitForFunction');
    await checkRevocationDiagnostic('RV1', labels, 'locator.waitFor');
});

test('RV2 : diagnostic fermé des six attentes et restauration du contexte', async () => {
    const labels = [
        'RV2/network/login',
        'RV2/network/dashboard',
        'RV2/network/return',
        'RV2/server/login',
        'RV2/server/dashboard',
        'RV2/server/return',
    ];
    await checkRevocationDiagnostic('RV2', labels, 'locator.waitFor');
    await checkRevocationDiagnostic('RV2', labels, 'page.waitForFunction');
});

async function checkRevocationDiagnostic(scenario, labels, method) {
    // Parcours complet puis une panne par étape, sur chacune des deux attentes.
    for (let stop = 0; stop <= labels.length; stop++) {
        const cause = new Error(
            method + ': Timeout 15000ms exceeded.\nDétail privé'
        );
        let waits = 0;
        let closed = 0;
        let mode = 'normal';
        const backend = {
            requests: [],
            setMode(value) {
                mode = value;
            },
        };
        const browser = {
            async newContext() {
                let connected = false;
                let intercept;
                const handlers = {};
                const page = {
                    async goto(url) {
                        assert.equal(url, 'https://fixture.invalid/');
                    },
                    locator(selector) {
                        assert.equal(selector, 'section h1');
                        return this;
                    },
                    first() {
                        return this;
                    },
                    async waitFor({ timeout }) {
                        assert.equal(timeout, 15_000);
                        if (++waits === stop && method === 'locator.waitFor')
                            throw cause;
                    },
                    async waitForFunction(_, title, { timeout }) {
                        assert.equal(timeout, 15_000);
                        assert.equal(
                            title,
                            waits % 3 === 2
                                ? PAGE_TITLES.dashboard
                                : PAGE_TITLES.enter
                        );
                        if (waits === stop && method === 'page.waitForFunction')
                            throw cause;
                    },
                    async evaluate() {
                        return connected ? 'fixture' : null;
                    },
                    on(event, fn) {
                        handlers[event] = fn;
                    },
                    async route(_, fn) {
                        intercept = fn;
                    },
                    async waitForLoadState(state) {
                        assert.equal(state, 'networkidle');
                    },
                    getByRole(_, { name }) {
                        return {
                            async click() {
                                if (name === 'Utilisateur un') {
                                    connected = true;
                                    return;
                                }
                                assert.equal(name, 'Sortir');
                                connected = false;
                                const url = () =>
                                    'https://fixture.invalid/revoke';
                                handlers.request({
                                    resourceType: () => 'fetch',
                                    url,
                                });
                                if (intercept) {
                                    await intercept({
                                        abort: (reason) =>
                                            assert.equal(reason, 'failed'),
                                    });
                                } else {
                                    assert.equal(
                                        mode,
                                        scenario === 'RV1'
                                            ? 'normal'
                                            : 'unavailable'
                                    );
                                    backend.requests.push({
                                        role: 'revoke',
                                        authorization: 'Bearer jeton-un',
                                    });
                                    handlers.response({
                                        url,
                                        status: () =>
                                            scenario === 'RV1' ? 200 : 503,
                                    });
                                }
                            },
                        };
                    },
                };
                return {
                    async newPage() {
                        return page;
                    },
                    async close() {
                        closed++;
                    },
                };
            },
        };
        const run = sessionCases({
            backend,
            logoutLabel: 'Sortir',
            origin: 'https://fixture.invalid',
        })[scenario];
        if (!stop) await run(browser);
        else
            await assert.rejects(run(browser), (error) => {
                assert.equal(error.message, labels[stop - 1]);
                assert.equal(error.cause, cause);
                return true;
            });
        assert.equal(waits, stop || labels.length);
        assert.equal(closed, Math.ceil((stop || labels.length) / 3));
        assert.equal(mode, 'normal');
    }
}
