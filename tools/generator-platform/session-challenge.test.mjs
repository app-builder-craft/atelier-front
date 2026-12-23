import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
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
    variants,
} from './test-support/session-challenge-fixture.mjs';
import { openRuntime } from './test-support/session-challenge-runtime.mjs';
import {
    legacyDigest,
    renderSessionFiles,
} from './test-support/session-legacy-digest.mjs';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const legacy = json('./test-support/session-legacy.json');
const backendSchema = json('./schemas/backend-contract.schema.json');
const designSchema = json('./schemas/application-design.schema.json');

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
for (const [name, edit, expected] of [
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
]) {
    test('refus de liaison ' + name, async () => {
        const f = challengeFixture(nested);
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

async function execute(t, stack, options) {
    const f = challengeFixture(options);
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
        assert.equal(form.includes('[attr.inputmode]="keyboard"'), !f.nested);
        assert.equal(form.includes('[attr.pattern]="digits"'), !f.nested);
    } else {
        assert.ok(form.includes('method={formMethod}'));
        assert.ok(form.includes("const formMethod='post'"));
        assert.equal(form.includes('inputMode={keyboard}'), !f.nested);
        assert.equal(form.includes("const keyboard='numeric'"), !f.nested);
    }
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
    const login = (who = 'visitor') => flow.login(who, 'fixture');
    const status = f.protocol.challenge.challenge_status;
    const ask = async () => {
        reply(f.challenge, status);
        await login();
        sent('enter', { [f.username]: 'visitor', [f.password]: 'fixture' });
        assert.equal(flow.snapshot().challenge, true, 'défi déclaré');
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
        assert.doesNotMatch(
            [...r.storage.values.values()][0],
            /temporary|passphrase|ChallengeName/
        );
        assert.equal(r.create().connected(), true, 'rechargement après succès');
        store.clear();
        assert.equal(r.create().connected(), false);
    }
    const content = (o) => (f.nested ? o.suite : o);

    const both = structuredClone(f.accepted);
    Object.assign(content(both), content(f.challenge));
    if (f.mode === 'members') {
        assert.throws(
            () => r.pending(200, both),
            'sélection refuse deux membres'
        );
        content(both)[f.marker] = null;
        assert.throws(() => r.pending(200, both), 'null reste présent');
        assert.throws(() => r.pending(200, {}));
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
        sent('repeat', { [f.ticket]: 'temporary' });
        assert.equal(flow.snapshot().waiting, true);
        const count = calls.length;
        await flow.resend();
        assert.equal(calls.length, count);
        clock += 5001;
        assert.equal(calls.length, count);
        reply(f.limited(undefined), 429);
        await flow.resend();
        assert.equal(flow.snapshot().waiting, false);
        assert.equal(flow.snapshot().notice, 'limited');
        reply({ accepted: true });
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
    sent('check', { [f.ticket]: 'temporary', [f.input]: f.code });
    const invalid = structuredClone(f.accepted);
    delete content(invalid)[f.access][f.owner][f.nested ? 'claims' : 'grants'];
    const incomplete = structuredClone(f.accepted);
    delete content(incomplete)[f.access][f.owner].cle;
    const wrong = structuredClone(f.accepted);
    const proof = content(wrong)[f.access][f.proof];
    proof.unannounced = proof[f.key];
    delete proof[f.key];
    const unsupported = structuredClone(f.challenge);
    if (f.nested) unsupported.suite.verification.genre = 'other';
    else unsupported.ChallengeName = 'other';
    const empty = structuredClone(f.challenge);
    if (f.nested) empty.suite.verification.numero = '';
    else empty.Session = '';
    const missing = structuredClone(f.accepted);
    delete content(missing)[f.access];
    const malformed = structuredClone(f.accepted);
    content(malformed)[f.access][f.proof][f.key] = false;

    for (const [body, code] of [
        [both, 200],
        [{}, 200],
        [invalid, 200],
        [incomplete, 200],
        [wrong, 200],
        [unsupported, status],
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
    if (f.mode === 'literal') {
        const mismatch = structuredClone(f.accepted);
        content(mismatch)[f.choice] = f.nested ? String(f.ready) : 1;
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
    ]) {
        const { shape, mode, moved } = options;
        test(
            [stack, shape, mode, moved ? 'déplacé' : 'initial'].join(' '),
            (t) => execute(t, stack, options)
        );
    }
}
