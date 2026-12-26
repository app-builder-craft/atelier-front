// Pages que l'application possède seule (première application réelle) : le
// service n'en connaît pas le chemin. Une page publique s'ouvre avec ou sans
// session ; une page qui le déclare s'ouvre à toute personne connectée ; sans
// déclaration, le service décide toujours. Règles gardées : adresse directe,
// session fermée, étape obligatoire en attente, menu du service.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { validateApplicationDesign } from './core/application-design.mjs';
import { canonicalOperationPath } from './core/application-design-session.mjs';
import { compileChallenge } from './core/session-challenge.mjs';
import {
    bindSessionProtocols,
    composedSession,
} from './core/session-protocol.mjs';
import {
    ACCOUNT,
    DETAIL,
    NESTED_PAGES,
    addOwnPages,
    HELP,
    REPORT,
} from './test-support/own-pages.mjs';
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
