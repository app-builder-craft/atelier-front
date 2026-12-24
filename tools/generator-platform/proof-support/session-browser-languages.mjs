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
        const scheme = page.getByRole('combobox');
        await scheme.selectOption('dark');
        await page.waitForFunction(
            () => document.documentElement.style.colorScheme === 'dark'
        );
        await page.reload();
        assert.equal(await scheme.inputValue(), 'dark');
        await scheme.selectOption('system');
        await page.emulateMedia({ colorScheme: 'light' });
        await page.waitForFunction(
            () => document.documentElement.style.colorScheme === 'light dark'
        );
    } finally {
        await context.close();
    }
}
