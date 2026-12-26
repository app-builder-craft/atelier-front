import assert from 'node:assert/strict';

export async function assertLoginLanguageAndScheme(
    browser,
    origin,
    reconnectPath
) {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
        await page.goto(origin + '/fr' + reconnectPath);
        const english = page
            .getByRole('navigation', { name: 'Langue' })
            .getByRole('link', { name: 'English' });
        await english.waitFor();
        assert.equal(await english.getAttribute('lang'), 'en');
        await english.click();
        await page.waitForURL(origin + '/en' + reconnectPath);
        assert.equal(await page.locator('html').getAttribute('lang'), 'en');
        const display = page.getByRole('button', {
            name: 'Display',
            exact: true,
        });
        const radio = (name) => page.getByRole('radio', { name, exact: true });
        await display.click();
        await radio('Dark').check();
        await radio('Compact').check();
        await page.waitForFunction(
            () => document.documentElement.style.colorScheme === 'dark'
        );
        await page.reload();
        await display.click();
        assert.ok(await radio('Dark').isChecked());
        assert.ok(await radio('Compact').isChecked());
        // Même choix mémorisé sur une tablette large, sans réduire les cibles.
        const touch = await browser.newContext({
            hasTouch: true,
            viewport: { width: 1024, height: 768 },
            storageState: await context.storageState(),
        });
        try {
            const tablet = await touch.newPage();
            await tablet.goto(page.url());
            const button = tablet.getByRole('button', {
                name: 'Display',
                exact: true,
            });
            await button.tap();
            await tablet.getByRole('group', { name: 'Colors' }).waitFor();
            assert.equal(
                await tablet.getByRole('group', { name: 'Spacing' }).count(),
                0
            );
            assert.equal(
                await button.evaluate(
                    (node) => getComputedStyle(node).minBlockSize
                ),
                '44px'
            );
            assert.equal(
                await tablet.locator('html').getAttribute('data-socle-spacing'),
                'compact'
            );
        } finally {
            await touch.close();
        }
        await radio('Comfortable').check();
        await radio('Automatic').check();
        await page.emulateMedia({ colorScheme: 'light' });
        await page.waitForFunction(
            () => document.documentElement.style.colorScheme === 'light dark'
        );
    } finally {
        await context.close();
    }
}
