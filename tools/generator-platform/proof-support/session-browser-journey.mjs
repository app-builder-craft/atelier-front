// Une application construite, jouée comme une personne dans un navigateur réel.
// Les fichiers viennent de l'interception de Playwright, sans relais ni Docker ;
// le faux service (`frame-service.mjs`) ne répond à la session qu'à l'opération
// attendue, avec les valeurs exactes, et aux pages d'après leur contrat.
// Chaque élément est trouvé par son rôle et par le nom de la description.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { expect } from '@playwright/test';
import axe from 'axe-core';

import { watchFaults } from './frame-faults.mjs';
import { REFERENCE, TOKEN, UNKNOWN } from './frame-service.mjs';

const ORIGIN = 'https://fixture.example';
export const WIDE = { width: 1280, height: 800 };
// Le réseau coupe, ou un intermédiaire répond à la place du service.
export const CUT = Symbol('coupure');
export const UNREADABLE = Symbol('illisible');
const TYPES = {
    '.css': 'text/css',
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
    '.woff2': 'font/woff2',
};
// Une réponse que le service garde, jusqu'à ce qu'on la libère.
export function held() {
    let free;
    const hold = new Promise((done) => (free = done));
    return { hold, free };
}
// Énoncés français des règles d'axe-core.
const FRENCH = createRequire(import.meta.url)('axe-core/locales/fr.json');
// Ce qui montre un élément rangé : un menu de compte, un choix de langue.
const CLOSED =
    'details:not([open]) > summary, button[aria-expanded="false"], button[popovertarget]';
const pause = (delay) => new Promise((done) => setTimeout(done, delay));
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Un état se lit quand il est stable : les deux piles ne dessinent pas au même
// instant.
export async function becomes(read, expected, message) {
    let seen;
    for (let tries = 0; tries < 60; tries += 1) {
        seen = await read();
        if (isDeepStrictEqual(seen, expected)) return;
        await pause(50);
    }
    assert.deepEqual(seen, expected, message);
}
export const attribute = (locator, name) => () => locator.getAttribute(name);

// Sert le produit, et le faux service sous `/api/`. Une requête de session
// inattendue, ou que le contrat ne connaît pas, est une faute.
async function serve(
    context,
    { subject, service, expected, calls, blame, gaps }
) {
    const steps = Object.entries(service.steps ?? {}).filter(
        ([, step]) => step
    );
    const answers = { expired: false };
    async function api(route, request, url) {
        const sent = request.postDataJSON();
        const bearer = request.headers().authorization ?? null;
        const called = steps.find(
            ([, step]) =>
                request.method() === step.method &&
                url.pathname === service.address(step)
        )?.[0];
        if (!called) {
            const found = service.other(request.method(), url.pathname);
            if (!found) {
                const [, , id] = url.pathname.split('/');
                blame('undeclared', `${request.method()} /api/${id}/…`);
                return route.abort();
            }
            if (found.reason) gaps.set(found.id, found.reason);
            if (answers.expired) {
                answers.refused = true;
                return route.fulfill({ status: 401, json: {} });
            }
            return route.fulfill(
                found.body === undefined
                    ? { status: found.status }
                    : { status: found.status, json: found.body }
            );
        }
        const item = expected.shift();
        if (
            item?.name !== called ||
            url.search ||
            bearer !== (called === 'close' ? `Bearer ${TOKEN}` : null) ||
            !isDeepStrictEqual(sent, item.sent)
        ) {
            // Une page qui se connecte elle-même envoie ce que la personne a
            // écrit ; tout le reste part du socle.
            const own = called === 'enter' && subject.form === 'direct';
            blame(own ? 'sign-in-request' : 'session-request', called);
            return route.abort();
        }
        calls.push(called);
        await item.hold;
        // Une demande abandonnée par la page n'attend plus de réponse.
        const answer = (options) =>
            route.fulfill(options).catch(() => undefined);
        if (item.body === CUT) return route.abort('internetdisconnected');
        if (item.body === UNREADABLE)
            return answer({
                status: item.status,
                contentType: 'text/html',
                body: '<h1>Panne</h1>',
            });
        return answer(
            item.body === undefined
                ? { status: item.status }
                : { status: item.status, json: item.body }
        );
    }
    await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== ORIGIN) {
            blame('foreign', `${request.resourceType()} ${url.host}`);
            return route.abort();
        }
        if (url.pathname.startsWith('/api/')) return api(route, request, url);
        const [, locale, rest] = /^\/([^/]*)\/?(.*)$/.exec(url.pathname);
        const root = resolve(
            subject.build,
            subject.languages.some(({ code }) => code === locale)
                ? locale
                : subject.locale
        );
        const file = resolve(
            root,
            request.resourceType() === 'document' ? 'index.html' : rest
        );
        if (!file.startsWith(root + sep)) return route.abort();
        return readFile(file).then(
            (body) =>
                route.fulfill({
                    body,
                    contentType:
                        TYPES[extname(file)] ?? 'application/octet-stream',
                }),
            () => route.abort()
        );
    });
    return answers;
}

