import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import ts from 'typescript';
import { renderTabSessionProjection } from './renderers/angular-session-tab-renderer.mjs';
import {
    angularLimitSource,
    responseLimitSource,
    responseStreamSource,
} from './renderers/response-limits-renderer.mjs';
import { renderActionRequestV2Validation } from './renderers/action-request-v2-renderer-shared.mjs';

async function execute(source) {
    const javascript = ts.transpileModule(source, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ES2022,
        },
    }).outputText;
    return import(
        'data:text/javascript;base64,' +
            Buffer.from(javascript).toString('base64')
    );
}
const { parseResponseBytes, readResponseJson, responseLimit } = await execute(
    responseLimitSource() + responseStreamSource()
);
const bytes = (text) => new TextEncoder().encode(text);

test('G5 valide la configuration par client', () => {
    assert.equal(responseLimit(), 64 * 1024 ** 2);
    for (const invalid of [
        0,
        -1,
        0.5,
        NaN,
        Infinity,
        Number.MAX_SAFE_INTEGER + 1,
    ])
        assert.throws(() => responseLimit(invalid), /RESPONSE_LIMIT_CONFIG/);
});
test('les réponses larges, les chaînes et les caractères structurels cités restent lisibles', () => {
    for (const value of [
        Array(10000).fill(1),
        'a'.repeat(1000000),
        '[{"'.repeat(600),
    ]) {
        const input = bytes(JSON.stringify(value));
        assert.deepEqual(parseResponseBytes(input, input.length), value);
    }
});
test('500 niveaux passent, 501 échouent avant la descente', () => {
    const nested = (n) => bytes('['.repeat(n) + '0' + ']'.repeat(n));
    assert.doesNotThrow(() => parseResponseBytes(nested(500), 2000));
    assert.throws(
        () => parseResponseBytes(nested(501), 2000),
        /RESPONSE_TOO_DEEP/
    );
    assert.throws(() => parseResponseBytes(bytes('{'), 20), SyntaxError);
    assert.throws(
        () => parseResponseBytes(new Uint8Array([0xff]), 1),
        /RESPONSE_INVALID_UTF8/
    );
    const prefixed = bytes(")]}',\n42");
    assert.equal(parseResponseBytes(prefixed, prefixed.length, true), 42);
    assert.throws(
        () => parseResponseBytes(prefixed, prefixed.length),
        SyntaxError
    );
});
test('octets réels à N et N+1 sur succès et erreur', async () => {
    for (const status of [200, 422]) {
        const body = () =>
            new Response('"é"', { status, headers: { 'Content-Length': '1' } });
        assert.equal(
            await readResponseJson(body(), 4, new AbortController()),
            'é'
        );
        await assert.rejects(
            readResponseJson(body(), 3, new AbortController()),
            /RESPONSE_TOO_LARGE/
        );
    }
    assert.equal(
        await readResponseJson(
            new Response(null, { status: 204 }),
            1,
            new AbortController()
        ),
        null
    );
});
test('arrête le producteur sans longueur déclarée dès le dépassement', async () => {
    let cancelled = false;
    let fragments = 0;
    const controller = new AbortController();
    const response = new Response(
        new ReadableStream({
            pull(stream) {
                if (++fragments <= 4) stream.enqueue(bytes('é'));
                else stream.close();
            },
            cancel() {
                cancelled = true;
            },
        })
    );
    await assert.rejects(
        readResponseJson(response, 3, controller),
        /RESPONSE_TOO_LARGE/
    );
    assert.ok(cancelled && controller.signal.aborted);
});
test('T21 transmet quarante champs déclarés et refuse les propriétés étrangères avant émission', async () => {
    const fields = Array.from({ length: 40 }, (_, i) => ({
        name: i === 39 ? 'z'.repeat(257) : 'field' + i,
        validations: [],
    }));
    const source = renderActionRequestV2Validation(
        { id: 'sample', port: { input: { fields } } },
        'class InvalidPayloadError extends Error {}',
        { enforceBackendConstraints: true }
    );
    const { validateSampleInput } = await execute(source);
    const input = Object.fromEntries(fields.map(({ name }) => [name, 'ok']));
    let sent;
    const send = (value) => {
        sent = validateSampleInput(value);
    };
    assert.doesNotThrow(
        () => send(input),
        'les 40 champs déclarés doivent être transmis'
    );
    assert.deepEqual(sent, input);
    for (const bad of [
        { ...input, extra: 'no' },
        { ...input, [Symbol()]: 'no' },
        Object.defineProperty({ ...input }, 'other', {
            get() {
                throw new Error('getter invoked');
            },
        }),
    ]) {
        sent = undefined;
        assert.throws(
            () => send(bad),
            (err) => err.constructor.name === 'InvalidPayloadError'
        );
        assert.equal(sent, undefined);
    }
});

