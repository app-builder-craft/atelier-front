import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import axe from 'axe-core';

export async function stable(page) {
    await page.waitForFunction(
        () =>
            new Promise((done) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => done(true))
                )
            )
    );
}

export async function appearance(page, mode) {
    await page.emulateMedia({ colorScheme: mode });
    await page.waitForFunction((wanted) => {
        const probe = document.createElement('span');
        probe.style.color = 'light-dark(rgb(1, 2, 3), rgb(4, 5, 6))';
        document.body.append(probe);
        const actual = getComputedStyle(probe).color;
        probe.remove();
        return (
            matchMedia('(prefers-color-scheme: ' + wanted + ')').matches &&
            actual === (wanted === 'light' ? 'rgb(1, 2, 3)' : 'rgb(4, 5, 6)')
        );
    }, mode);
}

export async function visualFocus(page) {
    const focused = page.locator(':focus-visible');
    assert.ok(await focused.count(), 'FOCUS_INVISIBLE');
    const element = focused.first();
    await element.scrollIntoViewIfNeeded();
    const box = await element.boundingBox();
    assert.ok(box?.width && box.height, 'FOCUS_INVISIBLE');
    const view = page.viewportSize();
    const x = Math.max(0, Math.floor(box.x) - 8);
    const y = Math.max(0, Math.floor(box.y) - 8);
    const clip = {
        x,
        y,
        width: Math.min(view.width, Math.ceil(box.x + box.width) + 8) - x,
        height: Math.min(view.height, Math.ceil(box.y + box.height) + 8) - y,
    };
    assert.ok(clip.width > 0 && clip.height > 0, 'FOCUS_INVISIBLE');
    const shot = () =>
        page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
    const on = await shot();
    await element.evaluate((node) => node.blur());
    const off = await shot();
    assert.ok(!on.equals(off), 'FOCUS_INVISIBLE');
}

async function keyboard(page) {
    const tabStops = page.locator(
        'a[href], button, input, select, textarea, summary, [tabindex]'
    );
    const active = (nodes) =>
        nodes.filter(
            (node) =>
                node.tabIndex >= 0 &&
                !node.matches(':disabled') &&
                node.getClientRects().length &&
                getComputedStyle(node).visibility === 'visible'
        ).length;
    if (!(await tabStops.evaluateAll(active))) return;
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Tab');
    if (!(await page.locator(':focus-visible').count()))
        await page.keyboard.press('Tab');
    await visualFocus(page);
}

export async function controlPage(
    page,
    { locale, current, title, warnings = [], checkKeyboard = true }
) {
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    if (current)
        await expect(page).toHaveURL(
            (url) => url.origin + url.pathname === current
        );
    if (title) await expect(page).toHaveTitle(title);
    await expect(page.getByRole('main')).toBeVisible();
    const excess = await page.evaluate(
        () =>
            Math.max(
                document.body.scrollWidth,
                document.documentElement.scrollWidth
            ) - innerWidth
    );
    assert.ok(excess <= 1, 'DEBORDEMENT_HORIZONTAL ' + excess + ' px');
    if (checkKeyboard) await keyboard(page);
    await page.evaluate(axe.source);
    const result = await page.evaluate(async () => {
        const { passes, violations, incomplete } = await globalThis.axe.run(
            document,
            {
                rules: { 'target-size': { enabled: true } },
            }
        );
        const concise = ({ id, impact, nodes }) => ({
            id,
            impact,
            targets: nodes.map(({ target }) => target),
        });
        return {
            passes: passes.length,
            violations: violations.map(concise),
            incomplete: incomplete.map(concise),
        };
    });
    assert.ok(result.passes, 'AXE_NON_EXECUTE');
    const blocker = ({ id, impact }) =>
        id === 'target-size' || ['serious', 'critical'].includes(impact);
    const failures = result.violations.filter(blocker);
    assert.deepEqual(
        failures.map(({ id, targets }) => ({ id, targets })),
        [],
        'ACCESSIBILITE'
    );
    warnings.push(
        ...result.violations
            .filter((entry) => !blocker(entry))
            .map(({ id }) => 'AXE ' + id)
    );
    warnings.push(...result.incomplete.map(({ id }) => 'AXE_A_REVOIR ' + id));
}

export async function strictBrowser(page, cuts = new WeakSet()) {
    const issues = [];
    const network = new Set();
    const cutErrors = new Map();
    const cutCode = 'net::ERR_INTERNET_DISCONNECTED';
    const consoleErrors = [];
    page.on('pageerror', (error) =>
        issues.push('EXCEPTION_NAVIGATEUR ' + error.name)
    );
    page.on('response', (response) => {
        if (
            response.status() >= 400 &&
            new URL(response.url()).pathname.startsWith('/api/')
        )
            network.add(response.url() + ':' + response.status());
    });
    page.on('requestfailed', (request) => {
        if (request.failure()?.errorText !== cutCode) return;
        if (!cuts.has(request)) {
            issues.push('COUPURE_INATTENDUE');
            return;
        }
        const url = request.url();
        cutErrors.set(url, (cutErrors.get(url) ?? 0) + 1);
    });
    page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message);
    });
    await page.exposeFunction('fixtureCsp', (directive) =>
        issues.push('CSP ' + directive)
    );
    await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) =>
            globalThis.fixtureCsp(event.effectiveDirective)
        );
    });
    return async () => {
        await stable(page);
        for (const message of consoleErrors.splice(0)) {
            if (message.text() === 'Failed to load resource: ' + cutCode) {
                const url = message.location().url;
                const count = cutErrors.get(url) ?? 0;
                if (count > 0) {
                    cutErrors.set(url, count - 1);
                    continue;
                }
            }
            const status =
                /Failed to load resource: the server responded with a status of (\d{3})/.exec(
                    message.text()
                );
            if (
                !status ||
                !network.has(message.location().url + ':' + status[1])
            )
                issues.push('ERREUR_CONSOLE');
        }
        assert.deepEqual(issues, []);
    };
}
