import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    expectedResults,
    STACKS,
    WITNESSES,
} from './check-session-browser.mjs';
import { validateApplicationDesign } from './core/application-design.mjs';
import { validateBackendContract } from './core/backend-contract.mjs';
import { canonicalOperationPath } from './core/application-design-session.mjs';
import { compileChallenge } from './core/session-challenge.mjs';
import {
    bindSessionProtocols,
    composedSession,
} from './core/session-protocol.mjs';
import {
    challengeFixture,
    FREE_KEY,
    UNKNOWN,
    variants,
} from './test-support/session-challenge-fixture.mjs';
import { importedWitness } from './test-support/session-challenge-openapi.mjs';
import { openRuntime } from './test-support/session-challenge-runtime.mjs';
import {
    legacyDigest,
    renderSessionFiles,
} from './test-support/session-legacy-digest.mjs';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const legacy = json('./test-support/session-legacy.json');
const backendSchema = json('./schemas/backend-contract.schema.json');
const designSchema = json('./schemas/application-design.schema.json');

test('la preuve en navigateur joue chaque témoin, sur chaque pile', () => {
    assert.deepEqual(
        [...WITNESSES].sort(),
        [...new Set(variants.map(({ shape }) => shape))].sort()
    );
    assert.equal(
        expectedResults(STACKS, ['chromium'], ['challenge'], ['account']),
        12
    );
    assert.equal(expectedResults(STACKS, ['firefox'], ['challenge']), 0);
});

async function bind(f) {
    const { design, contract, protocol } = f;
    const contracts = new Map([
        [contract.contract.id, { ...design.backend_contracts[0], contract }],
    ]);
    await bindSessionProtocols(design, async () =>
        Buffer.from(JSON.stringify(protocol))
    );
    const session = composedSession(design.experiences[0].session);
    const descriptor = compileChallenge(
        session,
        design,
        contracts,
        canonicalOperationPath
    );
    return { session, descriptor, contracts };
}

const nested = { shape: 'nested', mode: 'members' };
const account = { shape: 'account', mode: 'members' };
const modelOf = (f, name) => f.contract.models.find((m) => m.id === f.id(name));
const fieldOf = (f, model, name) =>
    modelOf(f, model).fields.find((entry) => entry.name === name);
