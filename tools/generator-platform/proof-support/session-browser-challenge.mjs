// Le cadre et la connexion d'une application construite, dans un navigateur
// réel, sans relais ni Docker. Les cas prennent leurs données du produit
// (`frame-subject.mjs`, `frame-service.mjs`) : le même jeu juge un témoin de
// l'atelier et l'application d'un auteur, quel que soit son dessin.
// D1 saisie et rechargement ; D2 clavier, noms, titre, focus et erreur ; D3
// renvoi et durées ; D4 abandon et changement de compte ; D5 réponse valide qui
// s'écarte du contrat là où la session ne lit rien, menu à groupes ; D6 cause
// d'un échec : refus, panne, coupure, réponse illisible, trop de tentatives ;
// D7 session expirée et déconnexion que le service ne confirme pas ; D8 pages
// que l'application possède seule, que le service ne connaît pas ; D9 cadre :
// clavier, écran étroit, langue, apparence, déconnexion lente ; D10 cadre
// absent, page absente, page fautive : la personne n'est jamais coincée.
import assert from 'node:assert/strict';

import { FRAME_CASES } from './session-browser-frame.mjs';
import { conclude } from './frame-faults.mjs';
import { frameService, LIFETIME } from './frame-service.mjs';
import { frameSubject } from './frame-subject.mjs';
import {
    CUT,
    held,
    openJourney,
    UNREADABLE,
} from './session-browser-journey.mjs';

const EVERY = ['code', 'direct', 'none'];
const SESSION = ['code', 'direct'];