test('jeton fictif de 8193 caractères, syntaxe du jeton et borne G6', async () => {
    const { sessionToken, restoreTabSession, TAB_SESSION_MAX_CHARS } =
        await execute(
            'class SessionFailure extends Error {}\n' +
                renderTabSessionProjection()
        );
    assert.equal(sessionToken('a'.repeat(8193)).length, 8193);
    assert.throws(() => sessionToken('a b'), /SESSION_RESULT/);
    assert.throws(
        () =>
            restoreTabSession(
                ' '.repeat(TAB_SESSION_MAX_CHARS + 1),
                'app',
                'digest',
                {}
            ),
        /SESSION_RESULT/
    );
});

test(
    'le serveur observe la fermeture avant la fin du corps sur les deux transports natifs',
    { timeout: 15000 },
    async (t) => {
        await import('@angular/compiler');
        const { FetchBackend, HttpRequest, ɵHTTP_FETCH_MAX_RESPONSE_SIZE } =
            await import('@angular/common/http');
        const { createEnvironmentInjector, NgZone } =
            await import('@angular/core');
        const { lastValueFrom } = await import('rxjs');
        const injector = createEnvironmentInjector(
            [
                FetchBackend,
                {
                    provide: NgZone,
                    useValue: { runOutsideAngular: (fn) => fn() },
                },
                { provide: ɵHTTP_FETCH_MAX_RESPONSE_SIZE, useValue: null },
            ],
            null
        );
        t.after(() => injector.destroy());
        const source = angularLimitSource().replace(
            /from '([^']+)'/g,
            (_, name) => 'from ' + JSON.stringify(import.meta.resolve(name))
        );
        const { limitedRequest } = await execute(source);
        for (const profile of ['angular', 'react']) {
            for (const status of [200, 422])
                await t.test(profile + ' ' + status, async (t) => {
                    let completed = false;
                    let signalClose;
                    const closed = new Promise((resolve) => {
                        signalClose = resolve;
                    });
                    const server = createServer((_req, res) => {
                        res.writeHead(status, {
                            'Content-Type': 'application/json',
                        });
                        res.write('[');
                        const fragment = setInterval(
                            () => res.write('123,'),
                            10
                        );
                        const terminal = setTimeout(() => {
                            completed = true;
                            res.end('0]');
                        }, 2000);
                        res.once('close', () => {
                            clearInterval(fragment);
                            clearTimeout(terminal);
                            signalClose();
                        });
                    });
                    server.listen(0, '127.0.0.1');
                    await once(server, 'listening');
                    t.after(() => {
                        server.closeAllConnections();
                        return new Promise((resolve) => server.close(resolve));
                    });
                    const url = 'http://127.0.0.1:' + server.address().port;
                    if (profile === 'angular') {
                        const backend = injector.get(FetchBackend);
                        await assert.rejects(
                            lastValueFrom(
                                limitedRequest(
                                    new HttpRequest('GET', url),
                                    (req) => backend.handle(req),
                                    3
                                )
                            ),
                            (error) =>
                                status === 200
                                    ? error.message === 'RESPONSE_TOO_LARGE'
                                    : error.status === status &&
                                      error.error?.message ===
                                          'RESPONSE_TOO_LARGE'
                        );
                    } else {
                        const controller = new AbortController();
                        const response = await fetch(url, {
                            signal: controller.signal,
                        });
                        await assert.rejects(
                            readResponseJson(response, 3, controller),
                            /RESPONSE_TOO_LARGE/
                        );
                    }
                    await closed;
                    assert.equal(
                        completed,
                        false,
                        'le serveur a envoyé tout le corps'
                    );
                });
        }
    }
);
