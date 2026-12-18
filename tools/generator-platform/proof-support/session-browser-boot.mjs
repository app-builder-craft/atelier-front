import assert from 'node:assert/strict';

export async function assertNoScriptVisible(browser, origin, locale) {
    const context = await browser.newContext({
        javaScriptEnabled: false,
        serviceWorkers: 'block',
    });
    try {
        const page = await context.newPage();
        await page.goto(origin + '/' + locale + '/');
        const warning = page.locator(`noscript p[lang="${locale}"]`);
        await warning.waitFor({ state: 'visible' });
        assert.ok((await warning.innerText()).trim(), 'noscript ' + locale);
        assert.ok(
            await warning.evaluate((node) => {
                const { x, y, width, height } = node.getBoundingClientRect();
                return node.contains(
                    document.elementFromPoint(x + width / 2, y + height / 2)
                );
            }),
            'noscript masqué ' + locale
        );
    } finally {
        await context.close();
    }
}

export async function assertBootBeforeApplication(
    browser,
    origin,
    locale,
    title
) {
    await assertNoScriptVisible(browser, origin, locale);
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    let release;
    const gate = new Promise((resolve) => {
        release = resolve;
    });
    try {
        await page.addInitScript(() => {
            window.__bootCspViolations = [];
            document.addEventListener('securitypolicyviolation', (event) => {
                window.__bootCspViolations.push(event.violatedDirective);
            });
        });
        await page.route('**/*', async (route) => {
            if (route.request().resourceType() === 'script') await gate;
            await route.continue();
        });
        await page.emulateMedia({
            colorScheme: 'light',
            reducedMotion: 'reduce',
        });
        await page.goto(origin + '/' + locale + '/', { waitUntil: 'commit' });
        const boot = page.locator('.socle-boot');
        await boot.waitFor({ state: 'visible' });
        const check = (name, actual, expected) =>
            assert.equal(
                actual,
                expected,
                `boot-${locale} ${name} attendu=${JSON.stringify(expected)} reçu=${JSON.stringify(actual)}`
            );
        check('titre', await page.title(), title);
        check('lang', await page.locator('html').getAttribute('lang'), locale);
        check('aria-hidden', await boot.getAttribute('aria-hidden'), 'true');
        check(
            'fond clair',
            await boot.evaluate(
                (node) => getComputedStyle(node).backgroundColor
            ),
            'rgb(240, 240, 240)'
        );
        const animations = await boot.evaluate((node) =>
            node
                .getAnimations({ subtree: true })
                .map((animation) => animation.animationName ?? 'autre')
        );
        check(
            'animations actives ' + animations.join(', '),
            animations.length,
            0
        );
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.waitForFunction(
            () =>
                getComputedStyle(document.querySelector('.socle-boot'))
                    .backgroundColor === 'rgb(24, 24, 24)'
        );
        const logo = boot.locator('img');
        if (await logo.count()) {
            await page.waitForFunction(() => {
                const img = document.querySelector('.socle-boot img');
                return (
                    img?.naturalWidth > 0 &&
                    (!document.querySelector('.socle-boot source') ||
                        new URL(img.currentSrc).pathname.endsWith(
                            '/logo-dark.svg'
                        ))
                );
            });
        } else {
            await boot.locator('.socle-boot__indicator').waitFor();
        }
        release();
        await boot.waitFor({ state: 'detached' });
        assert.deepEqual(
            await page.evaluate(() => window.__bootCspViolations),
            []
        );
    } finally {
        release();
        await context.close();
    }
}
