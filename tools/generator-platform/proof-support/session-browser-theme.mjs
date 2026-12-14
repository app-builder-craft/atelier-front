import assert from 'node:assert/strict';

const key = 'socle-color-scheme-v1';

export async function proveBrowserTheme(browser, origin, profile, logos) {
    for (const preference of ['dark', 'inconnue', 'indisponible']) {
        const context = await browser.newContext({ colorScheme: 'light' });
        try {
            await context.addInitScript(
                ({ name, preference }) => {
                    const evidence = {
                        violations: [],
                        start: performance.now(),
                    };
                    Object.defineProperty(window, '__themeProof', {
                        value: evidence,
                    });
                    document.addEventListener(
                        'securitypolicyviolation',
                        (event) => {
                            evidence.violations.push(event.violatedDirective);
                        }
                    );
                    document.addEventListener('DOMContentLoaded', () => {
                        evidence.first =
                            document.documentElement.style.colorScheme;
                        evidence.ready = performance.now();
                    });
                    if (preference === 'indisponible') {
                        Object.defineProperty(window, 'localStorage', {
                            get() {
                                throw new DOMException(
                                    'stockage indisponible',
                                    'SecurityError'
                                );
                            },
                        });
                    } else localStorage.setItem(name, preference);
                },
                { name: key, preference }
            );
            const page = await context.newPage();
            await page.goto(origin, { waitUntil: 'domcontentloaded' });
            await page.locator('section h1').first().waitFor();
            const scheme = preference === 'dark' ? 'dark' : 'light dark';
            await page.waitForFunction(
                (value) =>
                    document.documentElement.style.colorScheme === value &&
                    /^#[0-9a-f]{6}$/i.test(
                        document.querySelector('meta[name="theme-color"]')
                            ?.content ?? ''
                    ),
                scheme
            );
            if (preference === 'inconnue') {
                assert.equal(
                    await page.evaluate(
                        (name) => localStorage.getItem(name),
                        key
                    ),
                    null
                );
                const previous = await page
                    .locator('meta[name="theme-color"]')
                    .getAttribute('content');
                await page.emulateMedia({ colorScheme: 'dark' });
                await page.waitForFunction(
                    (value) =>
                        document.querySelector('meta[name="theme-color"]')
                            ?.content !== value,
                    previous
                );
            }
            for (const [path, bytes] of logos) {
                const [response] = await Promise.all([
                    page.waitForResponse((res) => res.url() === origin + path),
                    page.evaluate(async (src) => {
                        const image = new Image();
                        image.src = src;
                        await image.decode();
                    }, path),
                ]);
                assert.equal(response.status(), 200);
                assert.deepEqual(await response.body(), bytes);
            }
            // Clic puis Tab sur le lien d’évitement et les contrôles natifs de
            // la page de connexion. Aucun style ajouté au produit par la sonde.
            await page.mouse.click(1, 1);
            await page.keyboard.press('Tab');
            const result = await page.evaluate(() => {
                const resolveColor = (value) => {
                    const probe = document.createElement('span');
                    probe.style.color = value;
                    document.body.append(probe);
                    const color = getComputedStyle(probe).color;
                    probe.remove();
                    return color;
                };
                const target = document.activeElement;
                const style = getComputedStyle(target);
                return {
                    evidence: window.__themeProof,
                    background: getComputedStyle(document.body).backgroundColor,
                    expectedBackground: resolveColor(
                        'var(--socle-color-background)'
                    ),
                    meta: resolveColor(
                        document.querySelector('meta[name="theme-color"]')
                            .content
                    ),
                    expectedMeta: resolveColor('var(--socle-color-surface)'),
                    skip: style.backgroundColor,
                    border: getComputedStyle(document.querySelector('header'))
                        .borderBottomColor,
                    expectedBorder: resolveColor(
                        'var(--socle-color-outline-variant)'
                    ),
                    focused: target.matches(':focus-visible'),
                    outline: style.outlineColor,
                    outlineStyle: style.outlineStyle,
                    width: style.outlineWidth,
                    offset: style.outlineOffset,
                    focusColor: resolveColor('var(--socle-color-focus)'),
                };
            });
            if (profile === 'react-spa') {
                assert.equal(result.skip, result.expectedMeta);
                assert.equal(result.border, result.expectedBorder);
            }
            assert.deepEqual(result.evidence.violations, []);
            assert.equal(result.background, result.expectedBackground);
            assert.equal(
                result.meta,
                result.expectedMeta,
                `theme-color (${preference}) : ${result.meta}, surface attendue ${result.expectedMeta}`
            );
            assert.equal(result.focused, true);
            assert.equal(result.outlineStyle, 'solid');
            assert.equal(result.outline, result.focusColor);
            assert.ok(parseFloat(result.width) >= 3, result.width);
            assert.equal(result.offset, '2px');
            const button = page.getByRole('button', {
                name: 'Utilisateur un',
                exact: true,
            });
            // Isoler la modalité du focus avant que la connexion ne remplace la page.
            await button.evaluate((element) =>
                element.addEventListener(
                    'click',
                    (event) => {
                        event.stopImmediatePropagation();
                    },
                    { capture: true, once: true }
                )
            );
            await button.click();
            const pointer = await button.evaluate((element) => ({
                focused: document.activeElement === element,
                visible: element.matches(':focus-visible'),
                style: getComputedStyle(element).outlineStyle,
                violations: window.__themeProof.violations,
            }));
            assert.deepEqual(pointer, {
                focused: true,
                visible: false,
                style: 'none',
                violations: [],
            });
            if (preference === 'dark')
                console.log(
                    `MESURE thème DOMContentLoaded=${result.evidence.first || 'non appliqué'} délai_ms=${Math.round(result.evidence.ready - result.evidence.start)}`
                );
        } finally {
            await context.close();
        }
    }
}
