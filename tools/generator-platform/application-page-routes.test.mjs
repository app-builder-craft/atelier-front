// Lot 2, commit 10 (conception v1 § 4.5 et § 12.9 ; index v4 P-1 ; lot 6
// v2 V2-P3 ; remise de l'étape C, L-10-1 à L-10-3) : chemins de page.
// Forme canonique, rang, refus nommés de la conception (doublon canonique,
// forme ambiguë, paramètres, cibles sans valeur, liaison de route), routes
// des coques Angular et React.
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';

import { validateApplicationDesign } from './core/application-design.mjs';
import { sessionRoutePath } from './core/application-design-session.mjs';
import {
    angularRouterProvider,
    canonicalPagePath,
    compareRoutes,
    rankedPages,
    routeShape,
} from './core/application-page-routes.mjs';
import { renderAngularPwaShell } from './renderers/angular-pwa-shell-renderer.mjs';
import { renderReactSpaShell } from './renderers/react-spa-shell-renderer.mjs';
import {
    applicationDesign,
    FIXTURE_PREFIX,
} from './test-support/application-design-fixture.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';
import { externalDesign } from './test-support/external-application-fixture.mjs';
import {
    addDetailPage,
    DETAIL_PAGES,
    detailPageId,
} from './test-support/session-detail-page.mjs';

async function detailDesign(t, domain) {
    const fixture = await createApplicationSessionFixture({ domain });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const contract = structuredClone(fixture.contract);
    const design = structuredClone(fixture.design);
    addDetailPage({ contract, design }, domain);
    // Les tests directs ci-dessous exercent le contrat de routage 1.3.0.
    design.schema_version = '1.3.0';
    for (const reference of design.backend_contracts) delete reference.sha256;
    const [entry] = fixture.contracts.values();
    return {
        design,
        schema: fixture.schemas['application-design'],
        contracts: new Map([[contract.contract.id, { ...entry, contract }]]),
    };
}
const detailOf = (design, domain) =>
    design.pages.find((page) => page.id === detailPageId(domain));
const validate = ({ design, schema, contracts }) =>
    validateApplicationDesign(design, schema, contracts);
function refused(context, expected, label) {
    const errors = validate(context);
    assert.ok(
        errors.some((error) => expected.test(error)),
        `${label}: ${errors.join('\n')}`
    );
}

test('forme canonique, forme et rang des chemins de page', () => {
    assert.equal(canonicalPagePath('/'), '/');
    assert.equal(canonicalPagePath('/a/'), '/a');
    assert.equal(canonicalPagePath('/a/b'), '/a/b');
    assert.equal(routeShape('/a/:x/b'), '/a/:/b');
    assert.equal(routeShape('/a/:y/b/'), '/a/:/b');
    assert.equal(routeShape('/'), '/');
    assert.equal(compareRoutes('/items/new', '/items/:id'), -1);
    assert.equal(compareRoutes('/items/:id', '/items/new'), 1);
    assert.ok(compareRoutes('/a/:x/c', '/a/b/:z') > 0);
    assert.ok(compareRoutes('/a/:x', '/a/:x/b') < 0);
    assert.equal(compareRoutes('/items/:id/x', '/items/:id/y'), 0);
    assert.equal(compareRoutes('/a', '/a/b'), 0);
    const pages = [
        { id: 'p1', path: '/items/:id' },
        { id: 'p2', path: '/z' },
        { id: 'p3', path: '/items/new' },
        { id: 'p4', path: '/a' },
    ];
    // Littéral avant paramètre au premier segment où les genres diffèrent ;
    // sinon l'ordre déclaré est gardé (tri stable).
    assert.deepEqual(
        rankedPages(pages).map((page) => page.id),
        ['p2', 'p3', 'p4', 'p1']
    );
    assert.deepEqual(
        rankedPages([
            { id: 's1', path: '/b' },
            { id: 's2', path: '/a' },
        ]).map((page) => page.id),
        ['s1', 's2']
    );
});

test('chemin de route de session : littéraux canoniques et paramètres déclarés', () => {
    for (const path of ['/', '/a', '/a/:id', '/a/:id/b'])
        assert.equal(sessionRoutePath(path), path);
    for (const path of [':a', '/a/', '/a/:Id', '/a/:1', '/a/b:c', '/a/:id:x'])
        assert.equal(sessionRoutePath(path), null, path);
});

