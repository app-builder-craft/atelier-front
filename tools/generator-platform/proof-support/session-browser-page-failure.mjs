// Cas S14 : réseau coupé pendant le chargement d'une page. Une page est un
// module demandé à part, absent des scripts du document. La coque dit qu'elle
// manque et propose de réessayer, au premier écran comme après la connexion.
// Le réseau revenu, le bouton ouvre la page demandée.
import assert from 'node:assert/strict';

import { SOCLE_MESSAGES } from '../core/socle-messages.mjs';

const READY_MS = 15_000;

export async function provePageFailure(browser, origin, expectPage) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
        const page = await context.newPage();
        const shell = await context.request.get(`${origin}/`);
        const html = await shell.text();
        let cut = true;
        await page.route(
            (url) =>
                url.pathname.endsWith('.js') &&
                !html.includes(url.pathname.split('/').at(-1)),
            (route) =>
                cut ? route.abort('connectionfailed') : route.continue()
        );
        const [message, again] = ['failed', 'retry'].map(
            (id) => SOCLE_MESSAGES[`socle.page.${id}`].source
        );
        const alert = page.getByRole('alert').filter({ hasText: message });
        const retry = alert.getByRole('button', { name: again });
        // Coupe, constate le message, rétablit le réseau, réessaie.
        const recover = async (step, open, role) => {
            cut = true;
            await open();
            await retry.waitFor({ timeout: READY_MS }).catch((cause) => {
                throw new Error(`S14/${step} : page absente sans message`, {
                    cause,
                });
            });
            // Un seul titre d'écran : celui de la page gardée, sinon le message.
            assert.equal(
                await page.getByRole('heading', { level: 1 }).count(),
                1,
                `S14/${step} : titre d’écran`
            );
            cut = false;
            await retry.click();
            await expectPage(page, role);
            assert.equal(await alert.count(), 0, `S14/${step} : message resté`);
        };
        await recover('premier écran', () => page.goto(`${origin}/`), 'enter');
        await recover(
            'après la connexion',
            () => page.getByRole('button', { name: 'Utilisateur un' }).click(),
            'dashboard'
        );
        // Lien profond : la page demandée revient avec ses paramètres et son
        // fragment, dans la même session (sans elle, la garde rendrait la page
        // de connexion).
        await recover(
            'lien profond',
            () => page.goto(`${origin}/catalogue?q=1#bas`),
            'catalogue'
        );
        const { pathname, search, hash } = new URL(page.url());
        assert.ok(
            `${pathname}${search}${hash}`.endsWith('/catalogue?q=1#bas'),
            'S14/lien profond : adresse perdue'
        );
    } finally {
        await context.close();
    }
}
