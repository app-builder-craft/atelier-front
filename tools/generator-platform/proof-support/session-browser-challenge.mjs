// Le défi avant session dans un navigateur réel. Le produit construit est
// servi par l'interception de Playwright, sans relais ni Docker : ce parcours
// ne prouve que la page de connexion. Le faux service ne répond qu'à
// l'opération attendue, sans jeton, avec les valeurs exactes du témoin.
// D1 saisie et rechargement ; D2 clavier, titre, focus et erreur ; D3 renvoi
// et durées ; D4 abandon et changement de compte ; D5 réponse valide qui
// s'écarte du contrat là où la session ne lit rien, menu à groupes ; D6 cause
// d'un échec : refus, panne, coupure, réponse illisible, trop de tentatives ;
// D7 session expirée et déconnexion que le service ne confirme pas ; D8 pages
// que l'application possède seule, que le service ne connaît pas ; D9 cadre du
// modèle : clavier, écran étroit, déconnexion lente ; D10 cadre absent, page
// absente, page fautive : la personne n'est jamais coincée.
// Repérage par rôle et par nom accessible : le même jeu juge un autre dessin.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

import axe from 'axe-core';

import {
    FREE_KEY,
    UNKNOWN,
} from '../test-support/session-challenge-fixture.mjs';
import { FRAME_CASES } from './session-browser-frame.mjs';

export const CHALLENGE_CASES = Object.freeze([
    'D1',
    'D2',
    'D3',
    'D4',
    'D5',
    'D6',
    'D7',
    'D8',
    'D9',
    'D10',
]);

const ORIGIN = 'https://fixture.example';
const PASSWORD = 'fixture-value';
// Le réseau coupe, ou un intermédiaire répond à la place du service.
const CUT = Symbol('coupure');
const UNREADABLE = Symbol('illisible');
const TYPES = {
    '.css': 'text/css',
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
    '.woff2': 'font/woff2',
};
const at = (path) => `${ORIGIN}/fr/${path}`;