// Correction après le relecteur B (B-4) : aucune liaison des paramètres de
// route aux entrées des composants (`withComponentInputBinding`), avec ou
// sans page paramétrée ; la composition lit `ActivatedRoute.paramMap`.
test('fournisseur du routeur Angular : le même, sans liaison des entrées, avec ou sans page paramétrée', () => {
    assert.deepEqual(angularRouterProvider(['/a', '/b']), {
        parameters: false,
        names: 'provideRouter',
        call: 'provideRouter(appRoutes)',
    });
    assert.deepEqual(angularRouterProvider(['/a', '/a/:id']), {
        parameters: true,
        names: 'provideRouter',
        call: 'provideRouter(appRoutes)',
    });
});

test('L-10-1 : la page paramétrée des deux domaines est admise (conception 1.3.0)', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const context = await detailDesign(t, domain);
        assert.deepEqual(validate(context), [], domain);
        assert.equal(
            detailOf(context.design, domain).path,
            DETAIL_PAGES[domain].path
        );
    }
});

test('L-10-1 : paramètres de page refusés, nommés (APP_PAGE_PARAMETER)', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const base = await detailDesign(t, domain);
        const { name } = DETAIL_PAGES[domain].parameter;
        for (const [label, edit, expected] of [
            [
                'premier segment',
                (page) => {
                    page.path = `/:${name}`;
                },
                /APP_PAGE_PARAMETER: page \S+ starts with a parameter segment/,
            ],
            [
                'segment répété',
                (page) => {
                    page.path = `${page.path}/:${name}`;
                },
                /APP_PAGE_PARAMETER: page \S+ repeats a parameter segment/,
            ],
            [
                'segment non déclaré',
                (page) => {
                    page.path = `${page.path}/:other`;
                },
                /APP_PAGE_PARAMETER: page \S+ uses undeclared parameter other/,
            ],
            [
                'déclaration inutilisée',
                (page) => {
                    page.parameters.push({ name: 'unused', type: 'string' });
                },
                /APP_PAGE_PARAMETER: page \S+ declares unused parameter unused/,
            ],
            [
                'déclaration en double',
                (page) => {
                    page.parameters.push(structuredClone(page.parameters[0]));
                },
                /APP_PAGE_PARAMETER: page \S+ declares a parameter twice/,
            ],
        ]) {
            const context = structuredClone(base);
            edit(detailOf(context.design, domain));
            refused(context, expected, `${domain} ${label}`);
        }
        const old = structuredClone(base);
        old.design.schema_version = '1.2.0';
        refused(
            old,
            /must match exactly one subschema of oneOf/,
            `${domain} conception 1.2.0`
        );
    }
});

test('P-1 et V2-P3 : doublon canonique et forme ambiguë, refus nommés', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const base = await detailDesign(t, domain);
        const twin = (context, path, id) => {
            const page = structuredClone(detailOf(context.design, domain));
            page.id = id;
            page.path = path;
            page.parameters = [];
            context.design.pages.push(page);
            return page;
        };
        const slash = structuredClone(base);
        const list = slash.design.pages.find((page) => page.loads.length > 0);
        const copy = twin(slash, `${list.path}/`, 'page_00000000000000a1');
        copy.loads = [];
        copy.data_bindings = [];
        copy.regions[0].elements = copy.regions[0].elements.slice(0, 1);
        refused(
            slash,
            new RegExp(
                `APP_PAGE_PATH_DUPLICATE: pages ${list.id} and page_00000000000000a1 share the canonical path ${list.path}`
            ),
            `${domain} chemin à barre finale`
        );
        const exact = structuredClone(base);
        const same = twin(exact, list.path, 'page_00000000000000a2');
        same.loads = [];
        same.data_bindings = [];
        same.regions[0].elements = same.regions[0].elements.slice(0, 1);
        refused(
            exact,
            /APP_PAGE_PATH_DUPLICATE: pages \S+ and page_00000000000000a2/,
            `${domain} doublon exact`
        );
        const shape = structuredClone(base);
        const detail = detailOf(shape.design, domain);
        const ambiguous = twin(
            shape,
            detail.path.replace(/:[A-Za-z]+$/, ':other'),
            'page_00000000000000a3'
        );
        ambiguous.parameters = [{ name: 'other', type: 'string' }];
        ambiguous.loads = [];
        ambiguous.data_bindings = [];
        ambiguous.regions[0].elements = ambiguous.regions[0].elements.slice(
            0,
            1
        );
        refused(
            shape,
            new RegExp(
                `APP_PAGE_ROUTE_AMBIGUOUS: pages ${detail.id} and page_00000000000000a3 have the same route shape`
            ),
            `${domain} forme ambiguë`
        );
    }
});

