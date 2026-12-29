import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

import { appearance, controlPage, stable } from './browser-checks.mjs';
import { openFixture } from './fixture.mjs';
import { frameService, TOKEN } from '../proof-support/frame-service.mjs';

const codes = ['D1', 'D2', 'D3', 'D4', 'D6'];
export const casesOf = (form) => [
    ...(form === 'code' ? codes : []),
    ...(form !== 'none' ? ['D5', 'D7', 'D8'] : []),
    'D9',
    'D10',
];

export async function playCase(browser, name, subject, examples) {
    const s = subject;
    const service = frameService(s);
    service.assertPlayable();
    const fixture = await openFixture(browser, s, examples, {
        automatic: true,
    });
    const j = fixture.journey;
    const { page, code } = j;
    const storage = () => page.evaluate(() => Object.values(sessionStorage));
    const signed = async () =>
        expect
            .poll(async () =>
                (await storage()).some((value) => value.includes(TOKEN))
            )
            .toBe(true);
    const closed = async () => expect.poll(storage).toEqual([]);
    const message = (id) =>
        expect(
            page
                .getByRole('alert')
                .or(page.getByRole('status'))
                .filter({ hasText: s.text(id) })
                .filter({ visible: true })
                .first()
        ).toBeVisible();
    const control = async (mode) => {
        await appearance(page, mode);
        await stable(page);
        await controlPage(page, { locale: s.locale });
    };
    try {
        await j.goto(s.home);
        switch (name) {
            case 'D1': {
                await j.ask();
                await expect(code).toHaveAttribute('type', 'text');
                await closed();
                await page.reload();
                await expect(j.user).toBeVisible();
                await j.ask();
                const number = service.code();
                await j.context.grantPermissions(['clipboard-write'], {
                    origin: new URL(page.url()).origin,
                });
                await page.evaluate(
                    (value) => navigator.clipboard.writeText(value),
                    ' ' + number.slice(0, 3) + ' ' + number.slice(3) + ' '
                );
                await code.focus();
                await page.keyboard.press('ControlOrMeta+v');
                await j.verify(undefined, undefined, { fill: false });
                await j.waits(s.landing);
                await page.reload();
                await signed();
                const tab = await j.newTab();
                try {
                    await tab.goto(j.at(s.landing.path));
                    await expect(tab).toHaveURL(j.at(s.signIn.path));
                } finally {
                    await tab.close();
                }
                break;
            }
            case 'D2': {
                await j.ask();
                const status = service.refused.check;
                if (status) {
                    await j.verify(service.denied('check', status), status);
                    await message('app.signin.refused');
                    await expect(code).toBeFocused();
                    await closed();
                }
                await j.verify();
                await j.waits(s.landing);
                break;
            }
            case 'D3': {
                await j.ask();
                const again = j.button('app.signin.resend');
                if (service.steps.repeat) {
                    if (service.delayed) {
                        j.respond(
                            'repeat',
                            service.again('visitor'),
                            service.limited(2),
                            429
                        );
                        await again.click();
                        await expect(again).toBeDisabled();
                        await expect(again).toBeEnabled();
                    }
                    j.respond(
                        'repeat',
                        service.again('visitor'),
                        service.sent()
                    );
                    await again.click();
                    await message('app.signin.sent');
                } else await expect(again).toHaveCount(0);
                if (service.expired) {
                    await j.verify(
                        service.denied('check', service.expired),
                        service.expired
                    );
                    await message('app.signin.expired');
                    await closed();
                }
                break;
            }
            case 'D4':
                await j.ask();
                await j.button('app.signin.cancel').click();
                await expect(j.user).toBeVisible();
                await closed();
                await j.connect();
                await signed();
                break;
            case 'D5': {
                const menu = [
                    { label: 'Entrée fictive', path: s.landing.path },
                ];
                await j.connect({ menu, edit: service.deviant });
                await page.reload();
                await signed();
                await expect(
                    page.getByText('ne-pas-garder', { exact: true })
                ).toHaveCount(0);
                await j.logout();
                await closed();
                if (s.form === 'code') {
                    await j.ask();
                    await j.verify(service.opened({ edit: service.broken }));
                    await closed();
                }
                await page.setViewportSize({ width: 360, height: 800 });
                await j.goto(s.signIn);
                await j.connect({ menu });
                await j.logout();
                await closed();
                break;
            }
            case 'D6': {
                await j.submit(service.denied('enter', 500), 500);
                await message('app.signin.unavailable');
                await expect(j.user).toBeFocused();
                await closed();
                await j.connect();
                break;
            }
            case 'D7':
                await j.connect();
                await j.logout(
                    service.closes ? { status: 401, body: {} } : undefined
                );
                await closed();
                if (service.closes) {
                    await message('socle.session.expired');
                    await page.reload();
                    await expect(
                        page.getByText(s.text('socle.session.expired'), {
                            exact: true,
                        })
                    ).toHaveCount(0);
                }
                break;
            case 'D8': {
                const target = s.served[0] ?? s.landing;
                await j.goto(target);
                await j.waits(s.signIn);
                const [due] = s.stages;
                if (due) {
                    await j.connect({ due: due.id });
                    await j.goto(target);
                    await j.waits(due.page);
                } else {
                    await j.connect({
                        paths: s.served.map(({ path }) => path),
                    });
                    await j.goto(target);
                    await j.waits(target);
                }
                break;
            }
            case 'D9': {
                await page.setViewportSize({ width: 360, height: 800 });
                await control('light');
                await control('dark');
                const [other] = s.languages.filter(
                    ({ code: locale }) => locale !== s.locale
                );
                if (other) {
                    await page.goto(
                        new URL('/' + other.code + s.home.path, page.url()).href
                    );
                    await expect(page.locator('html')).toHaveAttribute(
                        'lang',
                        other.code
                    );
                }
                break;
            }
            case 'D10': {
                const html = await readFile(
                    join(s.build, s.locale, 'index.html'),
                    'utf8'
                );
                let cut = true;
                await page.route('**/*.js', (route) => {
                    const file = new URL(route.request().url()).pathname
                        .split('/')
                        .at(-1);
                    return cut && !html.includes(file)
                        ? route.abort('connectionfailed')
                        : route.fallback();
                });
                await page.reload();
                await message('socle.page.failed');
                cut = false;
                await j.button('socle.page.retry').click();
                await expect(j.button('socle.page.retry')).toBeHidden();
                await j.waits(s.home);
                // Les erreurs de chargement sont provoquées par D10.
                j.finish();
                return;
            }
            default:
                assert.fail('CAS_CADRE_INCONNU ' + name);
        }
        // Les refus HTTP du cadre peuvent être intentionnels.
        await fixture.finish();
    } finally {
        await j.dispose();
    }
}
