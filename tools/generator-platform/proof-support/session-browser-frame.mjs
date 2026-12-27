// Le cadre de l'application, joué comme une personne (interface libre, ADR
// 0118). D9 : clavier, écran étroit, langue, apparence, menu, déconnexion
// lente. D10 : le cadre, une page ou son code manque. Chaque élément est trouvé
// par son rôle et par le nom de la description, jamais par une classe : un
// autre dessin passe les mêmes cas.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { REPORT } from '../test-support/own-pages.mjs';
import { attribute, held, WIDE } from './session-browser-journey.mjs';

// Lignes que le titre occupe : jamais plus que de mots.
const titleLines = (locator) =>
    locator.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set(
            [...range.getClientRects()].map(({ top }) => Math.round(top))
        ).size;
    });
const overflow = (page) =>
    page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

async function narrow(j) {
    const { s, page } = j;
    const name = s.text('app.title');
    const shown = page.getByRole('banner').getByText(name, { exact: true });
    if ((await shown.count()) === 1 && (await shown.isVisible())) {
        j.about('title');
        const words = name.trim().split(/\s+/).length;
        assert.ok((await titleLines(shown)) <= words, 'titre coupé');
    }
    j.about('narrow');
    assert.ok((await overflow(page)) <= 0, 'débordement');
}

