import assert from 'node:assert/strict';
import test from 'node:test';

import { matrix, concretePath } from './pages-support/matrix.mjs';
import { pageAddress } from './pages-support/matrix-browser.mjs';

const publicAccess = { mode: 'public', permissions: [] };
const page = (id, path, extra = {}) => ({
    id,
    path,
    access: publicAccess,
    loads: [],
    actions: [],
    ...extra,
});
const load = (id) => ({
    id,
    empty_state_id: 'empty',
    operation_ref: { contract_id: 'atelier-fictif', operation_id: id },
});
const pages = [
    page('home', '/'),
    page('catalogue', '/outils', { loads: [load('catalogue'), load('choix')] }),
    page('fiche', '/outils/:id', {
        parameters: [{ name: 'id', type: 'integer' }],
        access: {
            mode: 'authenticated',
            permissions: ['lecture'],
            path_from_page_id: 'catalogue',
        },
    }),
    page('fiche-publique', '/types/:id', {
        parameters: [{ name: 'id', type: 'uuid' }],
    }),
];
const subject = {
    app: 'demo',
    pages,
    languages: [{ code: 'fr' }, { code: 'it' }],
    experience: { page_ids: pages.map(({ id }) => id) },
};
const generated = subject.experience.page_ids;

test('chaque page scellée une fois, y compris fiche publique et fille', () => {
    const due = matrix(subject, generated);
    for (const id of ['home', 'fiche-publique'])
        assert.equal(due.filter((entry) => entry.page.id === id).length, 6);
    const routes = due.filter(
        (entry) => entry.page.id === 'fiche' && entry.state === 'arrivee'
    );
    assert.equal(routes.length, 6);
    assert.equal(concretePath(pages[2], { id: 1 }), '/outils/1');
    assert.equal(
        concretePath(pages[3], { id: '00000000-0000-4000-8000-000000000000' }),
        '/types/00000000-0000-4000-8000-000000000000'
    );
    assert.throws(() => matrix(subject, generated.slice(0, -1)), /CARTE_PAGES/);
    assert.throws(
        () => matrix(subject, [...generated, 'fiche']),
        /CARTE_PAGES/
    );
});

test('chaque écran a un succès, les refus applicables et deux modes dus', () => {
    const due = matrix(subject, generated).filter(
        ({ page, locale, width }) =>
            page.id === 'fiche' && locale === 'it' && width === 360
    );
    assert.deepEqual(
        due.map(({ state, without, withoutPath, steps }) => [
            state,
            without ?? withoutPath,
            steps.length,
        ]),
        [
            ['arrivee', undefined, 2],
            ['hors-session', undefined, 2],
            ['sans-chemin', '/outils', 2],
            ['sans-droit', 'lecture', 2],
        ]
    );
    assert.equal(concretePath(pages[2]), '/outils/1');
    assert.throws(
        () => concretePath(pages[2], { id: 'faux' }),
        /PARAMETRE_INVALIDE/
    );
});

test('un paramètre invalide indique le type attendu', () => {
    assert.throws(
        () => concretePath(pages[3], { id: 'faux' }),
        /PARAMETRE_INVALIDE fiche-publique\/id.*uuid/
    );
    assert.throws(
        () => concretePath(pages[2], { id: 'faux' }),
        /PARAMETRE_INVALIDE fiche\/id.*integer/
    );
    assert.equal(concretePath(pages[2], { id: '12' }), '/outils/12');
});

test('le focus change réellement le rendu même avec un fond seul', async () => {
    const { visualFocus } = await import('./pages-support/browser-checks.mjs');
    let focus = true;
    let changed = true;
    const node = {
        count: () => 1,
        first: () => node,
        scrollIntoViewIfNeeded: () => undefined,
        boundingBox: () => ({ x: 20, y: 20, width: 40, height: 40 }),
        evaluate: () => {
            focus = false;
        },
    };
    const page = {
        locator: () => node,
        viewportSize: () => ({ width: 360, height: 800 }),
        screenshot: () =>
            Buffer.from(focus && changed ? 'fond actif' : 'fond neutre'),
    };
    await visualFocus(page);
    focus = true;
    changed = false;
    await assert.rejects(visualFocus(page), /FOCUS_INVISIBLE/);
});

test('les exceptions, violations CSP et erreurs console remontent au contrôle', async () => {
    const { strictBrowser } =
        await import('./pages-support/browser-checks.mjs');
    for (const [expected, emit] of [
        [
            'EXCEPTION_NAVIGATEUR',
            ({ on }) => on.get('pageerror')(new TypeError()),
        ],
        ['CSP script-src-elem', ({ binding }) => binding('script-src-elem')],
        [
            'ERREUR_CONSOLE',
            ({ on }) =>
                on.get('console')({
                    type: () => 'error',
                    text: () => 'erreur de l’application',
                }),
        ],
    ]) {
        const on = new Map();
        const state = { on };
        const inspect = await strictBrowser({
            on: (name, handler) => on.set(name, handler),
            exposeFunction: (_name, handler) => {
                state.binding = handler;
            },
            addInitScript: async () => undefined,
            waitForFunction: async () => undefined,
        });
        emit(state);
        await assert.rejects(inspect, new RegExp(expected));
    }
});

test('seule la requête prévue peut subir la coupure', async () => {
    const { strictBrowser } =
        await import('./pages-support/browser-checks.mjs');
    const url = () => 'https://fixture.example/api/objets';
    const failure = () => ({ errorText: 'net::ERR_INTERNET_DISCONNECTED' });
    const scheduled = { url, failure };
    const on = new Map();
    const inspect = await strictBrowser(
        {
            on: (name, handler) => on.set(name, handler),
            exposeFunction: async () => undefined,
            addInitScript: async () => undefined,
            waitForFunction: async () => undefined,
        },
        new WeakSet([scheduled])
    );
    const failed = (request) => {
        on.get('requestfailed')?.(request);
        on.get('console')({
            type: () => 'error',
            text: () => 'Failed to load resource: ' + failure().errorText,
            location: () => ({ url: url() }),
        });
    };
    failed(scheduled);
    await inspect();
    failed({ url, failure });
    await assert.rejects(inspect, /COUPURE_INATTENDUE/);
});

test('un exemple de chemin et une borne contractuelle règlent l’identifiant de page', () => {
    const operation_ref = {
        contract_id: 'atelier-fictif',
        operation_id: 'lire',
    };
    const detail = page('detail', '/outils/:id', {
        parameters: [{ name: 'id', type: 'integer' }],
        loads: [
            {
                operation_ref,
                parameter_bindings: [
                    {
                        source_kind: 'route',
                        source_ref: 'id',
                        parameter_in: 'path',
                        parameter_name: 'ref',
                    },
                ],
            },
        ],
    });
    const operation = {
        id: 'atelier-fictif/lire',
        request: {
            parameters: [
                { in: 'path', name: 'ref', constraints: { minimum: 15 } },
            ],
        },
    };
    assert.equal(pageAddress(detail, [], [operation]), '/outils/15');
    assert.equal(
        pageAddress(
            detail,
            [
                {
                    id: operation.id,
                    status: 200,
                    pathParams: { ref: 19 },
                },
            ],
            [operation]
        ),
        '/outils/19'
    );
    assert.equal(
        pageAddress(detail, [], [operation], { id: 21 }),
        '/outils/21'
    );
    operation.request.parameters[0].constraints.maximum = 2;
    assert.throws(
        () => pageAddress(detail, [], [operation]),
        /PARAMETRE_SANS_EXEMPLE detail\/id/
    );
});
