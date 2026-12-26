import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { FRAME_CONTENT_ID } from '../core/socle-names.mjs';

const describe = (value) =>
    Buffer.isBuffer(value)
        ? `${value.length} octets sha256=${createHash('sha256').update(value).digest('hex')}`
        : JSON.stringify(value);

const key = 'socle-color-scheme-v1';

// Le <picture> de démarrage peut déjà avoir chargé cette image. Son
// décodage ne garantit pas un deuxième événement réseau dans la page.
export async function checkThemeLogo(page, origin, path, bytes) {
    const url = origin + path;
    const response = await page.request.get(url, { maxRedirects: 0 });
    assert.equal(response.status(), 200, `${path} HTTP ${response.status()}`);
    assert.equal(response.url(), url, `${path} URL inattendue`);
    const actual = await response.body();
    assert.deepEqual(
        actual,
        bytes,
        `${path} attendu=${describe(bytes)} reçu=${describe(actual)}`
    );
    await page.evaluate(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
    }, path);
}

export async function proveBrowserTheme(browser, origin, profile, logos) {
    for (const preference of ['dark', 'inconnue', 'indisponible']) {
        const check = (label, actual, expected) =>
            assert.deepEqual(
                actual,
                expected,
                `${profile} ${preference} ${label} attendu=${describe(expected)} reçu=${describe(actual)}`
            );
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
                    const firstFrame = new MutationObserver(() => {
                        if (!document.querySelector('header')) return;
                        evidence.spacing =
                            document.documentElement.getAttribute(
                                'data-socle-spacing'
                            );
                        firstFrame.disconnect();
                    });
                    firstFrame.observe(document, {
                        childList: true,
                        subtree: true,
                    });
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
                    } else {
                        localStorage.setItem(name, preference);
                        localStorage.setItem(
                            'socle-space-v1',
                            preference === 'dark' ? 'compact' : preference
                        );
                    }
                },
                { name: key, preference }
            );
            const page = await context.newPage();
            await page.goto(origin, { waitUntil: 'domcontentloaded' });
            await page.locator('section h1').first().waitFor();
            // Vérifier l'arrivée avant tout clic ou changement de focus.
            const content = page.locator(
                `main#${FRAME_CONTENT_ID}[tabindex="-1"]:focus`
            );
            check(
                'contenu focalisé sans contour',
                await content.evaluate(
                    (element) => getComputedStyle(element).outlineStyle
                ),
                'none'
            );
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
                check(
                    'espacement inconnu',
                    await page.evaluate(() =>
                        localStorage.getItem('socle-space-v1')
                    ),
                    null
                );
                check(
                    'localStorage',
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
            for (const [path, bytes] of logos)
                await checkThemeLogo(page, origin, path, bytes);
            // Clic puis Tab sur le lien d’évitement et les contrôles natifs de
            // la page de connexion. Aucun style ajouté au produit par la sonde.
            await page.mouse.click(1, 1);
            await page.keyboard.press('Tab');
            const result = await page.evaluate((contentId) => {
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
                const ordinary = style.outlineColor;
                // Même cible clavier, seul le rôle de fond change.
                target.setAttribute('data-socle-focus', 'inverse');
                const inverse = getComputedStyle(target).outlineColor;
                target.removeAttribute('data-socle-focus');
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
                    target: target.tagName + ' ' + target.textContent.trim(),
                    // La surface habille le lien, quelle que soit la cible de Tab.
                    skip: getComputedStyle(
                        document.querySelector(`a[href$="#${contentId}"]`)
                    ).backgroundColor,
                    border: getComputedStyle(document.querySelector('header'))
                        .borderBottomColor,
                    expectedBorder: resolveColor(
                        'var(--socle-color-outline-variant)'
                    ),
                    focused: target.matches(':focus-visible'),
                    outline: ordinary,
                    inverse,
                    expectedInverse: resolveColor(
                        'var(--socle-color-inverse-primary)'
                    ),
                    outlineStyle: style.outlineStyle,
                    width: style.outlineWidth,
                    offset: style.outlineOffset,
                    focusColor: resolveColor('var(--socle-color-focus)'),
                };
            }, FRAME_CONTENT_ID);
            check(
                'espacement au premier cadre',
                result.evidence.spacing,
                preference === 'dark' ? 'compact' : 'comfortable'
            );
            // Un clic sur le bouton déjà focalisé au clavier peut conserver
            // son anneau. Vérifier une prise de focus distincte à la souris.
            const button = page.getByRole('button', {
                name: 'Utilisateur deux',
                exact: true,
            });
            const before = await button.evaluate(
                (element) => document.activeElement === element
            );
            check('focus avant clic Utilisateur deux', before, false);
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
            console.log(
                `MESURE THÈME ${profile} ${preference} ${JSON.stringify({ result, before, pointer })}`
            );
            if (profile === 'react-spa') {
                check('surface a.skip', result.skip, result.expectedMeta);
                check(
                    'header outline-variant',
                    result.border,
                    result.expectedBorder
                );
            }
            check('CSP clavier', result.evidence.violations, []);
            check('fond body', result.background, result.expectedBackground);
            check('theme-color', result.meta, result.expectedMeta);
            check(
                'focus-visible clavier ' + result.target,
                result.focused,
                true
            );
            check('outline-style clavier', result.outlineStyle, 'solid');
            check('outline-color clavier', result.outline, result.focusColor);
            check('contour inverse', result.inverse, result.expectedInverse);
            assert.ok(
                parseFloat(result.width) >= 3,
                `${profile} ${preference} outline-width clavier attendu=au moins 3px reçu=${result.width}`
            );
            check('outline-offset clavier', result.offset, '2px');
            check('clic Utilisateur deux', pointer, {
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
