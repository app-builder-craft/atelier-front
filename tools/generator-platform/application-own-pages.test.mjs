// Pages que l'application possède seule (première application réelle) : le
// service n'en connaît pas le chemin. Une page publique s'ouvre avec ou sans
// session ; une page qui le déclare s'ouvre à toute personne connectée ; sans
// déclaration, le service décide toujours. Règles gardées : adresse directe,
// session fermée, étape obligatoire en attente, menu du service.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { validateApplicationDesign } from './core/application-design.mjs';
import {
    canonicalOperationPath,
    validateExperienceGraph,
} from './core/application-design-session.mjs';
import { compileChallenge } from './core/session-challenge.mjs';
import {
    bindSessionProtocols,
    composedSession,
} from './core/session-protocol.mjs';
import {
    ACCOUNT,
    addChildPage,
    addOwnPages,
    DETAIL,
    HELP,
    NESTED_PAGES,
    REPORT,
} from './test-support/own-pages.mjs';
import { frameService } from './proof-support/frame-service.mjs';
import { challengeFixture } from './test-support/session-challenge-fixture.mjs';
import { openRuntime } from './test-support/session-challenge-runtime.mjs';
import { renderSessionFiles } from './test-support/session-legacy-digest.mjs';

const schema = JSON.parse(
    readFileSync(
        new URL('./schemas/application-design.schema.json', import.meta.url)
    )
);

async function bound(options, edit = undefined, pages) {
    const f = challengeFixture({
        shape: 'account',
        mode: 'members',
        ...options,
    });
    addOwnPages(f.design, pages);
    edit?.(f);
    const contracts = new Map([
        [
            f.contract.contract.id,
            { ...f.design.backend_contracts[0], contract: f.contract },
        ],
    ]);
    await bindSessionProtocols(f.design, async () =>
        Buffer.from(JSON.stringify(f.protocol))
    );
    return {
        ...f,
        contracts,
        errors: validateApplicationDesign(f.design, schema, contracts),
    };
}
const page = ({ design }, id) => design.pages.find((entry) => entry.id === id);
const index = ({ design }, id) =>
    design.pages.findIndex((entry) => entry.id === id);

test('conception : pages publiques et ouvertes à toute personne connectée admises', async () => {
    assert.deepEqual((await bound({})).errors, []);
});

test('conception : la déclaration est refusée hors de son sens', async () => {
    const at = (f, id, rest) => `$.pages[${index(f, id)}]${rest}`;
    const cases = [
        [
            HELP,
            (f) => (page(f, HELP).access.any_signed_in_user = true),
            '.access.any_signed_in_user: only an authenticated page can declare it',
        ],
        [
            REPORT,
            (f) =>
                (page(f, REPORT).access = {
                    mode: 'authorized',
                    permissions: ['bilan.lire'],
                    any_signed_in_user: true,
                }),
            '.access.any_signed_in_user: only an authenticated page can declare it',
        ],
        [
            undefined,
            (f) => {
                const [stage] = f.design.experiences[0].session.stages;
                page(f, stage.page_id).access.any_signed_in_user = true;
                return stage.page_id;
            },
            '.access.any_signed_in_user: a stage page is opened by its stage only',
        ],
    ];
    for (const [id, edit, rest] of cases) {
        let target = id;
        const f = await bound({}, (value) => {
            const changed = edit(value);
            target ??= changed;
        });
        assert.ok(
            f.errors.includes(at(f, target, rest)),
            rest + '\n' + f.errors.join('\n')
        );
    }
    // Sans session, la déclaration n'a personne à qui s'ouvrir.
    const f = await bound({});
    const alone = structuredClone(f.design);
    delete alone.experiences[0].session;
    assert.ok(
        validateApplicationDesign(alone, schema, f.contracts).includes(
            at(
                f,
                ACCOUNT,
                `.access.any_signed_in_user: experience ${alone.experiences[0].id} has no session`
            )
        )
    );
});

