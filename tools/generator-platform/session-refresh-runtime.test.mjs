import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import ts from 'typescript';
import {
    renderSessionRefresh,
    sessionRefreshFiles,
} from './renderers/session-refresh-renderer.mjs';
import { renderOperationAccess } from './renderers/session-operation-access.mjs';
import { renderSessionProjection } from './renderers/angular-application-session-renderer.mjs';

const binding = {
    contract_id: 'studio',
    service_id: 'service',
    path: '/sessions',
    signalPath: '/signal',
    pollSeconds: 3600,
};
const headers = { 'Content-Type': 'application/json', ETag: '"un"' };
const requestTick = () => new Promise((resolve) => setImmediate(resolve));

async function controller(t, mutant, pollSeconds = binding.pollSeconds) {
    const root = await mkdtemp(join(tmpdir(), 'session-relecture-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const configuration = { ...binding, pollSeconds };
    const files = {
        ...sessionRefreshFiles(configuration),
        'operation-access.ts': renderOperationAccess(false),
        'session.projection.ts': renderSessionProjection(
            false,
            false,
            true,
            true,
            binding
        ),
    };
    if (mutant) {
        const source = renderSessionRefresh(configuration);
        files['session.refresh.ts'] = source.replace(...mutant);
        assert.notEqual(files['session.refresh.ts'], source);
    }
    for (const [path, input] of Object.entries(files)) {
        const emitted = ts.transpileModule(input, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2023,
            },
        }).outputText;
        await writeFile(join(root, path.replace(/\.ts$/, '.js')), emitted);
    }
    const load = createRequire(join(root, 'entry.js'));
    const { SessionRefresh } = load('./session.refresh.js');
    const calls = [];
    const applied = [];
    const view = Object.assign(new EventTarget(), {
        document: Object.assign(new EventTarget(), {
            visibilityState: 'visible',
        }),
        navigator: { onLine: true },
        fetch(url, init) {
            return new Promise((respond, reject) =>
                calls.push({ url, ...init, respond, reject })
            );
        },
    });
    let token = 'initial';
    const player = new SessionRefresh(
        view,
        [
            {
                contract_id: binding.contract_id,
                service_id: binding.service_id,
                base_url: 'https://service.example/api',
            },
        ],
        {
            identity: () => token,
            apply: (identity, data) => {
                applied.push({ identity, data });
                return true;
            },
            expire: (identity) => {
                applied.push({ expired: identity });
            },
        },
        undefined,
        'en'
    );
    t.after(() => {
        player.dispose();
        for (const call of calls)
            call.respond(new Response(null, { status: 204 }));
    });
    return {
        calls,
        applied,
        view,
        player,
        switchSession(value) {
            token = value;
            player.sync();
        },
    };
}

async function serial(t, mutant) {
    const { calls, applied, player, switchSession } = await controller(
        t,
        mutant
    );
    const [start, signal] = calls;
    assert.equal(start.url, 'https://service.example/api/sessions');
    assert.equal(signal.url, 'https://service.example/api/signal');
    for (const call of calls) {
        assert.equal(call.headers['Accept-Language'], 'en');
        assert.equal(call.headers.Authorization, 'Bearer initial');
        assert.equal(call.credentials, 'omit');
        assert.equal(call.redirect, 'error');
        assert.equal(call.cache, 'no-store');
    }
    player.refresh();
    player.refresh();
    assert.equal(
        calls.length,
        2,
        'la relecture garde une seule requête active'
    );
    start.respond(new Response('{"menu":[]}', { headers }));
    await requestTick();
    assert.equal(calls.length, 3, 'une relance est due après la réponse');
    assert.equal(calls[2].headers['If-None-Match'], '"un"');
    calls[2].respond(new Response(null, { status: 304 }));
    await requestTick();
    assert.deepEqual(applied, [{ identity: 'initial', data: { menu: [] } }]);
    switchSession('suivant');
    assert.equal(calls[3].headers.Authorization, 'Bearer suivant');
    assert.equal(
        calls[3].headers['If-None-Match'],
        undefined,
        'l’ancien ETag ne suit pas le nouveau jeton'
    );
}
test('une seule relecture, relance gardée et ETag lié au jeton', (t) =>
    serial(t));
