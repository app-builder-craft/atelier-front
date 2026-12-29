import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { intercept, ORIGIN } from '../proof-support/browser-network.mjs';
import { TOKEN } from '../proof-support/frame-service.mjs';

export async function openSession(
    browser,
    { subject: s, service, pageApi, width = 1280 }
) {
    const context = await browser.newContext({
        locale: s.locale,
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
        viewport: { width, height: 800 },
    });
    context.setDefaultTimeout(5000);
    const page = await context.newPage();
    const at = (path) => ORIGIN + '/' + s.locale + path;
    const goto = (target) => page.goto(at(target.path));
    const waits = (target) => expect(page).toHaveURL(at(target.path));
    const named = (role, id) =>
        page.getByRole(role, { name: s.text(id), exact: true });
    const button = (id) => named('button', id);
    const user = page.locator('[autocomplete="username"]');
    const password = page.locator('[autocomplete="current-password"]');
    const code = page.locator('[autocomplete="one-time-code"]');
    const queue = [];
    const calls = [];
    const faults = [];
    const steps = Object.entries(service.steps ?? {}).filter(
        ([, operation]) => operation
    );
    const network = await intercept(context, {
        page,
        subject: s,
        blame: (kind, reason) => faults.push(kind + ' ' + reason),
        async api(route, request, url, origin) {
            const name = steps.find(
                ([, operation]) =>
                    operation.method === request.method() &&
                    service.address(operation) === url.pathname
            )?.[0];
            if (!name) return pageApi(route, request, url, origin);
            try {
                const next = queue.shift();
                assert.equal(next?.name, name, 'APPEL_SESSION_INATTENDU');
                assert.equal(url.search, '', 'REQUETE_SESSION_INATTENDUE');
                assert.equal(
                    request.headers().authorization ?? null,
                    name === 'close' ? 'Bearer ' + TOKEN : null
                );
                assert.deepEqual(
                    request.postDataJSON(),
                    next.sent,
                    'CORPS_SESSION_INATTENDU'
                );
                calls.push(name);
                await next.hold;
                await route.fulfill(
                    next.body === undefined
                        ? { status: next.status }
                        : { status: next.status, json: next.body }
                );
            } catch (error) {
                faults.push(error.message);
                await route.abort().catch(() => undefined);
            }
        },
    });
    const respond = (name, sent, body, status = 200, hold) =>
        queue.push({ name, sent, body, status, hold });

    async function submit(body, status, hold) {
        const fields = s.form === 'code' ? [] : service.directFields();
        const credentials =
            s.form === 'code'
                ? service.credentials('visitor')
                : Object.fromEntries(
                      fields.map(({ name, value }) => [name, value])
                  );
        respond('enter', credentials, body, status, hold);
        if (s.form === 'code') {
            await user.fill(service.account('visitor'));
            await password.fill(service.secret());
            await button('app.signin.login').click();
        } else {
            for (const { label, value } of fields)
                await page
                    .getByLabel(s.label(label), { exact: true })
                    .fill(value);
            await page
                .getByRole('button', {
                    name: s.label(service.submit),
                    exact: true,
                })
                .click();
        }
    }

    async function ask() {
        await submit(service.pending(), service.challengeStatus);
        await expect(code).toBeVisible();
    }

    async function verify(
        body = service.opened(),
        status,
        { fill = true } = {}
    ) {
        respond('check', service.proof('visitor'), body, status);
        if (fill) await code.fill(service.code());
        await button('app.signin.verify').click();
    }

    async function connect(options = {}) {
        assert.ok(s.session, 'SESSION_NON_DECLAREE ' + s.app);
        const body = service.opened(options);
        if (page.url() !== at(s.signIn.path)) await goto(s.signIn);
        if (s.form === 'code') {
            await ask();
            await verify(body);
        } else await submit(body, s.session.producer.response_status);
        await waits(
            s.stages.find(({ id }) => id === options.due)?.page ?? s.landing
        );
    }

    const leave = button('app.logout').or(named('menuitem', 'app.logout'));
    function prepareLogout(
        answer = service.closes ? service.closed() : undefined
    ) {
        if (answer) respond('close', null, answer.body, answer.status);
    }
    async function logout(answer) {
        prepareLogout(answer);
        // Le cadre peut se dessiner après l'adresse. La sortie est directe, ou
        // derrière un bouton visible à cette largeur.
        const openers = page
            .locator('header')
            .locator(
                'summary, button[aria-expanded="false"], button[popovertarget]'
            )
            .filter({ visible: true });
        await expect(async () => {
            if (await leave.isVisible()) return;
            for (const opener of await openers.all()) {
                if (!(await opener.isEnabled())) continue;
                await opener.click({ timeout: 1000 });
                if (await leave.isVisible()) return;
                await page.keyboard.press('Escape');
            }
            await expect(leave, 'SORTIE_INACCESSIBLE').toBeVisible({
                timeout: 1,
            });
        }).toPass({ timeout: 5000 });
        await leave.click();
        await waits(s.signIn);
    }
    return {
        ...network,
        page,
        context,
        at,
        goto,
        waits,
        button,
        code,
        user,
        calls,
        respond,
        submit,
        ask,
        verify,
        connect,
        prepareLogout,
        logout,
        finish() {
            assert.deepEqual(faults, [], 'TRAFIC_NAVIGATEUR');
            assert.equal(queue.length, 0, 'REPONSE_SESSION_NON_CONSOMMEE');
        },
        dispose: () => context.close(),
    };
}