test('conception : une opération à permission ferme la déclaration ; une page publique ne lit rien de protégé', async () => {
    // Une opération protégée du témoin, appelée par la page.
    const call = (id, permissions) => (f) => {
        const binding = f.protocol.protected_operations[0];
        const operation = f.contract.operations.find(
            (entry) => entry.id === binding.operation_id
        );
        if (permissions.length)
            operation.access = {
                ...operation.access,
                mode: 'authorized',
                permissions,
            };
        const target = page(f, id);
        const source = f.design.pages
            .flatMap(({ actions }) => actions)
            .find(
                ({ operation_ref }) =>
                    operation_ref?.operation_id === binding.operation_id
            );
        target.actions.push({
            ...structuredClone(source),
            id: 'appel',
            input_bindings: [],
        });
        target.regions[0].elements[0].action_ids.push('appel');
    };
    const refused = await bound({}, call(ACCOUNT, ['compte.lire']));
    assert.ok(
        refused.errors.some((error) =>
            error.endsWith(
                'a page open to any signed-in user cannot use an operation that requires compte.lire; remove access.any_signed_in_user or the operation'
            )
        ),
        refused.errors.join('\n')
    );
    const free = await bound({}, call(ACCOUNT, []));
    assert.deepEqual(free.errors, []);
    const weak = await bound({}, call(HELP, []));
    assert.ok(
        weak.errors.some((error) =>
            error.endsWith('page access is weaker than operation access')
        ),
        weak.errors.join('\n')
    );
});

for (const stack of ['angular', 'react'])
    test(`${stack} : ouvertures, étape en attente, session fermée et menu`, async (t) => {
        const f = await bound({}, undefined, NESTED_PAGES);
        assert.deepEqual(f.errors, []);
        const session = composedSession(f.design.experiences[0].session);
        const files = await renderSessionFiles(
            stack,
            f.design,
            compileChallenge(
                session,
                f.design,
                f.contracts,
                canonicalOperationPath
            )
        );
        const runtime = await openRuntime(
            t,
            files,
            stack,
            session.protected_operations[0]
        );
        const signIn = session.reconnect_page_id;
        const landing = page(f, session.landing_page_id).path;
        const login = page(f, signIn).path;
        let answer;
        t.mock.method(globalThis, 'fetch', async () =>
            Response.json(answer, { status: 200 })
        );
        const store = runtime.create();
        const opened = () =>
            Object.fromEntries(
                [HELP, ACCOUNT, REPORT, signIn].map((id) => [
                    id,
                    store.destination(id),
                ])
            );
        const closed = {
            [HELP]: null,
            [ACCOUNT]: login,
            [REPORT]: login,
            [signIn]: null,
        };
        const connect = async (edit = undefined) => {
            answer = structuredClone(f.accepted);
            edit?.(personOf(answer, f));
            const flow = store.signIn();
            await flow.login(f.account('visitor'), 'fixture');
            assert.equal(store.connected(), true);
            flow.cancel();
        };
        assert.deepEqual(opened(), closed, 'sans session');
        await connect();
        assert.deepEqual(
            opened(),
            {
                [HELP]: null,
                [ACCOUNT]: null,
                [REPORT]: landing,
                [signIn]: landing,
            },
            'le service ne connaît aucune des trois pages'
        );
        assert.doesNotMatch(
            JSON.stringify(store.menu()),
            /aide|compte|bilan/,
            'aucune entrée de menu inventée'
        );
        store.clear(store.epoch(), 'expired');
        assert.deepEqual(opened(), closed, 'session expirée');
        assert.equal(store.nextPath(), login);
        // Le service connaît la page : il la liste et la met au menu.
        const { names: n } = f;
        await connect((person) => {
            person[n.paths] = ['/dashboard', '/aide', '/bilan', login];
            person[n.menu] = ['/aide', '/bilan', login].map((path) => ({
                [n.label]: path,
                [n.path]: path,
                [n.children]: [],
            }));
        });
        assert.equal(store.destination(REPORT), null);
        assert.equal(
            store.destination(DETAIL),
            landing,
            'sans déclaration, le chemin de la liste seul ne donne aucun droit sur sa fiche'
        );
        assert.deepEqual(
            store.menu().map(({ path }) => path),
            ['/aide', '/bilan'],
            'le menu du service, jamais la connexion'
        );
        store.clear(store.epoch());
        // Étape obligatoire en attente : seule la page publique reste ouverte.
        const [stage] = session.stages;
        const leaf = stage.predicate.pointer.split('/').at(-1);
        await connect((person) => {
            for (const holder of [person, person[n.privacy]])
                if (Object.hasOwn(holder, leaf))
                    holder[leaf] =
                        stage.predicate.operator === 'is-null' ? null : true;
        });
        const step = page(f, store.stage().page_id).path;
        assert.deepEqual(
            opened(),
            {
                [HELP]: null,
                [ACCOUNT]: step,
                [REPORT]: step,
                [signIn]: step,
            },
            'étape en attente'
        );
    });

