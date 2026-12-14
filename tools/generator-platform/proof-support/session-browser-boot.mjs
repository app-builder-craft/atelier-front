import assert from 'node:assert/strict';

export async function assertBootBeforeApplication(
    browser,
    origin,
    locale,
    title
) {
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
        assert.equal(await page.title(), title);
        assert.equal(await page.locator('html').getAttribute('lang'), locale);
        assert.equal(await boot.getAttribute('aria-hidden'), 'true');
        assert.equal(
            await boot.evaluate(
                (node) => getComputedStyle(node).backgroundColor
            ),
            'rgb(240, 240, 240)'
        );
        assert.equal(
            await boot.evaluate(
                (node) => node.getAnimations({ subtree: true }).length
            ),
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
            await page.waitForFunction(
                () =>
                    document.querySelector('.socle-boot img')?.naturalWidth > 0
            );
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
