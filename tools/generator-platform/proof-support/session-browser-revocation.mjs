import assert from 'node:assert/strict';

export const REVOCATION_CASES = Object.freeze(['RV1', 'RV2', 'RV3']);

export function revocationCases({
    origin,
    key,
    backend,
    logoutLabel,
    login,
    expectPage,
}) {
    async function verify(browser, mode) {
        // Le journal ne garde que la première ligne. Les détails Playwright
        // restent dans la cause, sans exposer de données de session.
        const at = (step) => (cause) => {
            if (mode === 'success')
                throw new Error(`RV1/success/${step}`, { cause });
            if (mode !== 'network' && mode !== 'server') throw cause;
            throw new Error(`RV2/${mode}/${step}`, { cause });
        };
        const context = await browser.newContext();
        try {
            const page = await context.newPage();
            await login(page, origin, 'un').catch(at('login'));
            await expectPage(page, 'dashboard').catch(at('dashboard'));
            const record = () =>
                page.evaluate((name) => sessionStorage.getItem(name), key);
            assert.ok(await record(), 'session initiale absente');
            const start = backend.requests.length;
            const sent = [];
            const responses = [];
            page.on('response', (response) => {
                if (new URL(response.url()).pathname.endsWith('/revoke'))
                    responses.push(response.status());
            });
            const navigations = [];
            page.on('framenavigated', (frame) => {
                if (frame === page.mainFrame())
                    navigations.push(new URL(frame.url()).pathname);
            });
            page.on('request', (request) => {
                if (['fetch', 'xhr'].includes(request.resourceType()))
                    sent.push(new URL(request.url()).pathname);
            });
            if (mode === 'network')
                await page.route(
                    (url) => url.pathname.endsWith('/revoke'),
                    (route) => route.abort('failed')
                );
            if (mode === 'server') backend.setMode('unavailable');
            if (mode === 'unauthorized') backend.setMode('expire');
            await page.getByRole('button', { name: logoutLabel }).click();
            await expectPage(page, 'enter').catch(at('return'));
            await page.waitForLoadState('networkidle');
            assert.equal(await record(), null, mode);
            const calls = backend.requests.slice(start);
            if (mode === 'absent') {
                assert.deepEqual(sent, []);
                assert.deepEqual(calls, []);
                return;
            }
            assert.equal(sent.length, 1, mode);
            assert.ok(sent[0].endsWith('/revoke'), sent[0]);
            if (mode === 'network') {
                assert.deepEqual(calls, []);
                return;
            }
            assert.deepEqual(
                responses,
                [{ success: 200, server: 503, unauthorized: 401 }[mode]],
                mode
            );
            assert.equal(calls.length, 1, mode);
            assert.equal(calls[0].role, 'revoke');
            assert.equal(calls[0].authorization, 'Bearer jeton-un');
            if (mode === 'unauthorized')
                assert.deepEqual(
                    navigations,
                    [new URL(page.url()).pathname],
                    'une seule navigation après 401'
                );
        } finally {
            backend.setMode('normal');
            await context.close();
        }
    }
    return {
        RV1: (browser) => verify(browser, 'success'),
        async RV2(browser) {
            await verify(browser, 'network');
            await verify(browser, 'server');
        },
        RV3: (browser) => verify(browser, 'unauthorized'),
        RV4: (browser) => verify(browser, 'absent'),
    };
}
