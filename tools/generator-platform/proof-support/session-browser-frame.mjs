// Le cadre de l'application, joué comme une personne (interface libre, ADR
// 0118). D9 : clavier, écran étroit, menu, déconnexion lente. D10 : le cadre,
// une page ou son code manque. Chaque élément est trouvé par son rôle et son
// nom accessible, jamais par une classe : un autre dessin passe les mêmes cas.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const FAILED = 'La page n’a pas pu être chargée.';

// Un état se lit quand il est stable : les deux piles ne dessinent pas au même
// instant.
async function becomes(read, expected, message) {
    let seen;
    for (let tries = 0; tries < 60; tries += 1) {
        seen = await read();
        if (seen === expected) return;
        await new Promise((done) => setTimeout(done, 50));
    }
    assert.equal(seen, expected, message);
}
const attribute = (locator, name) => () => locator.getAttribute(name);

// Le service envoie un groupe et ses pages ; `extra` : une page de plus.
function menuOf(f, person, extra = []) {
    const { menu, label, path, children, paths } = f.names;
    const entry = ([name, target]) => ({ [label]: name, [path]: target });
    person[menu] = [
        {
            [label]: 'Espace',
            [children]: [['Accueil', '/dashboard'], ...extra].map(entry),
        },
    ];
    person[paths] = ['/dashboard', ...extra.map(([, target]) => target)];
}

async function enter(j, edit = () => undefined) {
    const { f } = j;
    const body = structuredClone(f.accepted);
    edit((f.wrapper ? body[f.wrapper] : body)[f.access][f.owner]);
    j.respond('enter', j.entry('visitor'), body);
    await j.user.fill(f.account('visitor'));
    await j.password.fill('fixture-value');
    await j.button('Se connecter').click();
    await j.page.waitForURL(j.at('dashboard'));
    await j.title.waitFor();
}

// Lignes que le titre occupe : une lettre par ligne en ferait vingt.
const titleLines = (page, name) =>
    page
        .getByRole('banner')
        .getByText(name, { exact: true })
        .evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return new Set(
                [...range.getClientRects()].map(({ top }) => Math.round(top))
            ).size;
        });
const overflow = (page) =>
    page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

// Le lien d'évitement reste dans la page. Le document porte `<base>` : un
// fragment seul désignerait l'accueil, rechargerait l'application et perdrait la
// saisie. Le témoin posé dans `window` ne survit pas à un rechargement.
async function skips(j) {
    const { page } = j;
    const skip = page.getByRole('link', { name: 'Aller au contenu' });
    await page.evaluate(() => (window.fixtureWitness = 'posé'));
    const read = () => page.evaluate(() => location.pathname + location.search);
    const address = await read();
    await skip.focus();
    const box = await skip.boundingBox();
    assert.ok(box.y >= 0 && box.x >= 0, 'lien d’évitement visible');
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.hash !== '');
    assert.ok(await j.focused(j.main), 'lien d’évitement');
    assert.equal(await read(), address, 'même page');
    assert.equal(
        await page.evaluate(() => window.fixtureWitness),
        'posé',
        'aucun rechargement'
    );
}