test('L-10-3 : une page paramétrée n’est jamais une cible sans valeur', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const base = await detailDesign(t, domain);
        const id = detailPageId(domain);
        for (const [label, edit, role] of [
            [
                'entrée',
                (experience) => {
                    experience.entry_page_id = id;
                },
                'entry page',
            ],
            [
                'connexion',
                (experience) => {
                    experience.session.producer.page_id = id;
                },
                'session connection page',
            ],
            [
                'accueil',
                (experience) => {
                    experience.session.landing_page_id = id;
                },
                'session landing page',
            ],
            [
                'étape',
                (experience) => {
                    experience.session.stages[0].page_id = id;
                },
                'session stage page',
            ],
        ]) {
            const context = structuredClone(base);
            edit(context.design.experiences[0]);
            refused(
                context,
                new RegExp(
                    `APP_PAGE_PARAMETER: page ${id} has parameters and cannot be the ${role}`
                ),
                `${domain} ${label}`
            );
        }
    }
});

test('L-10-4 : liaison de route refusée, nommée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const base = await detailDesign(t, domain);
        const { name } = DETAIL_PAGES[domain].parameter;
        for (const [label, edit, expected] of [
            [
                'paramètre non déclaré',
                (binding) => {
                    binding.source_ref = 'unknown';
                },
                /APP_PAGE_PARAMETER: route parameter unknown is not declared/,
            ],
            [
                'paramètre de requête',
                (binding) => {
                    binding.parameter_in = 'query';
                },
                new RegExp(
                    `APP_PAGE_PARAMETER: route parameter ${name} binds a path parameter only`
                ),
            ],
        ]) {
            const context = structuredClone(base);
            edit(
                detailOf(context.design, domain).loads[0].parameter_bindings[0]
            );
            refused(context, expected, `${domain} ${label}`);
        }
        // Une liaison qui n'est pas de route n'est pas jugée ici ; une liaison
        // vers un paramètre inconnu de l'opération garde son refus d'origine.
        const constant = structuredClone(base);
        Object.assign(
            detailOf(constant.design, domain).loads[0].parameter_bindings[0],
            { source_kind: 'constant', source_ref: 'fixed-value' }
        );
        assert.ok(
            !validate(constant).some((error) =>
                /APP_PAGE_PARAMETER/.test(error)
            ),
            `${domain} source constante`
        );
        const unknown = structuredClone(base);
        detailOf(
            unknown.design,
            domain
        ).loads[0].parameter_bindings[0].parameter_name = 'unknown';
        refused(
            unknown,
            /unresolved operation parameter path:unknown/,
            `${domain} paramètre d'opération inconnu`
        );
        const typed = structuredClone(base);
        detailOf(typed.design, domain).parameters[0].type =
            DETAIL_PAGES[domain].parameter.type === 'uuid'
                ? 'integer'
                : 'string';
        refused(
            typed,
            new RegExp(
                `APP_PAGE_PARAMETER: route parameter ${name} \\(\\w+\\) does not match operation parameter`
            ),
            `${domain} type`
        );
    }
});

test('L-10-4 : une conception antérieure à 1.3.0 ne juge pas ses liaisons de route', async (t) => {
    const fixture = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const design = structuredClone(fixture.design);
    const page = design.pages.find((entry) => entry.loads.length > 0);
    const operation = fixture.contract.operations.find(
        (entry) => entry.id === page.loads[0].operation_ref.operation_id
    );
    const parameter = operation.request.parameters[0];
    assert.ok(parameter, 'la lecture de la fixture porte un paramètre');
    page.loads[0].parameter_bindings.push({
        parameter_name: parameter.name,
        parameter_in: parameter.in,
        source_kind: 'route',
        source_ref: 'undeclared',
    });
    assert.ok(
        !validateApplicationDesign(
            design,
            fixture.schemas['application-design'],
            fixture.contracts
        ).some((error) => /APP_PAGE_PARAMETER/.test(error))
    );
});