test('le témoin refuse la perte de la file à une relecture', async (t) => {
    await assert.rejects(
        serial(t, ['if (this.reading) { this.pending = true; return; }', '']),
        /la relecture garde une seule requête active/
    );
});

async function late(t, mutant) {
    const { calls, applied, switchSession } = await controller(t, mutant);
    const [old, oldSignal] = calls;
    switchSession('suivant');
    assert.equal(old.signal.aborted, true);
    assert.equal(oldSignal.signal.aborted, true);
    old.respond(new Response('{"menu":["ancien"]}', { headers }));
    await requestTick();
    assert.deepEqual(
        applied,
        [],
        'projection tardive de la session précédente'
    );
    const next = calls.find((call) => call.url === old.url && call !== old);
    assert.equal(next.headers.Authorization, 'Bearer suivant');
    assert.equal(next.headers['If-None-Match'], undefined);
}

test('une réponse tardive est ignorée même si le réseau livre le corps après la coupure', (t) =>
    late(t));
test('le témoin rougit si les deux contrôles de retour sont supprimés', async (t) => {
    await assert.rejects(
        late(t, [
            'const current = () => !controller.signal.aborted && this.session.identity() === identity;',
            'const current = () => true;',
        ]),
        /projection tardive de la session précédente/
    );
});

async function foreground(t, mutant) {
    const { calls, view, player } = await controller(t, mutant);
    const [initial, signal] = calls;
    initial.respond(new Response(null, { status: 304 }));
    await requestTick();
    view.document.visibilityState = 'hidden';
    view.document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(
        signal.signal.aborted,
        true,
        'le flux se ferme en arrière-plan'
    );
    player.refresh();
    assert.equal(calls.length, 2);
    view.document.visibilityState = 'visible';
    view.document.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(
        calls.slice(2).map(({ url }) => new URL(url).pathname),
        ['/api/sessions', '/api/signal']
    );
}
test('le flux est coupé quand le document devient caché puis reprend au retour', (t) =>
    foreground(t));
test('le témoin refuse un flux qui écoute encore en arrière-plan', async (t) => {
    await assert.rejects(
        foreground(t, [
            "this.view.document.visibilityState === 'visible' && ",
            '',
        ]),
        /le flux se ferme en arrière-plan/
    );
});

test('les trames SSE sont relues même fragmentées et les commentaires n’invalident rien', async (t) => {
    const { calls } = await controller(t);
    calls[0].respond(new Response(null, { status: 304 }));
    await requestTick();
    let stream;
    calls[1].respond(
        new Response(
            new ReadableStream({
                start(run) {
                    stream = run;
                },
            }),
            {
                headers: { 'Content-Type': 'text/event-stream' },
            }
        )
    );
    const utf8 = new TextEncoder();
    stream.enqueue(utf8.encode(': battement\r\n\r\n'));
    stream.enqueue(utf8.encode('event: re'));
    await requestTick();
    assert.equal(calls.length, 2);
    stream.enqueue(utf8.encode('lis\r\ndata:\r'));
    stream.enqueue(utf8.encode('\n\r\n'));
    await requestTick();
    assert.equal(calls.length, 3);
    stream.close();
});

async function poll(t, mutant) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(Math, 'random', () => 0.5);
    const { calls } = await controller(t, mutant, 1);
    calls[0].respond(new Response(null, { status: 304 }));
    await requestTick();
    t.mock.timers.tick(499);
    assert.equal(calls.length, 2);
    t.mock.timers.tick(1);
    assert.equal(calls.length, 3, 'le rythme de secours relit sans signal');
    calls[2].respond(new Response(null, { status: 304 }));
    await requestTick();
    t.mock.timers.tick(1000);
    assert.equal(
        calls.length,
        4,
        'le sondage continue au-delà du premier passage'
    );
}

