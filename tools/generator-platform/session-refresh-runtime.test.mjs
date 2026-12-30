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
            return new Promise((respond) =>
                calls.push({ url, ...init, respond })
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
        }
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
    const { calls, applied, player } = await controller(t, mutant);
    const [start, signal] = calls;
    assert.equal(start.url, 'https://service.example/api/sessions');
    assert.equal(signal.url, 'https://service.example/api/signal');
    for (const call of calls) {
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
}

test('le rythme annoncé continue quand le flux est silencieux', (t) => poll(t));
test('le témoin refuse la suppression de la relecture de secours', async (t) => {
    await assert.rejects(
        poll(t, ['this.schedulePoll(Math.random() * POLL);', '']),
        /le rythme de secours relit sans signal/
    );
});