// Le lien d'évitement reste dans la page. Le document porte `<base>` : un
// fragment seul désignerait l'accueil, rechargerait l'application et perdrait la
// saisie. Le témoin posé dans `window` ne survit pas à un rechargement.
async function skips(j) {
    const { s, page } = j;
    j.about('skip');
    const skip = j.named('link', s.text('socle.navigation.skip'));
    await skip.waitFor({ state: 'attached' });
    // La cible du lien est le contenu que le moteur désigne.
    j.about('content');
    const target = await skip.evaluate((link) => link.hash.slice(1));
    assert.equal(await j.main.getAttribute('id'), target, 'cible du contenu');
    await page.evaluate(() => (window.fixtureWitness = 'posé'));
    const read = () => page.evaluate(() => location.pathname + location.search);
    const address = await read();
    j.about('skip-effect');
    await skip.focus();
    const box = await skip.boundingBox();
    assert.ok(box?.y >= 0 && box.x >= 0, 'lien d’évitement visible');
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

// Chaque langue déclarée se choisit, et la page la parle.
async function languages(j) {
    const { s, page } = j;
    if (s.languages.length < 2) return;
    // La page et ses paramètres restent : une page publique, sinon l'entrée.
    const target = s.open?.[0] ?? s.home;
    const from = j.at(target.path) + '?essai=1';
    await page.goto(from);
    for (const { code, name } of s.languages.slice(1)) {
        j.about('language', name);
        const link = j.named('link', name);
        await j.uncover(link);
        await link.click();
        await page.waitForURL(from.replace(`/${s.locale}/`, `/${code}/`));
        await page.waitForFunction(
            (wanted) => document.documentElement.lang === wanted,
            code
        );
        await page.goto(from);
        await j.uncover(link);
    }
    if (j.exact) {
        const nav = j.named('navigation', s.text('socle.language.label'));
        assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
    }
    await page.goto(j.at(s.home.path));
    await j.arrives(s.home);
}

// L'apparence est facultative ; présente, elle marche.
async function scheme(j) {
    const { s, page } = j;
    j.plain = false;
    if (j.exact) return display(j);
    const name = s.text('socle.color-scheme.label');
    const dark = s.text('socle.color-scheme.dark');
    const list = j.named('combobox', name);
    const group = j.named('group', name).or(j.named('radiogroup', name));
    j.about('scheme');
    const opener = await j.uncover(list.or(group), { optional: true });
    if (await list.count()) await list.selectOption({ label: dark });
    else if (await group.count()) {
        const radio = group.getByRole('radio', { name: dark, exact: true });
        if (await radio.count()) await radio.check();
        else
            await group
                .getByRole('button', { name: dark, exact: true })
                .click();
    } else return void (j.plain = true);
    await page.waitForFunction(
        () => getComputedStyle(document.documentElement).colorScheme === 'dark'
    );
    if (opener) await opener.press('Enter');
    return undefined;
}

async function display(j) {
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

// Un écran étroit : tout tient, avant puis après la connexion.
async function small(j, widths) {
    for (const width of widths) {
        await j.page.setViewportSize({ width, height: 740 });
        await narrow(j);
    }
}

// Ce que le modèle de l'atelier promet de plus qu'un autre dessin.
async function modelOnly(j) {
    if (!j.exact) return;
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

// Une page sous une autre page du menu : sa fiche, son détail.
const below = (parents, children) =>
    children.flatMap((child) =>
        parents
            .filter((parent) => child.path.startsWith(parent.path + '/'))
            .map((parent) => ({ parent, child }))
    )[0];

async function menuOnPhone(j, home, other, menu) {
    const { s, page } = j;
    const link = j.entry(home.label);
    const group = menu[0].children ? menu[0].label : undefined;
    const used = await j.reveal(link, group);
    j.about('current');
    await j.becomes(attribute(link, 'aria-current'), 'page', 'courante');
    await narrow(j);
    if (!used.menu) return;
    j.about('menu-state');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await link.waitFor({ state: 'hidden' });
    assert.ok(await j.focused(j.toggle), 'focus rendu par Échap');
    // Toute navigation referme le menu, vers la même page aussi.
    await j.reveal(link, group);
    j.about('menu-state');
    await link.click();
    await link.waitFor({ state: 'hidden' });
    j.about('content');
    assert.ok(await j.inContent(), 'focus au contenu');
    if (!other) return;
    const next = j.entry(other.label);
    await j.reveal(next, group);
    j.about('current');
    assert.equal(await next.getAttribute('aria-current'), null);
    j.about('menu-entries');
    await next.click();
    await j.arrives(other.page);
    j.about('menu-state');
    await j.becomes(attribute(j.toggle, 'aria-expanded'), 'false', 'fermé');
    j.about('content');
    assert.ok(await j.inContent(), 'focus au contenu');
    // Le retour ne rouvre pas le menu tout seul.
    await page.goBack();
    await j.arrives(s.landing);
    await page.waitForTimeout(150);
    j.about('menu-state');
    assert.equal(await j.toggle.getAttribute('aria-expanded'), 'false');
}

async function slowLogout(j) {
    const { service, leave } = j;
    if (!service.closes) return j.logout();
    // Service lent : une seule demande, et l'attente se voit.
    const { hold, free } = held();
    const { status, body } = service.closed();
    j.respond('close', null, body, status, hold);
    j.about('logout');
    await j.uncover(leave);
    j.about('logout-effect');
    await leave.click();
    const asked = async () => j.calls.filter((c) => c === 'close').length;
    await j.becomes(asked, 1, 'demande au service');
    j.about('logout-wait');
    await j.waits(leave);
    await leave.click({ force: true });
    await j.page.waitForTimeout(150);
    free();
    j.about('logout-effect');
    await j.page.waitForURL(j.at(j.s.signIn.path));
    await j.ready();
    assert.equal(await asked(), 1);
    return j.closed();
}

export const FRAME_CASES = {
    async D9(j) {
        const { s, page } = j;
        await languages(j);
        await scheme(j);
        if (!s.session) {
            await small(j, [360, 320]);
            return j.accessible('cadre étroit', { page: false });
        }
        if (s.form === 'code') {
            // Hors de l'accueil, une saisie survit au lien d'évitement.
            const typed = j.service.account('visitor');
            await j.user.fill(typed);
            await skips(j);
            assert.equal(await j.user.inputValue(), typed);
            j.about('sign-in');
            await j.outlined(j.user, s.text('app.signin.username'));
            j.about('submit', s.text('app.signin.login'));
            await j.outlined(
                j.button('app.signin.login'),
                s.text('app.signin.login')
            );
        } else await skips(j);
        await small(j, [360, 320]);
        await page.setViewportSize({ width: 360, height: 740 });
        // Le service envoie un groupe et ses pages, sous des noms à lui.
        const home = { label: 'Entrée une', path: s.landing.path };
        const [second] = [...s.served, ...s.signedIn, ...s.open];
        const other = second && {
            ...{ label: 'Entrée deux', path: second.path, page: second },
        };
        const inside = [s.landing, ...s.served, ...s.signedIn];
        const nested = below(inside, [...s.sheets, ...inside]);
        const entries = [home, other].filter(Boolean);
        const parent = nested && {
            label: 'Entrée trois',
            path: nested.parent.path,
        };
        const known = entries.find(({ path }) => path === parent?.path);
        if (parent && !known) entries.push(parent);
        const paths = [...inside, ...s.sheets, ...s.open].map(
            ({ pattern, path }) => pattern ?? path
        );
        // Ajouter sous la même rubrique les autres chemins porteurs de droits.
        for (const path of j.service.actionPaths)
            if (
                paths.includes(path) &&
                !entries.some((entry) => entry.path === path)
            )
                entries.push({ label: path, path });
        const menu = s.session.menu.children_pointer
            ? [{ label: 'Rubrique', children: entries }]
            : entries;
        await j.enter({ menu, paths });
        if (s.languages.length > 1 && j.exact)
            assert.equal(
                await j
                    .named('navigation', s.text('socle.language.label'))
                    .count(),
                0,
                'langue choisie avant'
            );
        await narrow(j);
        await j.accessible('cadre étroit', { page: false });
        await modelOnly(j);
        j.about('menu-button');
        if (await j.toggle.count())
            await j.outlined(j.toggle, s.text('socle.navigation.open'));
        await menuOnPhone(j, home, other, menu);
        await page.setViewportSize(WIDE);
        // Rangée avec le compte, l'apparence ne se voit qu'une fois connecté.
        if (j.plain) await scheme(j);
        const group = menu[0].children ? menu[0].label : undefined;
        await j.reveal(j.entry(home.label), group);
        await j.shows(entries.map(({ label }) => label));
        if (j.exact)
            assert.equal(
                await j.toggle.count(),
                0,
                'bouton inutile, écran large'
            );
        j.about('group');
        if (group)
            await j.outlined(
                j.menu.getByRole('button', { name: group, exact: true }),
                group
            );
        j.about('logout');
        const opener = await j.outlined(j.leave, s.text('app.logout'));
        if (opener) await j.accessible('compte ouvert', { page: false });
        // Une recherche change l'adresse : ni la saisie ni l'entrée ne bougent.
        j.about('turn');
        const place = opener ?? j.leave;
        await place.focus();
        await j.turn();
        assert.ok(await j.focused(place), 'focus gardé');
        await j.reveal(j.entry(home.label), group);
        j.about('current');
        const mark = attribute(j.entry(home.label), 'aria-current');
        await j.becomes(mark, 'page', 'courante, avec un paramètre');
        // L'adresse a changé sans rechargement : le lien d'évitement la suit.
        await skips(j);
        if (nested) {
            // Une fiche garde l'entrée de la page qui la contient.
            await page.goto(j.at(nested.child.path));
            await j.arrives(nested.child);
            const link = j.entry((known ?? parent).label);
            await j.reveal(link, group);
            j.about('current');
            await j.becomes(attribute(link, 'aria-current'), 'true', 'parente');
        }
        return slowLogout(j);
    },
    async D10(j) {
        const { s, service, page } = j;
        // Ici les erreurs retenues par la coque sont provoquées.
        j.watch.state.calm = true;
        const alert = page
            .getByRole('alert')
            .filter({ hasText: s.text('socle.page.failed') });
        const retry = j.button('socle.page.retry');
        // Tout ce que le document ne charge pas lui-même : le cadre, puis les
        // pages. Le modèle se reconnaît, et se coupe seul.
        const root = join(s.build, s.locale);
        const html = await readFile(join(root, 'index.html'), 'utf8');
        const first = (name) => html.includes(name);
        const frame = [];
        for (const path of j.exact
            ? await readdir(root, { recursive: true })
            : [])
            if (
                path.endsWith('.js') &&
                (await readFile(join(root, path), 'utf8')).includes(
                    s.session ? 'cadre-evitement' : 'cadre-apparence'
                )
            )
                frame.push(path.split('/').at(-1));
        if (j.exact) assert.equal(frame.length, 1, 'le cadre, morceau à part');
        const lazy = (name) => (j.exact ? name === frame[0] : !first(name));
        let cut = lazy;
        let late = 0;
        await page.route('**/*.js', async (route) => {
            const file = route.request().url().split('/').at(-1);
            if (cut(file)) return route.abort('connectionfailed');
            if (lazy(file)) await new Promise((done) => setTimeout(done, late));
            return route.fallback();
        });
        j.about('shell');
        await page.reload();
        await alert.waitFor();
        assert.equal(await j.leave.count(), 0, 'aucune session à fermer');
        assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
        await j.accessible('cadre absent');
        j.about('shell');
        cut = () => false;
        // Le cadre arrive après la première navigation : le contenu prend quand
        // même le focus.
        late = s.session && j.exact ? 800 : 0;
        await retry.click();
        if (!s.session) return j.arrives(s.home);
        await j.ready();
        j.about('content');
        assert.ok(await j.inContent(), 'focus au contenu, au chargement');
        late = 0;
        await j.enter();
        // Cadre absent, session ouverte : la page protégée n'est pas montrée.
        j.about('shell');
        cut = lazy;
        await page.reload();
        await alert.waitFor();
        assert.equal(await page.getByRole('navigation').count(), 0);
        // Tout coupé, la demande au service l'est aussi : la session se ferme ici.
        const closing = j.exact && service.closes && service.closed();
        if (closing) j.respond('close', null, closing.body, closing.status);
        await j.leave.click();
        await j.leave.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => sessionStorage.length), 0);
        cut = () => false;
        await retry.click();
        await j.ready();
        await j.closed();
        const [other] = [...s.served, ...s.signedIn, ...s.open];
        if (!other) return undefined;
        // Page absente : le cadre reste, on en sort.
        const entry = { label: 'Entrée une', path: other.path };
        const paths = [entry.path, ...s.served.map(({ path }) => path)];
        await j.enter({ menu: [entry], paths });
        await j.reveal(j.entry(entry.label));
        j.about('shell');
        cut = () => true;
        await j.entry(entry.label).click();
        await alert.waitFor();
        j.about('logout');
        await j.uncover(j.leave);
        j.about('shell');
        cut = () => false;
        await retry.click();
        await j.arrives(other);
        if (j.exact && s.open.length) await faulty(j, alert, retry);
        return j.logout();
    },
};

// Le témoin porte une page et un cadre qui lèvent une erreur (`#faute`,
// `#cadre`) : jamais un écran blanc, jamais une impasse.
async function faulty(j, alert, retry) {
    const { s, page } = j;
    const report = s.served.find(({ id }) => id === REPORT);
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