async function openJourney(browser, { fixture: f, build }) {
    const root = resolve(build, 'fr');
    const context = await browser.newContext({
        locale: 'fr',
        serviceWorkers: 'block',
    });
    const calls = [];
    const expected = [];
    const faults = [];
    const api = `/api/${f.contract.services[0].id}`;
    const pathOf = (name) =>
        api + f.contract.operations.find((o) => o.id === f.id(name)).path;
    await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== ORIGIN) {
            faults.push('origine étrangère');
            return route.abort();
        }
        if (url.pathname.startsWith('/api/')) {
            const item = expected.shift();
            const sent = request.postDataJSON();
            if (
                !item ||
                url.pathname !== pathOf(item.name) ||
                url.search ||
                request.method() !== 'POST' ||
                (request.headers().authorization ?? null) !==
                    (item.name === 'close' ? 'Bearer synthetic' : null) ||
                JSON.stringify(sent) !== JSON.stringify(item.sent)
            ) {
                faults.push('requête hors du contrat');
                return route.abort();
            }
            calls.push(item.name);
            await item.hold;
            if (item.body === CUT) return route.abort('internetdisconnected');
            if (item.body === UNREADABLE)
                return route.fulfill({
                    status: item.status,
                    contentType: 'text/html',
                    body: '<h1>Panne</h1>',
                });
            return route.fulfill({ status: item.status, json: item.body });
        }
        const file = resolve(
            root,
            request.resourceType() === 'document'
                ? 'index.html'
                : url.pathname.replace(/^\/(?:fr\/)?/, '')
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
    const page = await context.newPage();
    const secrets = ['temporary', 'synthetic', f.code, PASSWORD];
    page.on('pageerror', () => faults.push('erreur non interceptée'));
    page.on('console', (message) => {
        if (secrets.some((secret) => message.text().includes(secret)))
            faults.push('secret au journal');
    });
    const user = page.locator('[autocomplete="username"]');
    const password = page.locator('[autocomplete="current-password"]');
    const code = page.locator('[autocomplete="one-time-code"]');
    const main = page.getByRole('main');
    const title = main.getByRole('heading', { level: 1 });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const respond = (name, sent, body, status = 200, hold = undefined) =>
        expected.push({ name, sent, body, status, hold });
    const entry = (who) => ({
        [f.username]: f.account(who),
        [f.password]: PASSWORD,
    });
    const proof = (who) => ({
        [f.ticket]: f.reference(who),
        [f.input]: f.code,
    });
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
    // Un champ non annoncé et la clé d'une table n'arrivent nulle part.
    async function discreet() {
        const shown = await page.evaluate(
            () =>
                document.body.innerText +
                JSON.stringify([history.state, { ...sessionStorage }])
        );
        for (const name of [UNKNOWN, FREE_KEY])
            assert.ok(!shown.includes(name), 'donnée inconnue gardée');
        return shown;
    }
    // Ni session, ni référence, ni secret hors de la mémoire de la page.
    async function closed() {
        assert.equal(page.url(), at('enter'));
        const kept = await page.evaluate(() =>
            JSON.stringify([
                history.state,
                Object.entries(sessionStorage),
                Object.entries(localStorage),
                document.cookie,
            ])
        );
        for (const secret of secrets)
            assert.ok(!kept.includes(secret), 'secret conservé');
        assert.equal(await page.evaluate(() => sessionStorage.length), 0);
        await discreet();
        assert.deepEqual(faults, []);
    }
    async function ask(who = 'visitor') {
        respond(
            'enter',
            entry(who),
            f.challenge,
            f.protocol.challenge.challenge_status
        );
        await user.fill(f.account(who));
        await password.fill(PASSWORD);
        await button('Se connecter').click();
        await code.waitFor();
        // Aucune saisie ne passe d'une étape à l'autre.
        assert.equal(await code.inputValue(), '');
        await closed();
    }
    // axe-core sur l'écran affiché : règles WCAG A et AA, sans exception.
    async function accessible(step) {
        await page.evaluate(axe.source);
        const found = await page.evaluate(async () => {
            const { passes, violations } = await globalThis.axe.run(document, {
                runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
            });
            return passes.length
                ? violations.map(({ id }) => id)
                : ['aucune règle jouée'];
        });
        assert.equal(found.join(' '), '', `axe-core, ${step}`);
    }
    // La coque ferme la session du service, puis la sienne, quoi qu'il réponde.
    async function logout(body = f.closed, status = 200) {
        if (f.closes) respond('close', null, body, status);
        await button('Se déconnecter').click();
        await user.waitFor();
        await closed();
    }
    async function dashboard() {
        await page.waitForURL(at('dashboard'));
        assert.equal(await page.evaluate(() => sessionStorage.length), 1);
        assert.equal((await discreet()).includes('Accueil'), f.loose);
    }
    await page.goto(at('dashboard'));
    await user.waitFor();
    await closed();
    return {
        ...{ f, page, context, calls, user, password, code, title, button },
        ...{ at, root },
        ...{ respond, entry, proof, focused, described, closed, ask },
        ...{ accessible, dashboard, discreet, logout, main },
        menu: page.getByRole('navigation', { name: 'Navigation principale' }),
        // Avis du cadre : la première zone d'état du contenu.
        notice: main.getByRole('status').first(),
        async close() {
            assert.deepEqual(faults, []);
            assert.equal(expected.length, 0, 'réponse non consommée');
            await context.close();
        },
    };
}