function personOf(answer, f) {
    const root = f.wrapper ? answer[f.wrapper] : answer;
    return root[f.access][f.owner];
}

function withChild(f) {
    page(f, REPORT).access = {
        mode: 'authorized',
        permissions: ['bilan.lire'],
    };
    return addChildPage(f.design, '/bilan');
}

test('conception : le menu peut ouvrir la liste, la fiche seule ne suffit pas', async () => {
    const f = await bound({}, withChild);
    assert.deepEqual(f.errors, []);
    const landing = page(f, f.design.experiences[0].session.landing_page_id);
    const link = landing.actions.find((a) => a.destination_page_id === REPORT);
    link.destination_page_id = DETAIL;
    assert.deepEqual(
        validateApplicationDesign(f.design, schema, f.contracts),
        []
    );
    // Sans menu de session, le lien inverse reste insuffisant.
    const errors = [];
    validateExperienceGraph(
        {
            ...f.design.experiences[0],
            session: undefined,
            entry_page_id: landing.id,
        },
        new Map(f.design.pages.map((p) => [p.id, p])),
        errors
    );
    assert.ok(
        errors.some((error) => error.endsWith('unreachable page ' + REPORT))
    );
});

test('conception : refus nommés du chemin emprunté', async () => {
    const cases = [
        [
            'unknown page',
            ({ child }) =>
                (child.access.path_from_page_id = 'page_eeeeeeeeeeeeeeee'),
        ],
        ['public page', ({ child }) => (child.access.path_from_page_id = HELP)],
        [
            'public page',
            ({ child }) =>
                (child.access = {
                    mode: 'public',
                    permissions: [],
                    path_from_page_id: REPORT,
                }),
        ],
        [
            'any_signed_in_user',
            ({ child }) => (child.access.path_from_page_id = ACCOUNT),
        ],
        [
            'any_signed_in_user',
            ({ child }) =>
                (child.access = {
                    mode: 'authenticated',
                    permissions: [],
                    any_signed_in_user: true,
                    path_from_page_id: REPORT,
                }),
        ],
        [
            'fixed path',
            ({ source }) => {
                source.path = '/bilan/:id';
                source.parameters = [{ name: 'id', type: 'integer' }];
            },
        ],
        [
            'same experience',
            ({ experience }) =>
                (experience.page_ids = experience.page_ids.filter(
                    (id) => id !== REPORT
                )),
        ],
        [
            'same experience',
            ({ source }) => (source.experience_ids = ['other']),
        ],
        [
            'stage page',
            ({ child, stage }) => (child.access.path_from_page_id = stage.id),
        ],
        [
            'stage page',
            ({ stage }) => (stage.access.path_from_page_id = REPORT),
        ],
        [
            'landing page',
            ({ landing }) => (landing.access.path_from_page_id = REPORT),
        ],
        [
            'another child',
            ({ source, landing }) =>
                (source.access.path_from_page_id = landing.id),
        ],
        [
            'another child',
            ({ source }) => (source.access.path_from_page_id = DETAIL),
        ],
        [
            'another child',
            ({ child }) => (child.access.path_from_page_id = DETAIL),
        ],
        ['no session', ({ experience }) => delete experience.session],
    ];
    for (const [reason, edit] of cases) {
        const f = await bound({}, withChild);
        const experience = f.design.experiences[0];
        edit({
            child: page(f, DETAIL),
            source: page(f, REPORT),
            experience,
            stage: page(f, experience.session.stages[0].page_id),
            landing: page(f, experience.session.landing_page_id),
        });
        const errors = validateApplicationDesign(f.design, schema, f.contracts);
        assert.ok(
            errors.some(
                (e) =>
                    e.includes('.access.path_from_page_id:') &&
                    e.includes(reason)
            ),
            reason + '\n' + errors.join('\n')
        );
    }
});