const integers = { kind: 'primitive', name: 'integer' };
for (const [name, edit, expected, options = nested] of [
    [
        'producteur',
        (f) => (f.protocol.producer.operation_ref.operation_id = 'wrong'),
        'OPERATION',
    ],
    [
        'validation',
        (f) =>
            (f.protocol.challenge.verification.producer.operation_ref.contract_id =
                'wrong'),
        'OPERATION',
    ],
    [
        'renvoi',
        (f) =>
            (f.design.experiences[0].session.challenge.resend_action_id =
                'check'),
        'OPERATION',
    ],
    ['renvoi orphelin', (f) => delete f.protocol.challenge.resend, 'OPERATION'],
    [
        'opération protégée',
        (f) => (f.contract.operations.at(-1).access.mode = 'authenticated'),
        'OPERATION',
    ],
    [
        'corps de vérification',
        (f) => (f.protocol.challenge.verification.code_field = 'missing'),
        'OPERATION',
    ],
    [
        'réponse non liée',
        (f) =>
            (f.protocol.challenge.verification.producer.response_status = 201),
        'OPERATION',
    ],
    [
        'modèle absent du fil',
        (f) => (f.protocol.challenge.challenge_model_id = f.id('denied')),
        'CHALLENGE_MODEL',
    ],
    [
        'sélection contradictoire',
        (f) => (f.protocol.challenge.challenge_status = 201),
        'CHALLENGE_SELECTION',
    ],
    [
        'enveloppe erronée',
        (f) => (f.protocol.challenge.envelope_pointer = '/suite/acces'),
        'AR_GRAPH_POINTER',
    ],
    [
        'type du délai',
        (f) => (f.protocol.challenge.resend.delay_seconds_pointer = '/limite'),
        'CHALLENGE_DELAY',
    ],
    [
        'longueur',
        (f) => f.protocol.challenge.verification.length++,
        'CHALLENGE_LENGTH',
    ],
    [
        'modes cumulés',
        (f) => (f.protocol.challenge.selection.pointer = '/suite'),
        'SCHEMA',
    ],
    [
        'extension sous 1.0.0',
        (f) => (f.protocol.schema_version = '1.0.0'),
        'SCHEMA',
    ],
    ['1.1.0 incomplet', (f) => delete f.protocol.challenge, 'SCHEMA'],
    [
        'référence absente',
        (f) => delete f.protocol.challenge.reference,
        'SCHEMA',
    ],
    [
        'référence aux deux sources',
        (f) => (f.protocol.challenge.reference.source = 'username'),
        'SCHEMA',
    ],
    [
        'référence de source inconnue',
        (f) => (f.protocol.challenge.reference = { source: 'subject' }),
        'SCHEMA',
    ],
    [
        'référence absente du défi',
        (f) =>
            (f.protocol.challenge.reference = {
                source: 'response',
                pointer: '/contenu/numero',
            }),
        'AR_GRAPH_POINTER',
        account,
    ],
    [
        'référence aussi présente dans la session',
        (f) => (f.protocol.challenge.reference.pointer = '/State'),
        'CHALLENGE_OVERLAP',
        { shape: 'root', mode: 'literal' },
    ],
    [
        'marque sans valeur connue',
        (f) => delete f.protocol.challenge.selection.challenge_value,
        'CHALLENGE_VALUE',
        { ...account, declared: true },
    ],
    [
        'marque déclarée hors de son type',
        (f) => (f.protocol.challenge.selection.challenge_value = 1),
        'CHALLENGE_VALUE',
        { ...account, declared: true },
    ],
    [
        'marque déclarée contre le contrat',
        (f) => (f.protocol.challenge.selection.challenge_value = 'autre'),
        'CHALLENGE_VALUE',
        account,
    ],
    [
        'marque déclarée sur un objet',
        (f) => (f.protocol.challenge.selection.challenge_value = 'autre'),
        'CHALLENGE_VALUE',
    ],
    // Une table a des clés libres : aucun pointeur ne la traverse, et une
    // marque qu'elle peut porter ne départage rien.
    [
        'durée lue dans une table',
        (f) => {
            modelOf(f, 'request').additional_properties = integers;
            f.protocol.challenge.lifetime_seconds_pointer =
                '/suite/verification/libre';
        },
        'AR_GRAPH_POINTER',
    ],
    [
        'délai lu dans une table',
        (f) => {
            modelOf(f, 'limit').additional_properties = integers;
            f.protocol.challenge.resend.delay_seconds_pointer = '/limite/libre';
        },
        'AR_GRAPH_POINTER',
    ],
    [
        'permissions lues dans une table',
        (f) =>
            (f.protocol.projection.permissions_pointer =
                '/contenu/entree/membre/droits/module'),
        'AR_GRAPH_POINTER',
        account,
    ],
    [
        'libellé du menu lu dans une table',
        (f) => {
            const group = modelOf(f, 'group');
            const name = f.protocol.menu.label_pointer.slice(1);
            group.fields = group.fields.filter((entry) => entry.name !== name);
            group.additional_properties = { kind: 'primitive', name: 'string' };
        },
        'CHALLENGE_TABLE',
    ],
    [
        'marque possible dans une table',
        (f) => {
            for (const name of ['accepted-inner', 'session-result-inner'])
                modelOf(f, name).additional_properties = integers;
        },
        'CHALLENGE_OVERLAP',
    ],
    [
        'table absente du fil',
        (f) => {
            // Le même objet du défi, sauf sa table : seule elle le distingue.
            f.contract.models.push({
                ...structuredClone(modelOf(f, 'request')),
                id: f.id('request-open'),
                additional_properties: integers,
            });
            fieldOf(f, 'pending-inner', 'verification').type = {
                kind: 'model',
                model_id: f.id('request-open'),
            };
        },
        'CHALLENGE_MODEL',
    ],
    [
        'demande à clés libres',
        (f) => (modelOf(f, 'check-input').additional_properties = integers),
        'OPERATION',
    ],
    [
        'code au format adresse',
        (f) => (fieldOf(f, 'check-input', 'chiffres').format = 'email'),
        'OPERATION',
        account,
    ],
    [
        'mot de passe au format adresse',
        (f) => (fieldOf(f, 'enter-input', 'secret').format = 'email'),
        'OPERATION',
        account,
    ],
    [
        'jeton de vérification facultatif',
        (f) => (fieldOf(f, 'granted-bis', 'badge').required = false),
        'CHALLENGE_MODEL',
        account,
    ],
    [
        'sujet de vérification sans un champ',
        (f) =>
            f.contract.models.find((m) => m.id === f.id('subject-bis')).fields
                .length--,
        'CHALLENGE_MODEL',
        account,
    ],
]) {
    test('refus de liaison ' + name, async () => {
        const f = challengeFixture(options);
        edit(f);
        await assert.rejects(bind(f), new RegExp(expected));
    });
}

