import assert from 'node:assert/strict';

import { WIDE } from './session-browser-journey.mjs';

export async function display(j, narrow) {
    const { page, s } = j;
    j.about('scheme');
    const button = page.getByRole('banner').getByRole('button', {
        name: s.text('socle.display.label'),
        exact: true,
    });
    const colors = j.named('group', s.text('socle.color-scheme.label'));
    const spacing = j.named('group', s.text('socle.spacing.label'));
    const radio = (group, id) =>
        group.getByRole('radio', { name: s.text(id), exact: true });
    const height = () =>
        button.evaluate((node) => getComputedStyle(node).minBlockSize);
    const gap = () =>
        button.evaluate((node) =>
            parseFloat(getComputedStyle(node.closest('header')).columnGap)
        );
    await button.hover();
    assert.equal(await button.getAttribute('aria-expanded'), 'false');
    assert.equal(await colors.count(), 0);
    await button.press('Enter');
    await colors.waitFor();
    assert.equal(await button.getAttribute('aria-expanded'), 'true');
    assert.equal(await colors.getByRole('radio').count(), 3);
    await page.keyboard.press('Tab');
    assert.ok(
        await j.focused(radio(colors, 'socle.color-scheme.system')),
        'Tab atteint le choix actif'
    );
    await radio(colors, 'socle.color-scheme.dark').check();
    await page.waitForFunction(
        () => getComputedStyle(document.documentElement).colorScheme === 'dark'
    );
    await radio(colors, 'socle.color-scheme.light').check();
    await page.waitForFunction(
        () => getComputedStyle(document.documentElement).colorScheme === 'light'
    );
    await radio(colors, 'socle.color-scheme.system').check();
    await page.waitForFunction(
        () => document.documentElement.style.colorScheme === 'light dark'
    );
    const normal = await gap();
    assert.equal(await height(), '44px');
    assert.equal(await spacing.getByRole('radio').count(), 2);
    const compact = radio(spacing, 'socle.spacing.compact');
    await compact.check();
    await j.becomes(height, '34px', 'commandes compactes');
    assert.ok((await gap()) < normal);
    await page.setViewportSize({ width: 320, height: 740 });
    assert.equal(await spacing.count(), 0);
    assert.ok(await colors.isVisible());
    assert.equal(await height(), '44px');
    assert.equal(await gap(), normal);
    await narrow(j);
    const box = await colors.boundingBox();
    assert.ok(
        box && box.x >= 0 && box.x + box.width <= 320,
        'panneau dans l’écran'
    );
    await page.setViewportSize(WIDE);
    assert.ok(await compact.isChecked());
    await radio(spacing, 'socle.spacing.comfortable').check();
    await j.becomes(height, '44px', 'commandes confortables');
    await page.keyboard.press('Escape');
    await colors.waitFor({ state: 'hidden' });
    assert.ok(await j.focused(button), 'focus rendu par Échap');
    await button.click();
    await colors.waitFor();
    await page.mouse.click(1, 1);
    await colors.waitFor({ state: 'hidden' });
}

export async function modelOnly(j) {
    j.about('narrow');
    // Sans avis, aucun vide : la page commence au bord du contenu.
    assert.equal(
        await j.main
            .getByRole('status')
            .first()
            .evaluate((element) => {
                const { marginBlockEnd } = getComputedStyle(element);
                return element.offsetHeight + parseFloat(marginBlockEnd);
            }),
        0,
        'vide sous un avis absent'
    );
    // Une page qui porte sa propre navigation garde ses styles.
    assert.deepEqual(
        await j.main.evaluate((element) => {
            const nav = document.createElement('nav');
            element.append(nav);
            const style = getComputedStyle(nav);
            const seen = [
                style.display,
                style.paddingBlockStart,
                style.borderBlockEndWidth,
                style.borderInlineEndWidth,
            ];
            nav.remove();
            return seen;
        }),
        ['block', '0px', '0px', '0px'],
        'styles du cadre dans une page'
    );
}

export async function faulty(j, alert, retry) {
    const { s, page } = j;
    const report = s.served.find(({ id }) => id === s.faultPage);
    await page.goto(j.at(report.path) + '#faute');
    await alert.waitFor();
    await retry.waitFor();
    assert.equal(await j.leave.count(), 1, 'le cadre tient');
    await page.goto(j.at(s.open[0].path));
    await j.arrives(s.open[0]);
    await alert.waitFor({ state: 'detached' });
    await page.goto(j.at(s.landing.path) + '#cadre');
    await alert.waitFor();
    assert.equal(await page.getByRole('navigation').count(), 0);
    await page.goto(j.at(s.landing.path));
    await j.arrives(s.landing);
}