test('le rythme annoncé continue quand le flux est silencieux', (t) => poll(t));
test('le témoin refuse la suppression de la relecture de secours', async (t) => {
    await assert.rejects(
        poll(t, ['this.schedulePoll(Math.random() * POLL);', '']),
        /le rythme de secours relit sans signal/
    );
});

test('un 401 de relecture expire le jeton qui a lancé la requête', async (t) => {
    const { calls, applied } = await controller(t);
    calls[0].respond(new Response(null, { status: 401 }));
    await requestTick();
    assert.deepEqual(applied, [{ expired: 'initial' }]);
});

test('le 401 du signal expire la session même si la relecture échoue', async (t) => {
    const { calls, applied } = await controller(t);
    calls[0].respond(new Response(null, { status: 500 }));
    calls[1].respond(new Response(null, { status: 401 }));
    await requestTick();
    assert.deepEqual(applied, [{ expired: 'initial' }]);
});

test('403, 429, 503 et 401 tardif du signal ne ferment aucune session', async (t) => {
    for (const status of [403, 429, 503, 401]) {
        const { calls, applied, player, switchSession } = await controller(t);
        if (status === 401) switchSession('suivant');
        calls[1].respond(new Response(null, { status }));
        await requestTick();
        assert.deepEqual(applied, []);
        player.dispose();
    }
});

test('une coupure réseau du signal conserve la session', async (t) => {
    const { calls, applied, player } = await controller(t);
    calls[1].reject(new TypeError('connexion interrompue'));
    await requestTick();
    assert.deepEqual(applied, []);
    player.dispose();
});

test('un flux muet augmente le délai et un battement reçu le réinitialise', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
    t.mock.method(Math, 'random', () => 0.5);
    const { calls } = await controller(t);
    const signals = () => calls.filter(({ url }) => url.endsWith('/signal'));
    for (const [index, wait] of [1500, 3000, 1500].entries()) {
        const call = signals()[index];
        let stream;
        call.respond(
            new Response(
                new ReadableStream({
                    start(writer) {
                        stream = writer;
                        call.signal.addEventListener(
                            'abort',
                            () => writer.error(call.signal.reason),
                            { once: true }
                        );
                    },
                }),
                { headers: { 'Content-Type': 'text/event-stream' } }
            )
        );
        await requestTick();
        if (index === 2) {
            t.mock.timers.tick(30000);
            stream.enqueue(new TextEncoder().encode(': battement\n\n'));
            await requestTick();
        }
        t.mock.timers.tick(35000);
        await requestTick();
        assert.ok(call.signal.aborted);
        t.mock.timers.tick(wait - 1);
        assert.equal(
            signals().length,
            index + 1,
            'le délai d’un flux muet augmente'
        );
        t.mock.timers.tick(1);
        assert.equal(
            signals().length,
            index + 2,
            'le battement reçu remet le délai à zéro'
        );
    }
});

test('un service qui ouvre puis coupe en boucle est rappelé de moins en moins', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
    t.mock.method(Math, 'random', () => 0.5);
    const { calls, player } = await controller(t);
    const signals = () => calls.filter(({ url }) => url.endsWith('/signal'));
    for (const [index, wait] of [1500, 3000, 6000].entries()) {
        signals()[index].respond(
            new Response('event: relis\ndata:\n\n', {
                headers: { 'Content-Type': 'text/event-stream' },
            })
        );
        await requestTick();
        await requestTick();
        t.mock.timers.tick(wait - 1);
        assert.equal(
            signals().length,
            index + 1,
            'le signal d’ouverture ne remet pas le délai à zéro'
        );
        t.mock.timers.tick(1);
        assert.equal(signals().length, index + 2);
    }
    player.dispose();
});