export const FRAME_CASES = {
    async D9(j) {
        const { f, page, menu } = j;
        const name = f.design.design.title;
        const extra = f.own ? [['Bilan', '/bilan']] : [];
        const toggle = j.button('Navigation');
        for (const width of [360, 320]) {
            await page.setViewportSize({ width, height: 740 });
            assert.ok((await titleLines(page, name)) <= 2, `titre, ${width}`);
            assert.ok((await overflow(page)) <= 0, `débordement, ${width}`);
        }
        // Langue et apparence, proposées avant la connexion.
        const languages = page.getByRole('navigation', { name: 'Langue' });
        assert.equal(
            await languages.locator('[aria-current="page"]').count(),
            1
        );
        await page
            .getByRole('combobox', { name: 'Apparence' })
            .selectOption({ label: 'Sombre' });
        await page.waitForFunction(
            () => document.documentElement.style.colorScheme === 'dark'
        );
        // Hors de l'accueil, une saisie en cours survit au lien d'évitement.
        await j.user.fill(f.account('visitor'));
        await skips(j);
        assert.equal(await j.user.inputValue(), f.account('visitor'));
        await page.setViewportSize({ width: 360, height: 740 });
        await enter(j, (person) => menuOf(f, person, extra));
        assert.equal(await languages.count(), 0, 'langue choisie avant');
        assert.ok((await titleLines(page, name)) <= 2, 'titre, connecté');
        assert.ok((await overflow(page)) <= 0, 'débordement, connecté');
        await j.accessible('cadre étroit');
        // Sans avis, aucun vide : la page commence au bord du contenu.
        assert.equal(
            await j.notice.evaluate((element) => {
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
        // Menu au clavier, puis Échap : le focus revient au bouton.
        const link = menu.getByRole('link', { name: 'Accueil', exact: true });
        await toggle.focus();
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        await page.keyboard.press('Enter');
        await link.waitFor();
        await becomes(attribute(toggle, 'aria-expanded'), 'true', 'ouvert');
        await becomes(attribute(link, 'aria-current'), 'page', 'courante');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Escape');
        await link.waitFor({ state: 'hidden' });
        assert.ok(await j.focused(toggle), 'focus rendu par Échap');
        // Toute navigation referme le menu, vers la même page aussi.
        await page.keyboard.press('Enter');
        await link.click();
        await link.waitFor({ state: 'hidden' });
        assert.ok(await j.focused(j.main), 'focus au contenu');
        if (f.own) {
            await toggle.click();
            const other = menu.getByRole('link', { name: 'Bilan' });
            assert.equal(await other.getAttribute('aria-current'), null);
            await other.click();
            await page.waitForURL(j.at('bilan'));
            await page.getByRole('heading', { name: 'Bilan' }).waitFor();
            await becomes(attribute(toggle, 'aria-expanded'), 'false', 'fermé');
            assert.ok(await j.focused(j.main), 'focus au contenu');
            // Le retour ne rouvre pas le menu tout seul.
            await page.goBack();
            await page.waitForURL(j.at('dashboard'));
            await j.title.waitFor();
            await page.waitForTimeout(150);
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        }
        await page.setViewportSize({ width: 1280, height: 800 });
        await link.waitFor();
        assert.equal(await toggle.count(), 0, 'bouton inutile, écran large');
        // Le lien d'évitement est le premier arrêt et mène au contenu.
        await skips(j);
        if (!f.closes) return j.logout();
        // Service lent : une seule demande, et l'attente se voit.
        let answer;
        const hold = new Promise((done) => (answer = done));
        j.respond('close', null, f.closed, 200, hold);
        const leave = j.button('Se déconnecter');
        await leave.click();
        await becomes(attribute(leave, 'aria-disabled'), 'true', 'attente');
        await leave.click({ force: true });
        answer();
        await j.user.waitFor();
        assert.equal(j.calls.filter((call) => call === 'close').length, 1);
        await j.closed();
    },
    async D10(j) {
        const { f, page } = j;
        const alert = page.getByRole('alert').filter({ hasText: FAILED });
        const retry = j.button('Réessayer');
        const leave = j.button('Se déconnecter');
        // Le morceau du cadre : seul à porter la cible du lien d'évitement.
        const frame = [];
        for (const path of await readdir(j.root, { recursive: true }))
            if (
                path.endsWith('.js') &&
                (await readFile(join(j.root, path), 'utf8')).includes(
                    'cadre-evitement'
                )
            )
                frame.push(path.split('/').at(-1));
        assert.equal(frame.length, 1, 'le cadre est un morceau à part');
        let cut = (name) => name === frame[0];
        let late = 0;
        await page.route('**/*.js', async (route) => {
            const file = route.request().url().split('/').at(-1);
            if (cut(file)) return route.abort('connectionfailed');
            if (file === frame[0])
                await new Promise((done) => setTimeout(done, late));
            return route.fallback();
        });
        await page.reload();
        await alert.waitFor();
        assert.equal(await leave.count(), 0, 'aucune session à fermer');
        assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
        await j.accessible('cadre absent');
        const every = cut;
        cut = () => false;
        // Le cadre arrive après la première navigation : le contenu prend quand
        // même le focus.
        late = 800;
        await retry.click();
        await j.user.waitFor();
        assert.ok(await j.focused(j.main), 'focus au contenu, au chargement');
        late = 0;
        await enter(j);
        // Cadre absent, session ouverte : la page protégée n'est pas montrée.
        cut = every;
        await page.reload();
        await alert.waitFor();
        assert.equal(await page.getByText('réalisée depuis').count(), 0);
        if (f.closes) j.respond('close', null, f.closed);
        await leave.click();
        await leave.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => sessionStorage.length), 0);
        cut = () => false;
        await retry.click();
        await j.user.waitFor();
        await j.closed();
        if (!f.own) return undefined;
        // Page absente, puis page fautive : le cadre reste, on en sort.
        await enter(j, (person) => menuOf(f, person, [['Bilan', '/bilan']]));
        cut = () => true;
        await j.menu.getByRole('link', { name: 'Bilan' }).click();
        await alert.waitFor();
        assert.equal(await leave.count(), 1);
        cut = () => false;
        // Une page qui lève ne fait pas tomber le cadre.
        await page.goto(j.at('bilan#faute'));
        await alert.waitFor();
        await retry.waitFor();
        assert.equal(await leave.count(), 1, 'le cadre tient');
        await j.menu.getByRole('link', { name: 'Accueil' }).click();
        await page.waitForURL(j.at('dashboard'));
        await alert.waitFor({ state: 'detached' });
        await j.title.waitFor();
        // Un cadre qui lève à sa création : jamais un écran blanc.
        await page.goto(j.at('aide'));
        await page.goto(j.at('dashboard#cadre'));
        await alert.waitFor();
        assert.equal(await page.getByRole('navigation').count(), 0);
        if (f.closes) j.respond('close', null, f.closed);
        await leave.click();
        await leave.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => sessionStorage.length), 0);
        await page.goto(j.at('enter'));
        await j.user.waitFor();
        return j.closed();
    },
};