test('L-10-3 : routes des coques ordonnées, liaison des paramètres en input', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { design } = await detailDesign(t, domain);
        // Page paramétrée déclarée AVANT les autres : le rang la met après.
        const ids = design.experiences[0].page_ids;
        ids.unshift(ids.pop());
        const internal = await renderAngularPwaShell({
            design,
            experienceId: design.experiences[0].id,
            appName: 'app',
            designPath: 'descriptions/app.json',
            designSha256: 'c'.repeat(64),
            externalWorkspace: false,
            prefix: FIXTURE_PREFIX,
        });
        // B-4 : routeur d'avant, sans liaison des entrées.
        const internalConfig = Object.entries(internal.files).find(([path]) =>
            path.endsWith('src/app/app.config.ts')
        )[1];
        assert.match(internalConfig, /provideRouter\(appRoutes\)/);
        assert.doesNotMatch(internalConfig, /withComponentInputBinding/);
        const output = await renderAngularPwaShell({
            design,
            experienceId: design.experiences[0].id,
            appName: 'app',
            designPath: 'descriptions/app.json',
            designSha256: 'c'.repeat(64),
            externalWorkspace: true,
            prefix: FIXTURE_PREFIX,
        });
        const files = { ...output.files, ...output.seeds };
        const routes = Object.entries(files).find(([path]) =>
            path.endsWith('src/app/app.routes.ts')
        )[1];
        const config = Object.entries(files).find(([path]) =>
            path.endsWith('src/app/app.config.ts')
        )[1];
        const parameterized = DETAIL_PAGES[domain].path.slice(1);
        assert.match(routes, new RegExp(`path: '${parameterized}'`));
        const paths = [...routes.matchAll(/path: '([^']*)'/g)].map(
            (match) => match[1]
        );
        assert.equal(
            paths.filter((path) => path !== '**').at(-1),
            parameterized,
            paths.join(' ')
        );
        assert.match(config, /provideRouter\(appRoutes\)/);
        assert.doesNotMatch(config, /withComponentInputBinding/);
        const spec = Object.entries(files).find(([path]) =>
            path.endsWith('session.navigation.spec.ts')
        )[1];
        assert.ok(spec.includes(':[a-z][A-Za-z0-9]*'), domain);
    }
    // React : chemin canonique, rang unique.
    const plain = externalDesign(
        applicationDesign('a'.repeat(64), 'b'.repeat(64))
    );
    const experience = plain.experiences[0];
    experience.offline_policy = 'none';
    const [first] = plain.pages;
    const detail = structuredClone(first);
    detail.id = 'page_00000000000000b1';
    detail.path = '/notes/:noteId';
    detail.parameters = [{ name: 'noteId', type: 'string' }];
    const literal = structuredClone(first);
    literal.id = 'page_00000000000000b2';
    literal.path = '/notes/new/';
    plain.pages.push(detail, literal);
    experience.page_ids.push(detail.id, literal.id);
    const react = await renderReactSpaShell({
        design: plain,
        experienceId: experience.id,
        appName: 'other',
        designPath: 'descriptions/other.json',
        designSha256: 'c'.repeat(64),
        externalWorkspace: true,
        prefix: FIXTURE_PREFIX,
    });
    const angular = await renderAngularPwaShell({
        design: plain,
        experienceId: experience.id,
        appName: 'other',
        designPath: 'descriptions/other.json',
        designSha256: 'c'.repeat(64),
        externalWorkspace: true,
        prefix: FIXTURE_PREFIX,
    });
    const angularFiles = { ...angular.files, ...angular.seeds };
    const angularRoutes = Object.entries(angularFiles).find(([path]) =>
        path.endsWith('src/app/app.routes.ts')
    )[1];
    const angularOrder = [...angularRoutes.matchAll(/path: '([^']*)'/g)].map(
        (match) => match[1]
    );
    assert.ok(
        angularOrder.indexOf('notes/new') <
            angularOrder.indexOf('notes/:noteId'),
        angularOrder.join(' ')
    );
    const angularConfig = Object.entries(angularFiles).find(([path]) =>
        path.endsWith('src/app/app.config.ts')
    )[1];
    assert.match(angularConfig, /provideRouter\(appRoutes\)/);
    assert.doesNotMatch(angularConfig, /withComponentInputBinding/);
    const reactRoutes = Object.entries({ ...react.files, ...react.seeds }).find(
        ([path]) => path.endsWith('app.routes.tsx')
    )[1];
    const order = [...reactRoutes.matchAll(/<Route\s+path="([^"]+)"/g)].map(
        (match) => match[1]
    );
    assert.ok(order.includes('/notes/new'), order.join(' '));
    assert.ok(order.indexOf('/notes/new') < order.indexOf('/notes/:noteId'));
});

test('conception mal formée : une page sans chemin ne fait pas planter les règles de route', async (t) => {
    const context = await detailDesign(t, 'observatory');
    delete detailOf(context.design, 'observatory').path;
    assert.ok(Array.isArray(validate(context)));
});