const cases = {
    ...FRAME_CASES,
    async D1(j) {
        const { f, page, code } = j;
        assert.equal(
            await j.user.getAttribute('type'),
            f.email ? 'email' : 'text'
        );
        await j.ask();
        assert.equal(await code.getAttribute('type'), 'text');
        assert.equal(
            await code.getAttribute('inputmode'),
            f.numeric ? 'numeric' : null
        );
        assert.equal(await code.evaluate((e) => e.form.method), 'post');
        await code.fill(f.code.slice(1));
        assert.equal(
            await code.evaluate((e) => e.validity.patternMismatch),
            true
        );
        await page.reload();
        await j.user.waitFor();
        await j.closed();
        await j.ask();
        // Un collage du presse-papiers, espaces compris, garde le zéro initial.
        await j.context.grantPermissions(['clipboard-write'], {
            origin: ORIGIN,
        });
        await page.evaluate(
            (text) => navigator.clipboard.writeText(text),
            ` ${f.code.slice(0, 3)} ${f.code.slice(3)} `
        );
        await code.focus();
        await page.keyboard.press('ControlOrMeta+v');
        await j.closed();
        j.respond('check', j.proof('visitor'), f.accepted);
        await j.button('Valider le code').click();
        await j.dashboard();
        await page.reload();
        await page.locator('main h1').waitFor();
        assert.equal(page.url(), at('dashboard'));
        const other = await j.context.newPage();
        await other.goto(at('dashboard'));
        await other.locator('[autocomplete="username"]').waitFor();
        await other.close();
        await j.logout();
        assert.equal(await j.notice.innerText(), '');
        // La connexion directe reste une seule étape.
        j.respond('enter', j.entry('visitor'), f.accepted);
        await j.user.fill(f.account('visitor'));
        await j.password.fill(PASSWORD);
        await j.button('Se connecter').click();
        await j.dashboard();
        assert.deepEqual(j.calls, [
            ...['enter', 'enter', 'check'],
            ...(f.closes ? ['close'] : []),
            'enter',
        ]);
    },
    async D2(j) {
        const { f, page, code, title } = j;
        const press = (key) => page.keyboard.press(key);
        assert.equal(await title.innerText(), 'Connexion');
        await j.accessible('connexion');
        await j.user.focus();
        await page.keyboard.type(f.account('visitor'));
        await press('Tab');
        assert.ok(await j.focused(j.password));
        await page.keyboard.type(PASSWORD);
        j.respond('enter', j.entry('visitor'), f.denied, f.bad);
        await press('Enter');
        assert.ok(await j.focused(j.user), 'champ rendu après un refus');
        assert.equal(await j.user.getAttribute('aria-invalid'), 'true');
        assert.match(await j.described(j.user), /^Connexion refusée\./);
        assert.equal(await j.user.inputValue(), f.account('visitor'));
        assert.equal(await j.password.inputValue(), '', 'secret retiré');
        await j.accessible('connexion refusée');
        j.respond(
            'enter',
            j.entry('visitor'),
            f.challenge,
            f.protocol.challenge.challenge_status
        );
        await press('Tab');
        await page.keyboard.type(PASSWORD);
        await press('Enter');
        await code.waitFor();
        assert.ok(await j.focused(title), "titre de l'étape annoncé");
        assert.equal(await title.innerText(), 'Saisie du code');
        await press('Tab');
        assert.ok(await j.focused(code));
        assert.equal(await code.getAttribute('aria-invalid'), null);
        assert.match(
            await j.described(code),
            new RegExp(`^Validité du code en secondes : ${f.lifetime}$`)
        );
        j.respond('check', j.proof('visitor'), f.denied, f.bad);
        await page.keyboard.type(f.code);
        await press('Enter');
        await page.getByText('Connexion refusée.').waitFor();
        assert.ok(await j.focused(code), 'code rendu après un refus');
        assert.equal(await code.getAttribute('aria-invalid'), 'true');
        assert.match(await j.described(code), /Connexion refusée\./);
        await j.accessible('code refusé');
        await j.closed();
        j.respond('check', j.proof('visitor'), f.accepted);
        await page.keyboard.type(f.code);
        await press('Enter');
        await j.dashboard();
        assert.ok(await j.focused(j.main));
    },
    async D3(j) {
        const { f, page, code } = j;
        await j.ask();
        const again = j.button('Renvoyer le code');
        if (!f.resend) return assert.equal(await again.count(), 0);
        const { [f.input]: _code, ...reference } = j.proof('visitor');
        if (f.delayed) {
            j.respond('repeat', reference, f.limited(2), 429);
            await again.click();
            await page
                .getByText(/^Patientez .* Attente en secondes : 2$/)
                .waitFor();
            assert.ok(await again.isDisabled());
            assert.ok(await j.focused(code));
            const count = j.calls.length;
            // Le délai passé, le bouton revient seul ; rien n'est envoyé.
            await page
                .locator('button:enabled', { hasText: 'Renvoyer le code' })
                .waitFor();
            assert.equal(j.calls.length, count, 'aucun envoi automatique');
        }
        j.respond('repeat', reference, f.limited(undefined), 429);
        await again.click();
        await page
            .getByText('Trop de tentatives. Réessayez plus tard.')
            .waitFor();
        assert.ok(await again.isEnabled());
        j.respond('repeat', reference, f.sent);
        await again.click();
        await page.getByText('Un nouveau code a été envoyé.').waitFor();
        assert.ok(await j.focused(code));
        await j.closed();
        j.respond('check', j.proof('visitor'), f.denied, f.expired);
        await code.fill(f.code);
        await j.button('Valider le code').click();
        await page.getByText('Le code a expiré. Reconnectez-vous.').waitFor();
        assert.ok(await j.focused(j.title));
        await j.closed();
    },
    async D4(j) {
        const { f, page, code } = j;
        await j.ask();
        await j.button('Annuler').click();
        await j.user.waitFor();
        assert.ok(await j.focused(j.title));
        await j.closed();
        await page.goto(at('dashboard'));
        await j.user.waitFor();
        await j.closed();
        // Le faux service exige la référence de ce compte, pas du précédent.
        await j.ask('another');
        j.respond('check', j.proof('another'), f.accepted);
        await code.fill(f.code);
        await j.button('Valider le code').click();
        await j.dashboard();
    },
    async D5(j) {
        const { f, page } = j;
        const { menu, label, path, children } = f.names;
        const enter = async (edit) => {
            const body = structuredClone(f.accepted);
            edit((f.wrapper ? body[f.wrapper] : body)[f.access][f.owner]);
            j.respond('enter', j.entry('visitor'), body);
            await j.user.fill(f.account('visitor'));
            await j.password.fill(PASSWORD);
            await j.button('Se connecter').click();
        };
        // Un champ non lu absent, en trop ou d'un autre type ; un groupe sans
        // chemin, dont l'enfant ne porte que ce que la session lit.
        await enter((person) => {
            delete person.cle;
            person.name = { [UNKNOWN]: 12 };
            person[UNKNOWN] = null;
            person[menu] = [
                {
                    [label]: 'Espace',
                    [children]: [{ [label]: 'Accueil', [path]: '/dashboard' }],
                },
                { [label]: 'Vide' },
            ];
        });
        await page.waitForURL(at('dashboard'));
        const nav = j.menu;
        const group = nav.getByRole('button', { name: 'Espace' });
        const link = nav.getByRole('link', { name: 'Accueil' });
        assert.equal(await nav.getByText('Vide').count(), 0);
        assert.equal(await nav.locator('a').count(), 1);
        await page.reload();
        // Le groupe de la page courante est ouvert, et il l'annonce.
        await link.waitFor();
        assert.equal(await group.getAttribute('aria-expanded'), 'true');
        const panel = await group.getAttribute('aria-controls');
        assert.equal(await page.locator(`#${panel}`).count(), 1);
        await j.accessible('menu ouvert');
        const arrow = () =>
            group.evaluate((e) => getComputedStyle(e, '::after').transform);
        const opened = await arrow();
        await group.focus();
        await page.keyboard.press('Enter');
        await link.waitFor({ state: 'hidden' });
        assert.equal(await group.getAttribute('aria-expanded'), 'false');
        assert.notEqual(await arrow(), opened, "état visible à l'écran");
        await page.keyboard.press('Space');
        await link.waitFor();
        await j.discreet();
        await j.logout();
        // Une valeur lue d'un mauvais type, elle, ferme l'entrée.
        await enter((person) => (person[f.names.paths] = '/dashboard'));
        await j.focused(j.user);
        await j.closed();
    },
    async D6(j) {
        const { f, page, code } = j;
        const blocked = structuredClone(f.denied);
        blocked[Object.keys(blocked)[0]] = 'Compte bloqué par le service';
        const down =
            /Le service est indisponible\. Réessayez dans un instant\.$/;
        const causes = [
            [blocked, f.bad, /Connexion refusée\. Vérifiez votre saisie\.$/],
            [f.denied, 500, down],
            [CUT, 200, down],
            [UNREADABLE, 200, down],
            [UNREADABLE, 502, down],
            [f.denied, 429, /Trop de tentatives\. Réessayez plus tard\.$/],
        ];
        const check = async (field, said) => {
            assert.ok(await j.focused(field));
            const shown = await j.described(field);
            assert.match(shown, said);
            assert.equal(
                await field.getAttribute('aria-invalid'),
                shown.includes('refusée') ? 'true' : null
            );
            const text = await page.evaluate(() => document.body.innerText);
            assert.doesNotMatch(text, /bloqué|Panne/, 'texte du service');
            await j.closed();
        };
        for (const [body, status, said] of causes) {
            j.respond('enter', j.entry('visitor'), body, status);
            await j.user.fill(f.account('visitor'));
            await j.password.fill(PASSWORD);
            await j.button('Se connecter').click();
            await page.getByText(said).waitFor();
            await check(j.user, said);
        }
        await j.accessible('service indisponible');
        await j.ask();
        // La demande de code reste valable : la personne peut réessayer.
        for (const [body, status, said] of causes.slice(1)) {
            j.respond('check', j.proof('visitor'), body, status);
            await code.fill(f.code);
            await j.button('Valider le code').click();
            await page.getByText(said).waitFor();
            await check(code, said);
        }
        j.respond('check', j.proof('visitor'), f.accepted);
        await code.fill(f.code);
        await j.button('Valider le code').click();
        await j.dashboard();
    },
    async D7(j) {
        const { f, page, notice } = j;
        const open = async () => {
            j.respond('enter', j.entry('visitor'), f.accepted);
            await j.user.fill(f.account('visitor'));
            await j.password.fill(PASSWORD);
            await j.button('Se connecter').click();
            await j.dashboard();
            assert.equal(await notice.innerText(), '', 'avis oublié');
        };
        await open();
        if (!f.closes) {
            await j.logout();
            assert.equal(await notice.innerText(), '');
            return;
        }
        const said = async (text) => {
            await page.getByText(text, { exact: true }).waitFor();
            // Annoncé : la zone existait avant le texte, hors du focus.
            assert.equal(await notice.getAttribute('role'), 'status');
            assert.equal(await notice.innerText(), text);
            await j.accessible(text);
            await j.closed();
        };
        const unconfirmed =
            'Votre session est fermée ici, mais le service n’a pas confirmé la déconnexion.';
        for (const [body, status, text] of [
            [f.closed, 401, 'Votre session a expiré. Reconnectez-vous.'],
            [f.closed, 400, unconfirmed],
            [CUT, 200, unconfirmed],
        ]) {
            await page.evaluate(() => {
                globalThis.region = document.querySelector(
                    'main [role="status"]'
                );
            });
            await j.logout(body, status);
            await said(text);
            assert.ok(
                await page.evaluate(
                    () =>
                        globalThis.region ===
                        document.querySelector('main [role="status"]')
                ),
                'même zone, déjà présente'
            );
            // Une seule fois : un rechargement ne le redit pas.
            if (status === 401) {
                await page.reload();
                await j.user.waitFor();
                assert.equal(await notice.innerText(), '');
            }
            await open();
        }
        // Une nouvelle tentative, même refusée, retire l'avis.
        await j.logout(CUT);
        await said(unconfirmed);
        j.respond('enter', j.entry('visitor'), f.denied, f.bad);
        await j.user.fill(f.account('visitor'));
        await j.password.fill(PASSWORD);
        await j.button('Se connecter').click();
        await page.getByText('Connexion refusée.').waitFor();
        assert.equal(await notice.innerText(), '');
        await j.closed();
    },
    async D8(j) {
        const { f, page } = j;
        const links = page.locator('main').getByRole('link');
        if (!f.own) return assert.equal(await links.count(), 0);
        // Adresse directe : chaque ouverture recharge l'application.
        const reaches = async (path, end, title) => {
            await page.goto(at(path));
            await page.waitForURL(at(end));
            if (title)
                await page.getByRole('heading', { name: title }).waitFor();
            else await page.locator('main h1').waitFor();
            assert.equal(page.url(), at(end), `${path} mène à ${end}`);
        };
        const enter = async (edit) => {
            const body = structuredClone(f.accepted);
            edit?.((f.wrapper ? body[f.wrapper] : body)[f.access][f.owner]);
            j.respond('enter', j.entry('visitor'), body);
            await j.user.fill(f.account('visitor'));
            await j.password.fill(PASSWORD);
            await j.button('Se connecter').click();
        };
        const signedIn = () => j.button('Se déconnecter').count();
        // Sans session : l'aide s'ouvre par son lien et par son adresse.
        await links.filter({ hasText: 'Aide' }).click();
        await page.waitForURL(at('aide'));
        await page.getByRole('heading', { name: 'Aide' }).waitFor();
        await j.accessible('page publique');
        await page.goBack();
        await j.user.waitFor();
        await reaches('aide', 'aide', 'Aide');
        assert.equal(await signedIn(), 0);
        await reaches('compte', 'enter');
        await reaches('bilan', 'enter');
        await j.closed();
        // Connecté, le service n'envoie que l'accueil.
        await enter();
        await j.dashboard();
        await reaches('aide', 'aide', 'Aide');
        assert.equal(await signedIn(), 1);
        await reaches('compte', 'compte', 'Mon compte');
        await j.accessible('page ouverte à toute personne connectée');
        await page.reload();
        await page.getByRole('heading', { name: 'Mon compte' }).waitFor();
        await reaches('bilan', 'dashboard');
        await reaches('enter', 'dashboard');
        assert.doesNotMatch(await j.menu.innerText(), /Aide|compte|Bilan/i);
        // Fermée depuis une page publique, la session mène à la connexion ; le
        // retour arrière ne rouvre aucune page réservée.
        await reaches('compte', 'compte', 'Mon compte');
        await reaches('aide', 'aide', 'Aide');
        await j.logout();
        await page.goBack();
        await page.locator('main h1').waitFor();
        assert.equal(await page.getByText('Mon compte').count(), 0);
        assert.equal(await signedIn(), 0);
        await reaches('compte', 'enter');
        // Session expirée, depuis la page ouverte à toute personne connectée.
        await enter();
        await j.dashboard();
        await reaches('compte', 'compte', 'Mon compte');
        await j.logout(f.closed, 401);
        await page.getByText('Votre session a expiré.').waitFor();
        // Étape obligatoire en attente : l'aide s'ouvre, le reste attend.
        const stage = f.protocol.stages.find(
            ({ predicate }) => predicate.operator === 'is-true'
        );
        const { page_id } = f.design.experiences[0].session.stages.find(
            ({ id }) => id === stage.id
        );
        const step = f.design.pages
            .find(({ id }) => id === page_id)
            .path.slice(1);
        const leaf = stage.predicate.pointer.split('/').at(-1);
        await enter((person) => (person[leaf] = true));
        await page.waitForURL(at(step));
        await reaches('aide', 'aide', 'Aide');
        for (const path of ['compte', 'bilan', 'dashboard', 'enter'])
            await reaches(path, step);
        await j.logout();
    },
};

// Joue chaque cas dans son contexte ; rend { libellé: issue }.
export async function playChallenge(browser, product, label) {
    const results = {};
    for (const name of CHALLENGE_CASES) {
        try {
            const journey = await openJourney(browser, product);
            await cases[name](journey);
            await journey.close();
            results[`${label} ${name}`] = 'PASS';
        } catch (error) {
            // Le motif et sa ligne : ni corps, ni saisie.
            const line = /session-browser-challenge\.mjs:(\d+)/.exec(
                error.stack
            )?.[1];
            results[`${label} ${name}`] =
                `FAIL ${String(error.message).split('\n')[0]} (ligne ${line})`;
        }
    }
    return results;
}