const CASES = {
    async D1(j) {
        const { s, service, page, code } = j;
        assert.equal(
            await j.user.getAttribute('type'),
            service.email ? 'email' : 'text'
        );
        await j.ask();
        j.about('sign-in');
        const { numeric } = s.session.challenge.verification;
        const text = service.code();
        assert.equal(await code.getAttribute('type'), 'text');
        assert.equal(
            await code.getAttribute('inputmode'),
            numeric ? 'numeric' : null
        );
        assert.equal(await code.evaluate((e) => e.form.method), 'post');
        if (text.length > 1) {
            await code.fill(text.slice(1));
            assert.equal(
                await code.evaluate((e) => e.validity.patternMismatch),
                true
            );
        }
        await page.reload();
        await j.ready();
        await j.closed();
        await j.ask();
        // Un collage du presse-papiers, espaces compris, garde le zéro initial.
        await j.context.grantPermissions(['clipboard-write'], {
            origin: new URL(page.url()).origin,
        });
        await page.evaluate(
            (pasted) => navigator.clipboard.writeText(pasted),
            ` ${text.slice(0, 3)} ${text.slice(3)} `
        );
        await code.focus();
        await page.keyboard.press('ControlOrMeta+v');
        await j.closed();
        j.respond('check', service.proof('visitor'), service.opened());
        j.about('submit', s.text('app.signin.verify'));
        await j.button('app.signin.verify').click();
        await j.inside();
        await page.reload();
        await j.inside();
        const other = await j.context.newPage();
        await other.goto(j.at(s.landing.path));
        await other.waitForURL(j.at(s.signIn.path));
        await other.close();
        await j.logout();
        // La connexion directe reste une seule étape.
        await j.enter();
        assert.deepEqual(j.calls, [
            ...['enter', 'enter', 'check'],
            ...(service.closes ? ['close'] : []),
            'enter',
        ]);
    },
    async D2(j) {
        const { s, service, page, code, title } = j;
        const press = (key) => page.keyboard.press(key);
        for (const [id, field] of [
            ['app.signin.username', j.user],
            ['app.signin.password', j.password],
        ])
            await j.nameOf(field, s.text(id));
        for (const { id } of s.links) {
            j.about('link', s.text(id));
            await j.linkTo(id).waitFor();
        }
        j.about('step');
        const first = await title.innerText();
        if (j.exact) assert.equal(first, s.text('app.signin.title'));
        await j.accessible('connexion');
        const refused = s.text('app.signin.refused');
        const { enter: bad, check: badCode } = service.refused;
        if (bad) {
            await j.user.focus();
            await page.keyboard.type(service.account('visitor'));
            await j.password.focus();
            await page.keyboard.type(service.secret());
            const body = service.denied('enter', bad);
            j.respond('enter', service.credentials('visitor'), body, bad);
            await press('Enter');
            j.about('sign-in-notice', refused);
            await j.said(refused);
            assert.ok(await j.focused(j.user), 'champ rendu après un refus');
            assert.equal(await j.user.getAttribute('aria-invalid'), 'true');
            assert.equal(await j.described(j.user), refused);
            assert.equal(await j.user.inputValue(), service.account('visitor'));
            assert.equal(await j.password.inputValue(), '', 'secret retiré');
            await j.accessible('connexion refusée');
        } else
            j.skip('refus de la connexion', 'aucun statut de refus au contrat');
        await j.user.fill(service.account('visitor'));
        await j.password.fill(service.secret());
        j.respond(
            'enter',
            service.credentials('visitor'),
            service.pending(),
            service.challengeStatus
        );
        await press('Enter');
        j.about('step');
        await code.waitFor();
        assert.ok(await j.focused(title), "titre de l'étape annoncé");
        const second = await title.innerText();
        assert.notEqual(second, first, 'étape dite par le titre');
        if (j.exact) assert.equal(second, s.text('app.signin.step'));
        await j.nameOf(code, s.text('app.signin.code'));
        j.about('sign-in');
        assert.equal(await code.getAttribute('aria-invalid'), null);
        if (s.session.challenge.lifetime_seconds_pointer) {
            j.about('lifetime');
            const lifetime = `${s.text('app.signin.lifetime')} ${LIFETIME}`;
            assert.equal(await j.described(code), lifetime);
            await page.getByText(lifetime).first().waitFor();
        }
        await code.focus();
        if (badCode) {
            const body = service.denied('check', badCode);
            j.respond('check', service.proof('visitor'), body, badCode);
            await page.keyboard.type(service.code());
            await press('Enter');
            j.about('sign-in-notice', refused);
            await j.said(refused);
            assert.ok(await j.focused(code), 'code rendu après un refus');
            assert.equal(await code.getAttribute('aria-invalid'), 'true');
            assert.ok((await j.described(code)).endsWith(refused));
            await j.accessible('code refusé');
            await j.closed();
        } else j.skip('refus du code', 'aucun statut de refus au contrat');
        j.respond('check', service.proof('visitor'), service.opened());
        await code.fill('');
        await code.focus();
        await page.keyboard.type(service.code());
        await press('Enter');
        await j.inside();
        j.about('content');
        assert.ok(await j.inContent(), 'focus au contenu');
    },
    async D3(j) {
        const { s, service, code } = j;
        await j.ask();
        const again = j.button('app.signin.resend');
        const said = async (text) => {
            j.about('sign-in-notice', text);
            await j.said(text);
        };
        if (!service.steps.repeat) assert.equal(await again.count(), 0);
        else {
            j.about('resend');
            await again.waitFor();
            const reference = service.again('visitor');
            if (service.delayed) {
                j.respond('repeat', reference, service.limited(2), 429);
                await again.click();
                await said(
                    `${s.text('app.signin.wait')} ${s.text('app.signin.delay')} 2`
                );
                j.about('resend');
                assert.ok(await again.isDisabled());
                assert.ok(await j.focused(code));
                const count = j.calls.length;
                // Le délai passé, le bouton revient seul ; rien n'est envoyé.
                await j.enabled(again);
                assert.equal(j.calls.length, count, 'aucun envoi automatique');
            }
            j.respond('repeat', reference, service.limited(), 429);
            await again.click();
            await said(s.text('app.signin.limited'));
            j.about('resend');
            assert.ok(await again.isEnabled());
            j.respond('repeat', reference, service.sent());
            await again.click();
            await said(s.text('app.signin.sent'));
            assert.ok(await j.focused(code));
            await j.closed();
        }
        if (service.expired)
            await j.verify(
                service.denied('check', service.expired),
                service.expired
            );
        else if (s.session.challenge.lifetime_seconds_pointer) {
            // Le code expire de lui-même, à la durée que le service a donnée.
            await j.page.reload();
            await j.ready();
            await j.submit(service.pending(1), service.challengeStatus);
        } else
            return j.skip(
                'code expiré',
                'le protocole ne donne ni durée ni statut'
            );
        await said(s.text('app.signin.expired'));
        j.about('step');
        assert.ok(await j.focused(j.title));
        return j.closed();
    },
    async D4(j) {
        const { s, service, page } = j;
        await j.ask();
        j.about('cancel');
        await j.button('app.signin.cancel').click();
        await j.user.waitFor();
        j.about('step');
        assert.ok(await j.focused(j.title));
        await j.closed();
        await page.goto(j.at(s.landing.path));
        await j.ready();
        await j.closed();
        // Le faux service exige la référence de ce compte, pas du précédent.
        await j.ask('another');
        await j.verify(service.opened(), undefined, 'another');
        await j.inside();
        await j.logout();
        // Partie pendant une réponse lente, la personne reste où elle est.
        const [link] = s.links;
        if (!link)
            return j.skip(
                'connexion quittée pendant l’attente',
                'elle ne mène à aucune page publique'
            );
        const { hold, free } = held();
        const { response_status: opens } = s.session.producer;
        await j.submit(service.opened(), opens, 'visitor', hold);
        j.about('link', s.text(link.id));
        await j.linkTo(link.id).click();
        const target = s.pages.find(({ path }) => path === link.path);
        await j.arrives(target);
        free();
        await page.waitForTimeout(300);
        await j.arrives(target);
        j.about('session');
        assert.equal(
            await page.evaluate(() => sessionStorage.length),
            0,
            'connexion abandonnée'
        );
        return j.noLeave();
    },
    async D5(j) {
        const { s, service, page } = j;
        const entry = { label: 'Entrée une', path: s.landing.path };
        const grouped = Boolean(s.session.menu.children_pointer);
        const menu = grouped
            ? [{ label: 'Rubrique', children: [entry] }, { label: 'Vide' }]
            : [entry, { label: 'Vide' }];
        await j.enter({ menu, edit: service.deviant });
        await page.reload();
        await j.inside();
        const link = j.entry(entry.label);
        await j.reveal(link, grouped ? 'Rubrique' : undefined);
        j.about('menu-entries');
        assert.equal(await j.menu.getByText('Vide').count(), 0);
        await j.shows([entry.label]);
        const group = j.menu.getByRole('button', {
            ...{ name: 'Rubrique', exact: true },
        });
        if (grouped) {
            j.about('group');
            await group.waitFor();
        }
        await j.accessible('menu ouvert', { page: false });
        if (grouped) {
            const state = () => group.getAttribute('aria-expanded');
            j.about('group-state');
            assert.equal(await state(), 'true');
            const panel = await group.getAttribute('aria-controls');
            if (j.exact)
                assert.equal(await page.locator(`#${panel}`).count(), 1);
            for (const [key, open] of [
                ['Enter', false],
                ['Space', true],
            ]) {
                j.about('group');
                await group.focus();
                await page.keyboard.press(key);
                await link.waitFor({ state: open ? 'visible' : 'hidden' });
                j.about('group-state');
                await j.becomes(state, String(open));
            }
        }
        if (grouped && j.exact) {
            // Le choix de la personne vaut jusqu'à la navigation suivante.
            await group.click();
            await link.waitFor({ state: 'hidden' });
            await j.turn();
            await link.waitFor();
        }
        await j.discreet();
        await j.logout();
        // Une valeur lue d'un mauvais type, elle, ferme l'entrée.
        await j.submit(service.opened({ edit: service.broken }));
        await page.waitForLoadState('networkidle');
        await j.closed();
    },
    async D6(j) {
        const { s, service, page, code } = j;
        const down = s.text('app.signin.unavailable');
        const refused = s.text('app.signin.refused');
        const causes = (step) => [
            ...(service.refused[step]
                ? [
                      [
                          service.denied(step, service.refused[step]),
                          service.refused[step],
                          refused,
                      ],
                  ]
                : []),
            [service.denied(step, 500), 500, down],
            [CUT, 200, down],
            [UNREADABLE, 200, down],
            [UNREADABLE, 502, down],
            [service.denied(step, 429), 429, s.text('app.signin.limited')],
        ];
        const check = async (field, text) => {
            j.about('sign-in-notice', text);
            await j.said(text);
            assert.ok(await j.focused(field));
            assert.ok((await j.described(field)).endsWith(text));
            assert.equal(
                await field.getAttribute('aria-invalid'),
                text === refused ? 'true' : null
            );
            const shown = await page.evaluate(() => document.body.innerText);
            for (const word of [service.said, 'Panne'])
                assert.ok(!shown.includes(word), 'texte du service');
            await j.closed();
        };
        for (const [body, status, text] of causes('enter')) {
            await j.submit(body, status);
            await check(j.user, text);
        }
        await j.accessible('service indisponible');
        // Service lent : une seule demande, et l'attente se voit.
        const { hold, free } = held();
        const sent = j.calls.length;
        await j.submit(service.denied('enter', 500), 500, 'visitor', hold);
        j.about('sign-in-wait');
        const send = j.button('app.signin.login');
        await j.waits(send);
        assert.ok(await j.user.isDisabled(), 'champ encore actif');
        await send.click({ force: true });
        await page.waitForTimeout(150);
        free();
        await check(j.user, down);
        assert.equal(j.calls.length, sent + 1, 'une seule demande');
        await j.ask();
        // La demande de code reste valable : la personne peut réessayer.
        for (const [body, status, text] of causes('check').filter(
            ([, , said]) => said !== refused
        )) {
            await j.verify(body, status);
            await check(code, text);
        }
        await j.verify(service.opened());
        await j.inside();
    },
    async D7(j) {
        const { s, service, page } = j;
        const open = async () => {
            await j.enter();
            await forgotten();
        };
        const expired = s.text('socle.session.expired');
        const unconfirmed = s.text('socle.session.unconfirmed');
        // Un avis se dit une fois ; le garder est un choix du dessin.
        const forgotten = async () => {
            for (const text of [expired, unconfirmed]) {
                j.about('notice-stale', text);
                assert.equal(await page.getByText(text).count(), 0, 'oublié');
            }
        };
        // Annoncé : la zone existait avant le texte, hors du focus.
        const mark = () =>
            page.evaluate(() => {
                globalThis.zones = [
                    ...document.querySelectorAll('[role="status"]'),
                ];
            });
        const said = async (text) => {
            j.about('notice', text);
            await j.said(text);
            assert.ok(
                await page.evaluate(
                    (words) =>
                        [...document.querySelectorAll('[role="alert"]')]
                            .concat(globalThis.zones)
                            .some(
                                (zone) =>
                                    zone.isConnected &&
                                    zone.textContent.includes(words)
                            ),
                    text
                ),
                'même zone, déjà présente'
            );
            await j.accessible(text);
            await j.closed();
        };
        await open();
        if (!service.closes) {
            await j.logout();
            await forgotten();
            // Sans déconnexion au service, l'expiration vient d'une lecture.
            const reader = [s.landing, ...s.signedIn, ...s.served].find(
                ({ loads }) => loads.length
            );
            const silent = 'aucune page ne lit de donnée protégée';
            if (!reader) return j.skip('session expirée', silent);
            await j.enter({ paths: [reader.path] });
            await page.goto(j.at(reader.path));
            await j.arrives(reader);
            j.answers.expired = true;
            await page.reload();
            await page.waitForLoadState('networkidle');
            if (!j.answers.refused) return j.skip('session expirée', silent);
            j.about('notice', expired);
            return j.said(expired);
        }
        for (const [body, status, text] of [
            [{}, 401, expired],
            [{}, 400, unconfirmed],
            [CUT, 200, unconfirmed],
        ]) {
            await mark();
            await j.logout(body, status);
            await said(text);
            // Une seule fois : un rechargement ne le redit pas.
            if (status === 401) {
                await page.reload();
                await j.ready();
                await forgotten();
            }
            await open();
        }
        if (s.form !== 'code' || !service.refused.enter) return undefined;
        // Une nouvelle tentative, même refusée, retire l'avis.
        await mark();
        await j.logout(CUT, 200);
        await said(unconfirmed);
        const bad = service.refused.enter;
        await j.submit(service.denied('enter', bad), bad);
        j.about('sign-in-notice', s.text('app.signin.refused'));
        await j.said(s.text('app.signin.refused'));
        await forgotten();
        return j.closed();
    },
    async D8(j) {
        const { s, page } = j;
        // Adresse directe : chaque ouverture recharge l'application.
        const reaches = async (asked, end = asked) => {
            await page.goto(j.at(asked.path));
            await j.arrives(end);
        };
        const [open] = s.open;
        const [mine] = s.signedIn;
        const [served] = s.served;
        // Page fille : elle suit le chemin de sa source, reçu ou non.
        const follows = (source) => (page) =>
            (page.access.path_from_page_id === s.landing.id) === source;
        const child = s.children.find(follows(true));
        const orphan = s.children.find(follows(false));
        const [link] = s.links;
        if (link) {
            // Sans session : une page publique s'ouvre par son lien.
            j.about('link', s.text(link.id));
            await j.linkTo(link.id).click();
            await j.arrives(s.pages.find(({ path }) => path === link.path));
            await page.goBack();
            await j.ready();
        }
        if (open) {
            await reaches(open);
            await j.noLeave();
            await j.accessible('page publique', { page: false });
        }
        for (const target of [mine, served, child, orphan].filter(Boolean))
            await reaches(target, s.signIn);
        await j.ready();
        await j.closed();
        // Même chemin admis, mais il manque une action exigée par la page.
        if (s.session.menu.actions_pointer) {
            const paths = [...s.served, ...s.sheets].map(
                (p) => p.pattern ?? p.path
            );
            for (const gated of [...s.children, ...s.served, ...s.sheets]) {
                const without = gated.access.permissions.find((name) =>
                    /^\/[^#]*#/.test(name)
                );
                if (!without) continue;
                await j.enter({ paths, without });
                await reaches(gated, s.landing);
                await j.logout();
                break;
            }
        }
        // Connecté, le service n'envoie que l'accueil.
        await j.enter();
        if (open) {
            await reaches(open);
            j.about('logout');
            await j.uncover(j.leave);
        }
        if (mine) {
            await reaches(mine);
            await j.accessible('page ouverte à toute personne connectée', {
                page: false,
            });
            await page.reload();
            await j.arrives(mine);
        }
        if (served) await reaches(served, s.landing);
        if (child) await reaches(child);
        if (orphan) await reaches(orphan, s.landing);
        await reaches(s.signIn, s.landing);
        await j.shows(
            j.service.actionPaths.filter((path) => path === s.landing.path)
        );
        // Fermée depuis une page publique, la session mène à la connexion ; le
        // retour arrière ne rouvre aucune page réservée.
        if (mine) await reaches(mine);
        if (open) await reaches(open);
        await j.logout();
        await page.goBack();
        await page.waitForLoadState('networkidle');
        await j.noLeave();
        j.about('session');
        if (mine) assert.notEqual(page.url(), j.at(mine.path));
        if (mine) await reaches(mine, s.signIn);
        await page.goto(j.at(s.landing.path));
        await j.ready();
        // Étape obligatoire en attente : l'aide s'ouvre, le reste attend.
        const [due] = s.stages;
        if (!due) return j.skip('étape obligatoire', 'aucune n’est décrite');
        await j.enter({ due: due.id });
        // La langue se choisit encore : la session n'est pas ouverte.
        for (const { name } of s.languages.slice(1)) {
            j.about('language', name);
            await j.uncover(j.named('link', name));
        }
        if (open) await reaches(open);
        for (const target of [
            ...[mine, served, child, orphan],
            ...[s.landing, s.signIn],
        ].filter(Boolean))
            await reaches(target, due.page);
        return j.logout();
    },
    ...FRAME_CASES,
};

// Chaque cas, avec les formes de session où il se joue.
const FORMS = {
    ...{ D1: ['code'], D2: ['code'], D3: ['code'], D4: ['code'] },
    ...{ D5: SESSION, D6: ['code'], D7: SESSION, D8: SESSION },
    ...{ D9: EVERY, D10: EVERY },
};
export const CHALLENGE_CASES = Object.freeze(Object.keys(FORMS));
export const casesOf = (form) =>
    CHALLENGE_CASES.filter((name) => FORMS[name].includes(form));

// Le motif d'un échec et sa ligne : ni valeur obtenue, ni corps, ni saisie.
function causeOf(error) {
    const line = /session-browser-\w+\.mjs:\d+/.exec(error.stack)?.[0];
    const reason = error.generatedMessage
        ? 'valeur inattendue'
        : String(error.message).split('\n')[0];
    return `${reason} (${line})`;
}

async function playCase(browser, name, options) {
    const start = performance.now();
    const journey = await openJourney(browser, options);
    const { notes, gaps } = journey;
    let failure, broken;
    try {
        await journey.start();
        await CASES[name](journey);
        await journey.close();
    } catch (error) {
        failure = { ...journey.now, cause: causeOf(error) };
        broken = await journey.broken().catch(() => undefined);
    }
    const refusals = conclude(await journey.watch.seen(), failure, broken);
    await journey.dispose();
    return {
        ...{ name, notes, gaps, refusals, plain: journey.plain },
        ms: Math.round(performance.now() - start),
    };
}

// Joue une application construite. `exact` : le dessin est le modèle de
// l'atelier, jugé aussi sur ce qu'un autre dessin a le droit de changer ;
// `lanes` : cas joués en même temps, chacun dans son contexte.
export async function playFrame(
    browser,
    product,
    { lanes = 1, ...options } = {}
) {
    const subject = await frameSubject(product);
    const service = frameService(subject);
    service.assertPlayable();
    const names = casesOf(subject.form);
    const played = new Map();
    const next = names.values();
    await Promise.all(
        Array.from({ length: lanes }, async () => {
            for (const name of next)
                played.set(
                    name,
                    await playCase(browser, name, {
                        ...{ subject, service },
                        ...options,
                    })
                );
        })
    );
    return { subject, played: names.map((name) => played.get(name)) };
}

// Même jeu sur un témoin de l'atelier ; rend { libellé: issue }.
export async function playChallenge(browser, product, label) {
    const { played } = await playFrame(browser, product, { exact: true });
    return Object.fromEntries(
        played.map(({ name, refusals: [first] }) => [
            `${label} ${name}`,
            first ? `FAIL ${first.gesture} : ${first.cause}` : 'PASS',
        ])
    );
}