function transport(t, f, r) {
    const calls = [];
    const queue = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        calls.push({ url, init });
        const reply = queue.shift();
        if (!reply) throw new Error('Unexpected request');
        return reply;
    });
    function reply(body, status = 200) {
        queue.push(Response.json(body, { status }));
    }
    function sent(operation, fields) {
        const { url, init } = calls.at(-1);
        const op = f.contract.operations.find((o) => o.id === f.id(operation));
        assert.equal(url, r.base_url + op.path);
        assert.equal(init.method, op.method);
        assert.equal(init.credentials, 'omit');
        assert.equal(init.cache, 'no-store');
        assert.equal(init.redirect, 'error');
        assert.equal(new Headers(init.headers).has('authorization'), false);
        assert.ok(
            JSON.stringify(JSON.parse(init.body)) === JSON.stringify(fields),
            'corps et champs déclarés'
        );
    }
    return { calls, reply, sent, queue };
}

// Ce que la session ne lit pas n'empêche jamais d'entrer : absent, en trop, ou
// d'un autre type. Le journal de développement le dit, sans aucune valeur.
async function unread({ f, r, store, login, reply, content, options }) {
    const n = f.names;
    const where = `${f.prefix}/${f.access}/${f.owner}`;
    const hidden = 'valeur-du-service';
    const said = async (expected) => {
        // Le contrat complet arrive par un import à la demande.
        for (let turn = 0; turn < 50 && !r.logged.length; turn++)
            await new Promise((done) => setTimeout(done, 2));
        const lines = r.logged.splice(0).join('\n');
        assert.match(lines, expected);
        assert.doesNotMatch(lines, new RegExp(`${hidden}|synthetic|Visitor`));
    };
    await new Promise((done) => setTimeout(done, 20));
    r.logged.splice(0);
    const item = (extra) => ({
        [n.label]: 'Accueil',
        [n.path]: '/dashboard',
        ...extra,
    });
    for (const [edit, expected, items = 0] of [
        [(p) => delete p.cle, `${where}/cle absent`],
        [(p) => (p.cle = 12), `${where}/cle : string attendu, number reçu`],
        [
            (p) => (p.cle = { [hidden]: 1 }),
            `${where}/cle : string attendu, objet reçu`,
        ],
        [(p) => (p[hidden] = hidden), `${where} : [12] champ`],
        [
            // Un groupe sans chemin, un lien sans le reste de ses champs.
            (p) =>
                (p[n.menu] = [{ [n.label]: 'Groupe', [n.children]: [item()] }]),
            `${where}/${n.menu}/\\*/${n.path} absent`,
            1,
        ],
        [
            // Un groupe sans chemin ni enfant est ignoré, comme à la connexion
            // directe ; un chemin qui n'en est pas un ne mène nulle part.
            (p) =>
                (p[n.menu] = [
                    { [n.label]: 'Vide' },
                    item({ [n.path]: 7 }),
                    item(),
                ]),
            `${where}/${n.menu}/\\*/${n.path} : string attendu, number reçu`,
            1,
        ],
        ...(f.loose
            ? [
                  [
                      (p) => (p.droits[FREE_KEY] = ['lire', 1]),
                      `${where}/droits/\\*/\\* : string attendu, number reçu`,
                  ],
                  // L'import OpenAPI ne garde pas le format de l'adresse.
                  ...(options.imported
                      ? []
                      : [
                            [
                                (p) => (p.courriel = 'visitor'),
                                `${where}/courriel : valeur hors`,
                            ],
                        ]),
              ]
            : []),
    ]) {
        const body = structuredClone(f.accepted);
        edit(content(body)[f.access][f.owner]);
        reply(body);
        assert.equal(await login(), '/dashboard', expected);
        assert.equal(store.connected(), true, expected);
        if (items) assert.equal(store.menu().length, items);
        const [kept] = r.storage.values.values();
        assert.ok(!kept.includes(hidden), 'rien d’inconnu au stockage');
        await said(new RegExp(expected));
        store.clear();
    }
    // Une réponse conforme ne dit rien.
    if (!f.loose) {
        reply(f.accepted);
        await login();
        await new Promise((done) => setTimeout(done, 20));
        assert.deepEqual(r.logged, []);
        store.clear();
    }
}