export async function openJourney(
    browser,
    { subject: s, service, exact, patience }
) {
    const context = await browser.newContext({
        locale: s.locale,
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
    });
    if (patience) context.setDefaultTimeout(patience);
    const [calls, expected] = [[], []];
    const gaps = new Map();
    const notes = [];
    const page = await context.newPage();
    await page.setViewportSize(WIDE);
    const secrets = service.secrets?.() ?? [];
    const watch = await watchFaults(page, {
        ...{ subject: s, secrets },
        screens: (url) =>
            new URL(url).pathname.replace(/^\/[^/]*/, '').replace(/^$/, '/'),
    });
    const { blame } = watch;
    const answers = await serve(context, {
        ...{ subject: s, service, expected, calls, blame, gaps },
    });
    const at = (path) => `${ORIGIN}/${s.locale}${path === '/' ? '/' : path}`;
    const main = page.getByRole('main');
    const title = main.getByRole('heading', { level: 1 });
    const named = (role, name) => page.getByRole(role, { name, exact: true });
    const button = (id) => named('button', s.text(id));
    const user = page.locator('[autocomplete="username"]');
    const password = page.locator('[autocomplete="current-password"]');
    const code = page.locator('[autocomplete="one-time-code"]');
    // Le geste en cours : s'il échoue, le refus porte ses deux phrases.
    const now = { gesture: 'arrival', name: s.titleOf(s.home) };
    const about = (gesture, name) =>
        Object.assign(now, {
            ...{ gesture, name, target: undefined, rule: undefined },
        });

    const respond = (name, sent, body, status = 200, hold = undefined) =>
        expected.push({ name, sent, body, status, hold });
    const focused = (locator) =>
        locator.evaluate(
            (element) =>
                new Promise((done) => {
                    const end = Date.now() + 5000;
                    const look = () =>
                        document.activeElement === element || Date.now() > end
                            ? done(document.activeElement === element)
                            : requestAnimationFrame(look);
                    look();
                })
        );
    const described = (locator) =>
        locator.evaluate((element) =>
            (element.getAttribute('aria-describedby') ?? '')
                .split(' ')
                .map((id) => document.getElementById(id)?.textContent ?? '∅')
                .join(' ')
                .replace(/\s+/g, ' ')
                .trim()
        );
    // Un message est dit s'il est visible ET dans une zone annoncée.
    const zones = page.getByRole('status').or(page.getByRole('alert'));
    const said = (text) =>
        zones
            .filter({
                hasText:
                    text instanceof RegExp ? text : new RegExp(escaped(text)),
            })
            .first()
            .waitFor();
    // Le contenu a le focus : lui, ou un champ que la page y choisit.
    const inContent = () =>
        exact
            ? focused(main)
            : main.evaluate(
                  (element) =>
                      new Promise((done) => {
                          const end = Date.now() + 5000;
                          const held = () =>
                              element.contains(document.activeElement);
                          const look = () =>
                              held() || Date.now() > end
                                  ? done(held())
                                  : requestAnimationFrame(look);
                          look();
                      })
              );
    // La page est affichée quand la coque a posé son titre de document.
    async function arrives(target) {
        about('arrival', s.titleOf(target));
        await page.waitForURL(
            (url) => url.origin + url.pathname === at(target.path)
        );
        await page.waitForFunction(
            (wanted) => document.title === wanted,
            s.titleOf(target)
        );
    }
    // Un paramètre change sur place, comme le fait une recherche.
    async function turn() {
        await page.evaluate(() => {
            for (const value of [1, 2])
                history.pushState(
                    { ...history.state, key: 'essai-' + value },
                    '',
                    location.pathname + '?essai=' + value
                );
            history.back();
        });
        await page.waitForURL((url) => url.searchParams.get('essai') === '1');
        await page.waitForTimeout(150);
    }
    // Attend la connexion : ses champs, quelle que soit la forme de session.
    async function ready() {
        await arrives(s.signIn);
        about('sign-in');
        if (s.form === 'code') await user.waitFor();
    }
    // Un champ non annoncé n'arrive nulle part.
    async function discreet() {
        const shown = await page.evaluate(
            () =>
                document.body.innerText +
                JSON.stringify([history.state, { ...sessionStorage }])
        );
        assert.ok(!shown.includes(UNKNOWN), 'donnée inconnue gardée');
    }
    // Ni session, ni référence, ni secret hors de la mémoire de la page.
    async function closed() {
        await arrives(s.signIn);
        const kept = await page.evaluate(() => ({
            tab: Object.entries(sessionStorage).join(),
            all: JSON.stringify([
                history.state,
                Object.entries(sessionStorage),
                Object.entries(localStorage),
                document.cookie,
            ]),
        }));
        // Le jeton et la référence ne passent que par le socle.
        about('session');
        for (const own of [TOKEN, REFERENCE])
            assert.ok(!kept.all.includes(own), 'session conservée');
        await discreet();
        // Ce que la personne a écrit, ou une donnée de la page, est à la page.
        about('leftover');
        for (const secret of secrets)
            assert.ok(!kept.all.includes(secret), 'secret conservé');
        assert.equal(kept.tab, '', 'donnée laissée dans l’onglet');
    }
    // Remplit la connexion et l'envoie. Le service répond `body`.
    async function submit(body, status = 200, who = 'visitor', hold = null) {
        const fields =
            s.form === 'code'
                ? undefined
                : service.directFields().map((field) => ({
                      ...field,
                      input: page.getByLabel(field.label, { exact: true }),
                  }));
        respond(
            'enter',
            fields
                ? Object.fromEntries(
                      fields.map(({ name, value }) => [name, value])
                  )
                : service.credentials(who),
            ...[body, status, hold]
        );
        if (!fields) {
            about('sign-in');
            await user.fill(service.account(who));
            await password.fill(service.secret());
        } else
            for (const { label, value, input } of fields) {
                about('field', label);
                await input.fill(value);
            }
        const name = fields ? service.submit : s.text('app.signin.login');
        about('submit', name);
        const before = calls.length;
        await named('button', name).click();
        // Le formulaire est branché : sa demande part.
        about(fields ? 'sign-in-request' : 'sign-in');
        await becomes(async () => calls.length > before, true, 'envoi');
    }
    // Connexion acceptée ; `edit` change ce que le service envoie.
    async function enter(options = {}) {
        const body = service.opened(options);
        await submit(body, s.session.producer.response_status);
        await inside(s.stages.find(({ id }) => id === options.due)?.page);
    }
    // Une page de l'application, session ouverte.
    async function inside(target = s.landing) {
        await arrives(target);
        about('session');
        assert.ok(
            await page.evaluate(
                (token) =>
                    Object.values(sessionStorage).some((value) =>
                        value.includes(token)
                    ),
                TOKEN
            ),
            'session absente de l’onglet'
        );
        await discreet();
    }
    async function ask(who = 'visitor') {
        await submit(service.pending(), service.challengeStatus, who);
        about('step');
        await code.waitFor();
        // Aucune saisie ne passe d'une étape à l'autre.
        assert.equal(await code.inputValue(), '');
        await closed();
    }
    // Envoie le code ; le service répond `body`.
    async function verify(body, status = 200, who = 'visitor') {
        respond('check', service.proof(who), body, status);
        await code.fill(service.code());
        about('submit', s.text('app.signin.verify'));
        await button('app.signin.verify').click();
    }
    // axe-core sur l'écran affiché : règles WCAG A et AA. Le contenu d'une page
    // qui n'est pas la connexion relève de la page, pas du cadre.
    async function accessible(step, { page: whole = true } = {}) {
        await page.evaluate(axe.source);
        const found = await page.evaluate(
            async ({ inside }) => {
                const { passes, violations, incomplete } =
                    await globalThis.axe.run(
                        inside ? document : { exclude: [['main > *']] },
                        {
                            runOnly: [
                                'wcag2a',
                                'wcag2aa',
                                'wcag21aa',
                                'wcag22aa',
                            ],
                        }
                    );
                // Un texte de la couleur de son fond : axe-core le laisse à revoir,
                // une personne ne le voit pas.
                const hidden = incomplete
                    .map((rule) => ({
                        ...rule,
                        nodes: rule.nodes.filter(({ any }) =>
                            any.some(
                                ({ data }) => data?.messageKey === 'equalRatio'
                            )
                        ),
                    }))
                    .filter(({ nodes }) => nodes.length);
                return passes.length
                    ? [...violations, ...hidden].map(({ id, nodes }) => ({
                          id,
                          target: nodes[0].target.join(' '),
                      }))
                    : [{ id: 'aucune règle jouée' }];
            },
            { inside: whole || exact }
        );
        const [first] = found;
        about('accessible', FRENCH.rules[first?.id]?.help ?? first?.id);
        now.target = first?.target;
        now.rule = first?.id;
        assert.deepEqual(found, [], `axe-core, ${step}`);
    }
    // Un dessin peut ranger un élément derrière un bouton qui dit s'il est
    // ouvert. On l'ouvre au clavier, comme une personne ; ce qui ne montre pas
    // l'élément est refermé. Rend le bouton ouvert, ou rien si l'élément se
    // voyait déjà. Le contenu d'une page et les groupes du menu n'en sont pas.
    async function uncover(locator, { optional = false } = {}) {
        const soon = (timeout) =>
            locator.waitFor({ timeout }).then(
                () => true,
                () => false
            );
        if (exact || (await soon(optional ? 300 : 1000)))
            return void (optional || (await locator.waitFor()));
        const [nav] = await menu.elementHandles();
        for (const opener of await page.locator(CLOSED).elementHandles()) {
            const apart = await opener.evaluate(
                (element, entries) =>
                    !element.closest('main') && !entries?.contains(element),
                nav
            );
            if (!apart || !(await opener.isVisible())) continue;
            await opener.press('Enter');
            if (await soon(500)) return opener;
            await opener.press('Enter');
        }
        return void (optional || (await locator.waitFor()));
    }
    // Le focus du clavier se voit : l'élément ou son entour change d'aspect.
    async function outlined(locator, name) {
        const opener = await uncover(locator);
        about('focus', name);
        const { x, y, width, height } = await locator.boundingBox();
        const clip = {
            ...{ x: Math.max(0, x - 6), y: Math.max(0, y - 6) },
            ...{ width: width + 12, height: height + 12 },
        };
        const shot = () => page.screenshot({ clip, animations: 'disabled' });
        // Une touche d'abord : le navigateur montre alors le focus du clavier.
        // Un élément rangé vient d'en recevoir une, et se refermerait.
        if (!opener) {
            await page.keyboard.press('Tab');
            await page.evaluate(() => document.activeElement?.blur());
        }
        const before = await shot();
        await locator.focus();
        assert.ok(!before.equals(await shot()), `focus invisible : ${name}`);
        return opener;
    }
    // Le nom que le navigateur donne au champ est celui de la description.
    async function nameOf(field, name) {
        about('sign-in');
        await field.waitFor();
        about('field', name);
        await expect(field).toHaveAccessibleName(name, { timeout: patience });
    }
    const enabled = (locator) =>
        expect(locator).toBeEnabled({ timeout: 10_000 });
    // Un lien que la description pose sur la connexion.
    const linkTo = (id) =>
        main.getByRole('link', { name: s.text(id), exact: true });
    // Une demande en cours se voit sur son bouton.
    const waits = (locator) =>
        becomes(
            async () =>
                !(await locator.isEnabled()) ||
                (await locator.getAttribute('aria-busy')) === 'true',
            ...[true, 'attente']
        );
    // Le menu : celui de la description, avec les seules entrées du service.
    const menu = named('navigation', s.text('socle.navigation.label'));
    const toggle = button('socle.navigation.open');
    const entry = (label) =>
        menu.getByRole('link', { name: label, exact: true });
    async function shows(labels) {
        about('menu-entries');
        const links = menu.getByRole('link', { includeHidden: true });
        await becomes(() => links.count(), labels.length, 'entrées du menu');
        for (const label of labels)
            await menu
                .getByRole('link', {
                    ...{ name: label, exact: true, includeHidden: true },
                })
                .waitFor({ state: 'attached' });
    }
    // Amène une entrée à l'écran, au clavier : le bouton du menu, puis son
    // groupe, seulement si le dessin les cache. Rend ce qui a été ouvert.
    async function reveal(link, group) {
        const opened = { menu: false, group: false };
        const seen = () => link.isVisible();
        if (!(await seen()) && !(await menu.isVisible())) {
            const small = page.viewportSize().width < WIDE.width;
            about(small || (await toggle.count()) ? 'menu-button' : 'menu');
            await toggle.waitFor();
            const state = attribute(toggle, 'aria-expanded');
            about('menu-state');
            await becomes(state, 'false', 'fermé');
            await toggle.focus();
            await page.keyboard.press('Enter');
            about('menu');
            await menu.waitFor();
            about('menu-state');
            await becomes(state, 'true', 'ouvert');
            opened.menu = true;
        }
        about('menu');
        await menu.waitFor();
        if (group && !(await seen())) {
            about('group');
            await menu
                .getByRole('button', { name: group, exact: true })
                .focus();
            await page.keyboard.press('Enter');
            opened.group = true;
        }
        about(group ? 'group' : 'menu-entries');
        await link.waitFor();
        return opened;
    }
    // Un bouton, ou l'entrée d'un menu de compte qui en porte le rôle.
    const leave = button('app.logout').or(
        named('menuitem', s.text('app.logout'))
    );
    // La coque ferme la session du service, puis la sienne, quoi qu'il réponde.
    async function logout(body, status) {
        if (service.closes) {
            const usual = service.closed();
            respond(
                'close',
                null,
                status === undefined ? usual.body : body,
                status ?? usual.status
            );
        }
        about('logout');
        await uncover(leave);
        await leave.click();
        about('logout-effect');
        await page.waitForURL(at(s.signIn.path));
        await ready();
        await noLeave();
        await closed();
    }
    // Sans session, rien à quitter : le dessin ne montre pas la déconnexion.
    async function noLeave() {
        about('logout-early');
        await becomes(() => leave.count(), 0, 'déconnexion sans session');
    }
    // L'écran que la coque montre à la place d'un code qui a levé une erreur.
    async function broken() {
        if (watch.state.calm) return undefined;
        const failed = page
            .getByRole('alert')
            .filter({ hasText: s.text('socle.page.failed') });
        if (!(await failed.count())) return undefined;
        const frame = await failed.first().evaluate((element) => {
            const content = element.closest('main');
            return (
                Boolean(element.closest('app-frame-failure')) ||
                (content?.parentElement?.id === 'root' &&
                    content.parentElement.children.length === 1)
            );
        });
        return {
            gesture: frame ? 'frame-broken' : 'page-broken',
            name: watch.screen() ?? now.name ?? s.titleOf(s.home),
        };
    }
    return {
        ...{ s, service, exact, page, context, calls, user, password, code },
        ...{ at, main, title, named, button, about, now, gaps, answers },
        ...{ respond, focused, described, said, arrives, ready, closed },
        ...{ submit, enter, ask, verify, accessible, outlined, leave, logout },
        ...{ discreet, inside, nameOf, enabled, menu, toggle, entry },
        ...{ inContent, noLeave, broken, watch, uncover },
        ...{ shows, reveal, becomes, notes, turn, linkTo, waits },
        skip: (what, why) => void notes.push(`${what} : ${why}`),
        async start() {
            if (!s.session) return page.goto(at(s.home.path));
            await page.goto(at(s.landing.path));
            await ready();
            return closed();
        },
        async close() {
            about('session');
            assert.equal(expected.length, 0, 'réponse non consommée');
        },
        dispose: () => context.close(),
    };
}