for (const stack of ['angular', 'react'])
    test(`${stack} : fille hors menu, étapes et droits de la session courante`, async (t) => {
        const sibling = 'page_ffffffffffffffff';
        const f = await bound({}, (value) => {
            withChild(value);
            // Même préfixe que la liste, sans déclaration d'accès.
            const [, ...fields] = NESTED_PAGES.at(-1);
            addOwnPages(value.design, [[sibling, ...fields]]);
        });
        assert.deepEqual(f.errors, []);
        const session = composedSession(f.design.experiences[0].session);
        const files = await renderSessionFiles(
            stack,
            f.design,
            compileChallenge(
                session,
                f.design,
                f.contracts,
                canonicalOperationPath
            )
        );
        const runtime = await openRuntime(
            t,
            files,
            stack,
            session.protected_operations[0]
        );
        const { names: n } = f;
        const store = runtime.create();
        const all = ['bilan.lire', 'fiche.lire'];
        let answer;
        t.mock.method(globalThis, 'fetch', async () => Response.json(answer));
        const login = async (paths, permissions = all, waiting = false) => {
            answer = structuredClone(f.accepted);
            const person = personOf(answer, f);
            person[n.paths] = paths;
            person[n.permissions] = permissions;
            person[n.menu] = [
                { [n.path]: '/bilan', [n.label]: 'Bilan', [n.children]: [] },
            ];
            if (waiting) person[n.privacy][n.accepted] = null;
            const flow = store.signIn();
            const target = await flow.login(f.account('visitor'), 'fixture');
            flow.cancel();
            assert.equal(store.connected(), true);
            return target;
        };
        const landing = page(f, session.landing_page_id).path;
        assert.equal(store.destination(DETAIL), '/enter');
        assert.equal(await login(['/bilan']), landing);
        assert.equal(store.destination(DETAIL), null);
        assert.equal(
            store.destination(sibling),
            landing,
            'aucun droit par préfixe'
        );
        assert.equal(store.destination(session.reconnect_page_id), landing);
        assert.deepEqual(
            store.menu().map((item) => item.path),
            ['/bilan']
        );
        assert.equal(
            runtime.create().destination(DETAIL),
            null,
            'adresse directe après rechargement'
        );
        store.clear();
        for (const [paths, permissions] of [
            [['/fiche/42', '/fiche/:numero', '/bilan/42', '/bilan-extra'], all],
            [['/bilan'], ['fiche.lire']],
            [['/bilan'], ['bilan.lire']],
        ]) {
            assert.equal(await login(paths, permissions), landing);
            assert.equal(store.destination(DETAIL), landing);
            assert.equal(runtime.create().destination(DETAIL), landing);
            store.clear();
        }
        assert.equal(await login(['/bilan'], all, true), '/agree');
        assert.equal(store.destination(DETAIL), '/agree');
        const stage = store.stage();
        assert.equal(
            store.complete(
                stage.id,
                stage.completion.producer,
                { [n.error]: false },
                store.epoch()
            ),
            landing
        );
        assert.equal(store.destination(DETAIL), null);
    });

test('le menu ne fournit ni page locale, ni adresse paramétrée, ni étape', () => {
    const ids = [
        'start',
        'local',
        'public',
        'child',
        'variable',
        'stage',
        'menu',
    ];
    const pages = new Map(
        ids.map((id) => [
            id,
            { id, path: '/' + id, access: { mode: 'authenticated' } },
        ])
    );
    pages.get('local').access.any_signed_in_user = true;
    pages.get('public').access.mode = 'public';
    pages.get('child').access.path_from_page_id = 'local';
    pages.get('variable').path += '/:id';
    const errors = [];
    validateExperienceGraph(
        {
            id: 'test',
            entry_page_id: 'start',
            offline_policy: 'none',
            page_ids: ids,
            session: {
                producer: { page_id: 'other' },
                stages: [{ page_id: 'stage' }],
            },
        },
        pages,
        errors
    );
    assert.deepEqual(
        errors,
        ids
            .slice(1, -1)
            .map((id) => '$.experiences[test]: unreachable page ' + id)
    );
});

function withMenuActions(f) {
    f.protocol.menu.actions_pointer = '/verbs';
    delete f.protocol.projection.permissions_pointer;
    page(f, REPORT).access = {
        mode: 'authorized',
        permissions: ['/bilan#read'],
    };
    for (const model of f.contract.models.filter(({ id }) =>
        /-leaf(-bis)?$/.test(id)
    )) {
        model.fields.push({
            ...model.fields[0],
            name: 'verbs',
            required: false,
            type: {
                kind: 'array',
                items: { kind: 'primitive', name: 'string' },
            },
        });
    }
}

async function menuRuntime(t, stack, f, session) {
    const files = await renderSessionFiles(
        stack,
        f.design,
        compileChallenge(session, f.design, f.contracts, canonicalOperationPath)
    );
    return openRuntime(t, files, stack, session.protected_operations[0]);
}