async function execute(t, stack, options) {
    const f = options.imported
        ? importedWitness(challengeFixture(options), options.imported)
        : challengeFixture(options);
    const { session, descriptor, contracts } = await bind(f);
    assert.deepEqual(validateBackendContract(f.contract, backendSchema), []);
    assert.deepEqual(
        validateApplicationDesign(f.design, designSchema, contracts),
        []
    );
    const files = await renderSessionFiles(stack, f.design, descriptor);
    const ext = stack === 'angular' ? 'ts' : 'tsx';
    const route = files['src/app/app.routes.' + ext];
    assert.ok(route.includes('sign-in-' + session.producer.page_id));
    const form =
        files['src/app/sign-in-' + session.producer.page_id + '.' + ext];
    assert.match(form, /autocomplete="username"/i);
    assert.match(form, /autocomplete="current-password"/i);
    assert.match(form, /type="text" autocomplete="one-time-code"/i);
    if (stack === 'angular') {
        assert.equal(form.split('[method]="formMethod"').length, 3);
        assert.match(form, /formMethod='post'/);
        assert.equal(form.includes('[attr.inputmode]="keyboard"'), f.numeric);
    } else {
        assert.ok(form.includes('method={formMethod}'));
        assert.ok(form.includes("const formMethod='post'"));
        assert.equal(form.includes('inputMode={keyboard}'), f.numeric);
        assert.equal(form.includes("const keyboard='numeric'"), f.numeric);
    }
    // Une adresse a la validation native du champ, un autre compte non.
    assert.equal(
        form.includes(
            `type="email" ${stack === 'angular' ? 'autocomplete' : 'autoComplete'}="username"`
        ),
        f.email
    );
    const shape = new RegExp(
        '^(?:' +
            /shape='([^']+)'/.exec(form)[1].replaceAll('\\\\', '\\') +
            ')$',
        'v'
    );
    assert.match(f.code, shape);
    assert.match(' ' + f.code.slice(0, 2) + ' ' + f.code.slice(2), shape);
    assert.doesNotMatch(f.code.slice(1), shape);
    assert.doesNotMatch(f.code + '0', shape);
    assert.equal(shape.test('A'.repeat(f.code.length)), !f.numeric);
    assert.doesNotMatch(form, /maxlength/i, 'un code collé reste entier');
    assert.equal(form.includes('flow.resend()'), f.resend);
    assert.doesNotMatch(form, /console\.|localStorage|sessionStorage/);
    const r = await openRuntime(
        t,
        files,
        stack,
        session.protected_operations[0]
    );
    const { calls, reply, sent, queue } = transport(t, f, r);
    const store = r.create();
    const flow = store.signIn();
    t.after(() => flow.cancel());
    const login = (who = 'visitor') => flow.login(f.account(who), 'fixture');
    const status = f.protocol.challenge.challenge_status;
    const ask = async (who = 'visitor') => {
        reply(f.challenge, status);
        await login(who);
        sent('enter', {
            [f.username]: f.account(who),
            [f.password]: 'fixture',
        });
        assert.equal(flow.snapshot().challenge, true, 'défi déclaré');
        assert.equal(flow.snapshot().lifetime, f.lifetime);
    };
    function closed() {
        assert.equal(store.connected(), false, 'aucun accès');
        assert.ok(store.identity() === null, 'aucun jeton pendant le défi');
        assert.equal(r.storage.length, 0, 'aucun stockage du défi');
        assert.equal(store.destination(session.landing_page_id), '/enter');
        assert.throws(
            () => r.authorize(store),
            (e) => e.code === 'SESSION_REQUIRED'
        );
    }
    function established(path) {
        assert.equal(path, '/dashboard');
        assert.equal(store.connected(), true);
        assert.ok(r.authorize(store));
        assert.equal(store.destination(session.landing_page_id), null);
        assert.equal(r.storage.length, 1);
        const [kept] = r.storage.values.values();
        assert.doesNotMatch(kept, /temporary|passphrase|ChallengeName/);
        // Le menu lu est gardé, sans ce que le contrat n'annonce pas.
        assert.equal(kept.includes('Accueil'), f.loose);
        for (const name of [UNKNOWN, FREE_KEY])
            assert.ok(!kept.includes(name), 'rien d’inconnu au stockage');
        assert.equal(r.create().connected(), true, 'rechargement après succès');
        store.clear();
        assert.equal(r.create().connected(), false);
    }
    const content = (o) => (f.wrapper ? o[f.wrapper] : o);

    const both = structuredClone(f.accepted);
    Object.assign(content(both), content(f.challenge));
    if (f.mode === 'members') {
        assert.throws(
            () => r.pending(200, both),
            'sélection refuse deux membres'
        );
        content(both)[f.marker] = null;
        assert.throws(() => r.pending(200, both), 'null reste présent');
        delete content(both)[f.marker];
        delete content(both)[f.access];
        assert.throws(() => r.pending(200, both), 'aucun membre');
    }
    closed();
    assert.throws(() =>
        store.establish(session.producer, f.accepted, store.epoch())
    );
    reply(f.accepted);
    established(await login());
    await ask();
    closed();
    assert.equal(
        r.create().signIn().snapshot().challenge,
        false,
        'rechargement pendant le défi'
    );
    reply(f.denied, f.bad);
    await flow.verify('1'.repeat(f.code.length));
    assert.equal(flow.snapshot().notice, 'refused');
    closed();
    if (f.resend) {
        const start = Date.now();
        let clock = start;
        const now = t.mock.method(Date, 'now', () => clock);
        reply(f.limited(5), 429);
        await flow.resend();
        sent('repeat', { [f.ticket]: f.reference('visitor') });
        // Sans délai déclaré, le refus est dit et aucune durée n'est inventée.
        assert.equal(flow.snapshot().waiting, f.delayed);
        assert.equal(flow.snapshot().notice, f.delayed ? 'wait' : 'limited');
        assert.equal(flow.snapshot().delay, f.delayed ? 5 : undefined);
        const count = calls.length;
        if (f.delayed) await flow.resend();
        assert.equal(calls.length, count);
        clock += 5001;
        assert.equal(calls.length, count);
        reply(f.limited(undefined), 429);
        await flow.resend();
        assert.equal(flow.snapshot().waiting, false);
        assert.equal(flow.snapshot().notice, 'limited');
        reply(f.sent);
        await flow.resend();
        assert.equal(flow.snapshot().notice, 'sent');
        assert.equal(store.connected(), false, 'renvoi sans session');
        reply(f.accepted);
        await flow.resend();
        assert.equal(store.connected(), false, 'renvoi hostile sans session');
        assert.equal(calls.length, count + 3, 'aucun envoi automatique');
        now.mock.restore();
        closed();
    } else {
        const count = calls.length;
        await flow.resend();
        assert.equal(calls.length, count);
    }
    reply(f.challenge);
    await flow.verify(f.code);
    closed();
    reply(f.accepted);
    established(await flow.verify(f.code));
    sent('check', { [f.ticket]: f.reference('visitor'), [f.input]: f.code });
    const invalid = structuredClone(f.accepted);
    delete content(invalid)[f.access][f.owner][f.permissions];
    const wrong = structuredClone(f.accepted);
    const proof = content(wrong)[f.access][f.proof];
    proof.unannounced = proof[f.key];
    delete proof[f.key];
    const change = (pointer, next) => {
        const body = structuredClone(f.challenge);
        const path = pointer.split('/').slice(1);
        const last = path.pop();
        path.reduce((node, name) => node[name], body)[last] = next;
        return body;
    };
    const unsupported = change(f.unsupported, 'other');
    const { reference, lifetime_seconds_pointer, selection } =
        f.protocol.challenge;
    // Une marque qui ne sélectionne rien n'est pas lue : elle ne ferme rien.
    const markRead = selection.challenge_pointer === f.unsupported;
    if (!markRead) {
        reply(unsupported, status);
        await login();
        assert.equal(flow.snapshot().challenge, true);
        flow.cancel();
    }
    const empty = change(
        reference.pointer ?? lifetime_seconds_pointer,
        reference.pointer ? '' : -1
    );
    const missing = structuredClone(f.accepted);
    delete content(missing)[f.access];
    const malformed = structuredClone(f.accepted);
    content(malformed)[f.access][f.proof][f.key] = false;

    // La page dit la cause, pas une faute de saisie : refus annoncé, trop de
    // tentatives, ou service indisponible (panne, coupure, réponse illisible).
    const broken = (init, type = 'application/json') =>
        new Response('{"a":', { headers: { 'content-type': type }, ...init });
    for (const step of ['login', 'verify']) {
        for (const [answer, notice] of [
            [() => reply(f.denied, f.bad), 'refused'],
            [() => reply({ message: 'Compte bloqué' }, f.bad), 'refused'],
            [
                () => queue.push(broken({ status: f.bad }, 'text/html')),
                'refused',
            ],
            [() => reply(f.denied, 429), 'limited'],
            [() => reply(f.denied, 500), 'unavailable'],
            [
                () => queue.push(broken({ status: 503 }, 'text/html')),
                'unavailable',
            ],
            [
                () => queue.push(Promise.reject(new TypeError('coupure'))),
                'unavailable',
            ],
            [() => reply(f.denied, 418), 'unavailable'],
            [() => queue.push(broken()), 'unavailable'],
            [() => queue.push(broken({}, 'text/html')), 'unavailable'],
            [() => reply({}), 'unavailable'],
        ]) {
            if (step === 'verify') await ask();
            answer();
            await (step === 'login' ? login() : flow.verify(f.code));
            const view = flow.snapshot();
            assert.equal(view.notice, notice, step);
            assert.equal(view.busy, false);
            // Une panne pendant l'étape du code ne la fait pas perdre.
            assert.equal(view.challenge, step === 'verify');
            assert.doesNotMatch(JSON.stringify(view), /bloqué|coupure/);
            closed();
        }
        flow.cancel();
    }

    for (const [body, code] of [
        ...(f.mode === 'members' ? [[both, 200]] : []),
        [{}, 200],
        [invalid, 200],
        [wrong, 200],
        ...(markRead ? [[unsupported, status]] : []),
        [empty, status],
        [missing, 200],
        [malformed, 200],
        [f.accepted, 203],
        [f.denied, f.bad],
        [
            f.mode === 'status' ? f.accepted : f.challenge,
            f.mode === 'status' ? status : 203,
        ],
    ]) {
        reply(body, code);
        await login();
        closed();
        assert.equal(flow.snapshot().challenge, false);
    }
    // Une valeur lue d'un mauvais type ferme l'entrée, sans rien en dire.
    for (const [name, edit] of [
        ['paths', (person, n) => (person[n.paths] = '/dashboard')],
        ['paths', (person, n) => (person[n.paths] = [1])],
        ['permissions', (person, n) => (person[n.permissions] = null)],
        ['menu', (person, n) => (person[n.menu] = {})],
        [
            'menu',
            (person, n) => (person[n.menu] = [{ [n.path]: '/dashboard' }]),
        ],
        ...(f.staged
            ? [
                  [
                      'privacy',
                      (person, n) => (person[n.privacy][n.accepted] = false),
                  ],
                  [
                      'privacy',
                      (person, n) => delete person[n.privacy][n.accepted],
                  ],
                  ['rotate', (person, n) => (person[n.rotate] = 'non')],
              ]
            : []),
    ]) {
        const body = structuredClone(f.accepted);
        edit(content(body)[f.access][f.owner], f.names);
        reply(body);
        await login();
        closed();
        assert.equal(flow.snapshot().challenge, false, name);
    }
    if (f.mode === 'literal') {
        const mismatch = structuredClone(f.accepted);
        content(mismatch)[f.choice] = f.ready === true ? 'true' : 1;
        reply(mismatch);
        await login();
        closed();
    }
    await ask();
    reply(invalid);
    await flow.verify(f.code);
    closed();
    reply(f.denied, f.expired);
    await flow.verify(f.code);
    assert.equal(flow.snapshot().notice, 'expired');
    assert.equal(flow.snapshot().challenge, false);
    await ask();
    const first = Promise.withResolvers();
    queue.push(first.promise);
    const late = flow.verify(f.code);
    flow.cancel();
    first.resolve(Response.json(f.accepted));
    await late;
    closed();
    await ask();
    reply(f.denied, f.bad);
    await login('someone-else');
    assert.equal(flow.snapshot().challenge, false);
    closed();
    // Un autre compte porte sa propre référence, jamais celle du précédent.
    await ask('guest');
    const count = calls.length;
    reply(f.accepted);
    let shown = 0;
    const stop = flow.subscribe(() => shown++);
    established(await flow.verify(' ' + f.code + ' '));
    stop();
    assert.equal(shown, 1, 'la réussite ne montre pas de nouvelle étape');
    assert.equal(calls.length, count + 1);
    sent('check', { [f.ticket]: f.reference('guest'), [f.input]: f.code });
    await flow.verify(f.code);
    await flow.resend();
    assert.equal(calls.length, count + 1, 'référence effacée à la réussite');
    if (f.email) {
        await flow.login('visitor', 'fixture');
        assert.equal(calls.length, count + 1, 'adresse refusée avant envoi');
        assert.equal(flow.snapshot().notice, 'refused');
    }
    await unread({ f, r, store, login, reply, content, options });
    await ask();
    const now = t.mock.method(Date, 'now', () => Number.MAX_SAFE_INTEGER);
    await flow.verify(f.code);
    now.mock.restore();
    assert.equal(flow.snapshot().notice, 'expired');
    closed();
    assert.equal(queue.length, 0);
}

for (const stack of ['angular', 'react']) {
    for (const domain of ['observatory', 'equipment-hire']) {
        test(stack + ' 1.0.0 ' + domain + ' identique à la base', async () => {
            assert.equal(
                await legacyDigest(domain, stack),
                legacy[domain + '-' + stack]
            );
        });
    }
    for (const options of [
        ...variants,
        { ...nested, moved: true, resend: false },
        { shape: 'root', mode: 'members', moved: true, resend: true },
        { ...account, declared: true },
        { ...account, staged: false },
        // Le contrat vient alors de l'export OpenAPI du même témoin.
        { ...account, imported: 'anyOf' },
        { ...nested, mode: 'literal', imported: 'oneOf' },
        { shape: 'root', mode: 'members', imported: 'anyOf' },
    ]) {
        const { shape, mode, moved, imported, declared, staged } = options;
        const origin =
            (imported && 'importé') ||
            (moved && 'déplacé') ||
            (declared && 'déclaré') ||
            (staged === false && 'sans étape') ||
            'initial';
        test([stack, shape, mode, origin].join(' '), (t) =>
            execute(t, stack, options)
        );
    }
}
