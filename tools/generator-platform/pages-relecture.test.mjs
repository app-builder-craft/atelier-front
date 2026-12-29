import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { validateExample } from './pages-support/read-data.mjs';
import Reporter from './pages-support/reporter.mjs';
import { openSession } from './pages-support/session.mjs';
import { intercept, ORIGIN } from './proof-support/browser-network.mjs';
import { frameService, TOKEN } from './proof-support/frame-service.mjs';
import { frameSubject } from './proof-support/frame-subject.mjs';
import { fixtureParent } from './test-support/external-application-fixture.mjs';
import { createChallengeProduct } from './test-support/session-challenge-product.mjs';

test('1. une annotation et une assertion ne créent aucun envoi', () => {
    const file = '/fixture/atlas.e2e.ts';
    const reporter = new Reporter();
    reporter.onTestEnd(
        {
            parent: { project: () => ({ name: 'atlas' }) },
            title: 'factice',
            location: { file },
            expectedStatus: 'passed',
        },
        {
            status: 'passed',
            annotations: [
                {
                    type: 'pages-writing',
                    description: '{"id":"demo/creer","page":"atlas"}',
                },
            ],
            attachments: [],
            steps: [
                {
                    title: 'effet de demo/creer',
                    steps: [
                        { category: 'expect', location: { file }, steps: [] },
                    ],
                },
            ],
        }
    );
    assert.deepEqual(reporter.finished.get('atlas:factice')[0].writing, []);
});

test('2. seul l’onglet explicitement créé par le cadre est admis', async () => {
    const primary = {};
    const secondary = { close: () => Promise.resolve() };
    const listeners = {};
    const fail = [];
    const context = {
        on: (event, handler) => (listeners[event] = handler),
        route: async () => undefined,
        routeWebSocket: async () => undefined,
        newPage: async () => {
            listeners.page(secondary);
            return secondary;
        },
    };
    const network = await intercept(context, {
        page: primary,
        blame: (...args) => fail.push(args),
    });
    await (network?.newTab ?? context.newPage)();
    assert.deepEqual(fail, []);
    listeners.page({ close: () => Promise.resolve() });
    assert.equal(fail[0][0], 'popup');
});

test('4. le contrôle de la page est précédé du changement de mode', async () => {
    const code = await readFile(
        new URL('./pages-support/matrix-browser.mjs', import.meta.url),
        'utf8'
    );
    const mode = code.indexOf('for (const mode of MODES)');
    assert.ok(
        mode >= 0 &&
            /await appearance\(page, mode\);\s*await fixture\.settle\(\);\s*await controlPage/.test(
                code.slice(mode)
            ),
        'MODE_AVANT_CONTROLES'
    );
});

test('5. un accueil retiré ne revient pas dans les chemins de la session', async (t) => {
    const root = await fixtureParent(t);
    const witness = await createChallengeProduct(
        join(root, 'synthetic'),
        'react-spa',
        { shape: 'root', mode: 'members' }
    );
    const subject = await frameSubject(witness);
    const service = frameService(subject);
    const body = service.opened({
        paths: [],
        withoutPath: subject.landing.path,
    });
    const paths = subject.session.projection.allowed_paths_pointer
        .split('/')
        .slice(1)
        .reduce((data, key) => data[key], body);
    assert.deepEqual(paths, []);
});

test('10. une maladresse de décodeur et un corps absent ne prouvent aucun rejet', () => {
    const broken = () => {
        throw new ReferenceError('broken');
    };
    assert.throws(
        () =>
            validateExample({ status: 404, reject: 'label' }, broken, 'atlas'),
        /CORPS_EXEMPLE_ABSENT/
    );
    assert.throws(
        () => validateExample({ status: 404, decoded: [] }, broken, 'atlas'),
        /CORPS_EXEMPLE_ABSENT/
    );
    assert.throws(
        () =>
            validateExample(
                { status: 200, body: {}, reject: 'label' },
                broken,
                'atlas'
            ),
        /REJET_EXEMPLE_INATTENDU/
    );
});

test('préparer la déconnexion attend le geste et vérifie la requête', async () => {
    let interceptRoute;
    const actions = [];
    const leave = { or: () => leave };
    const context = {
        setDefaultTimeout: () => undefined,
        on: () => undefined,
        routeWebSocket: async () => undefined,
        async route(_pattern, callback) {
            interceptRoute = callback;
        },
        async newPage() {
            return {
                url: () => ORIGIN + '/fr/accord',
                locator: () => leave,
                getByRole: () => leave,
            };
        },
    };
    const open = () =>
        openSession(
            { newContext: async () => context },
            {
                subject: { locale: 'fr', text: (id) => id },
                service: {
                    closes: true,
                    closed: () => ({ status: 204 }),
                    steps: { close: { method: 'POST' } },
                    address: () => '/api/sortir',
                },
            }
        );
    const click = () =>
        interceptRoute({
            request: () => ({
                url: () => ORIGIN + '/api/sortir',
                method: () => 'POST',
                headers: () => ({ authorization: 'Bearer ' + TOKEN }),
                postDataJSON: () => null,
            }),
            fulfill: (answer) => actions.push(answer),
            abort: async () => {
                actions.push('refus');
            },
        });
    const journey = await open();
    journey.prepareLogout();
    assert.deepEqual(actions, []);
    assert.throws(() => journey.finish(), /REPONSE_SESSION_NON_CONSOMMEE/);
    await click();
    journey.finish();
    assert.deepEqual(actions, [{ status: 204 }]);

    const unprepared = await open();
    await click();
    assert.throws(() => unprepared.finish(), /APPEL_SESSION_INATTENDU/);
});