for (const stack of ['angular', 'react'])
    test(
        stack + ' : mêmes droits du menu à la connexion et après le code',
        async (t) => {
            const f = await bound({}, withMenuActions);
            assert.deepEqual(f.errors, []);
            const session = composedSession(f.design.experiences[0].session);
            const runtime = await menuRuntime(t, stack, f, session);
            const n = f.names;
            const answer = structuredClone(f.accepted);
            const person = personOf(answer, f);
            person[n.paths] = ['/dashboard', '/bilan'];
            const entry = (path, verbs) => ({
                [n.label]: 'Item',
                [n.path]: path,
                verbs,
            });
            person[n.menu] = [
                {
                    [n.label]: 'Group',
                    [n.path]: null,
                    [n.children]: [
                        entry('/bilan', ['read']),
                        entry('/dashboard', ['edit']),
                        entry('/bilan', ['edit', null]),
                        entry('/bilan', 'edit'),
                        entry('/absent', ['edit']),
                        entry('/bilan#fake', ['edit']),
                    ],
                },
            ];
            let reply;
            t.mock.method(globalThis, 'fetch', async () =>
                Response.json(reply)
            );
            const store = runtime.create();
            for (const code of [false, true]) {
                const flow = store.signIn();
                reply = code ? f.challenge : answer;
                await flow.login(f.account('visitor'), 'fixture');
                if (code) {
                    assert.equal(store.connected(), false);
                    reply = answer;
                    await flow.verify(f.code);
                }
                assert.equal(store.destination(REPORT), null);
                assert.equal(store.hasPermission('/bilan#read'), true);
                assert.equal(store.hasPermission('/dashboard#edit'), true);
                assert.equal(store.hasPermission('/bilan#edit'), false);
                assert.equal(store.hasPermission('/absent#edit'), false);
                assert.equal(store.hasPermission('/bilan#fake#edit'), false);
                flow.cancel();
                store.clear(store.epoch());
                assert.equal(store.hasPermission('/bilan#read'), false);
            }
        }
    );

test('le pointeur des actions vise une liste de textes déclarée', async () => {
    for (const pointer of ['/unknown', '/active']) {
        const f = await bound({}, (f) => {
            withMenuActions(f);
            f.protocol.menu.actions_pointer = pointer;
        });
        assert.match(f.errors.join(' '), /menu.actions_pointer/);
    }
});

for (const stack of ['angular', 'react'])
    test(
        stack + ' : le service du cadre retire un seul droit du menu',
        async (t) => {
            const f = await bound({}, (value) => {
                withMenuActions(value);
                const child = addChildPage(value.design, '/bilan');
                child.access.permissions = ['/bilan#edit'];
            });
            assert.deepEqual(f.errors, []);
            const session = composedSession(f.design.experiences[0].session);
            const landing = page(f, session.landing_page_id);
            const runtime = await menuRuntime(t, stack, f, session);
            // Même verbe à l'accueil, autre verbe demandé par la seule commande.
            landing.actions.push({
                authorization: {
                    mode: 'required',
                    permissions: [
                        landing.path + '#edit',
                        '/bilan#print',
                        '/bilan#edit',
                    ],
                },
            });
            const service = frameService({
                ...f,
                session,
                landing,
                pages: f.design.pages,
            });
            const menu = [
                {
                    label: 'Groupe',
                    children: [
                        { label: 'Liste', path: '/bilan' },
                        { label: 'Accueil', path: landing.path },
                    ],
                },
            ];
            let reply;
            t.mock.method(globalThis, 'fetch', async () =>
                Response.json(reply)
            );
            for (const without of [undefined, '/bilan#edit']) {
                // D8 part du menu vide ; D9 fournit son groupe.
                reply = service.opened({
                    menu: without ? undefined : menu,
                    paths: ['/bilan'],
                    without,
                });
                const store = runtime.create();
                const flow = store.signIn();
                await flow.login(f.account('visitor'), 'fixture');
                assert.equal(store.destination(REPORT), null);
                assert.equal(store.hasPermission('/bilan#print'), true);
                assert.equal(
                    store.hasPermission(landing.path + '#print'),
                    false
                );
                assert.equal(store.hasPermission(landing.path + '#edit'), true);
                assert.equal(
                    store.destination(DETAIL),
                    without ? landing.path : null
                );
                flow.cancel();
                store.clear(store.epoch());
            }
        }
    );
