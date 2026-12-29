// `check:frame` : ce que la commande lit, fabrique et dit, sans navigateur. Le
// jeu lui-même est prouvé dans un navigateur (`check-session-browser.mjs`),
// interface cassée comprise.
import assert from 'node:assert/strict';
import { frameOther } from './proof-support/frame-other.mjs';
import { readFile, utimes, writeFile } from 'node:fs/promises';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { assertBuilt, parseArgs } from '../check-frame.mjs';
import { conclude } from './proof-support/frame-faults.mjs';
import { GESTURES, refusalText } from './proof-support/frame-refusals.mjs';
import { frameReport } from './proof-support/frame-report.mjs';
import {
    frameService,
    LIFETIME,
    TOKEN,
    UNKNOWN,
} from './proof-support/frame-service.mjs';
import { loginResponse } from './proof-support/session-browser-backend.mjs';
import { frameSubject } from './proof-support/frame-subject.mjs';
import { fixtureParent } from './test-support/external-application-fixture.mjs';
import { BREAKS } from './test-support/frame-breaks.mjs';
import {
    createChallengeProduct,
    createPlainProduct,
} from './test-support/session-challenge-product.mjs';

const at = (body, pointer) =>
    pointer
        .split('/')
        .slice(1)
        .reduce((node, name) => node?.[name], body);

async function witness(t, shape, mode = 'members', profile = 'react-spa') {
    const root = join(await fixtureParent(t), shape + mode);
    await mkdir(root);
    const product =
        shape === 'plain'
            ? await createPlainProduct(root, profile)
            : await createChallengeProduct(root, profile, { shape, mode });
    const subject = await frameSubject(product);
    return { ...product, subject, service: frameService(subject) };
}

test('options : exactes, une fois chacune', () => {
    assert.deepEqual(parseArgs(['--target-root', '/p', '--app', 'a']), {
        targetRoot: '/p',
        app: 'a',
        details: false,
    });
    for (const refused of [
        [],
        ['--target-root', '/p'],
        ['--target-root', '/p', '--app'],
        ['--target-root', '/p', '--app', 'a', '--app', 'b'],
        ['--target-root', '/p', '--app', 'a', '--force'],
    ])
        assert.throws(() => parseArgs(refused), refused.join(' '));
});

test('le faux service répond d’après le contrat de chaque témoin', async (t) => {
    for (const shape of ['root', 'nested', 'account'])
        for (const mode of ['status', 'literal', 'members']) {
            const { subject, service } = await witness(t, shape, mode);
            const { projection, menu, challenge } = subject.session;
            const label = `${shape} ${mode}`;
            const entry = { label: 'Liste', path: '/liste' };
            const body = service.opened({ menu: [entry], paths: ['/liste'] });
            assert.equal(at(body, projection.token_pointer), TOKEN, label);
            assert.deepEqual(
                at(body, projection.allowed_paths_pointer),
                [subject.landing.path, '/liste'],
                label
            );
            const [item] = at(body, projection.menu_pointer);
            assert.equal(at(item, menu.label_pointer), 'Liste', label);
            assert.equal(at(item, menu.path_pointer), '/liste', label);
            // Rien n'est dû, sauf l'étape demandée.
            const [stage] = subject.stages;
            const due = (sent) => at(sent, stage.predicate.pointer);
            const waiting =
                stage.predicate.operator === 'is-true' ? true : null;
            assert.notEqual(due(body), waiting, label);
            assert.equal(
                due(service.opened({ due: stage.id })),
                waiting,
                label
            );
            // Les deux issues ne se confondent pas, et rien n'est annoncé à tort.
            const pending = service.pending();
            assert.equal(
                at(pending, challenge.lifetime_seconds_pointer),
                LIFETIME,
                label
            );
            assert.equal(at(pending, projection.token_pointer), undefined);
            assert.ok(JSON.stringify(body).includes(UNKNOWN), label);
            assert.equal(service.code().length, challenge.verification.length);
            assert.ok(service.refused.enter < 500, label);
            // Une lecture d'une page, à son adresse ; rien hors du contrat.
            const api = `/api/${subject.contracts.values().next().value.contract.services[0].id}`;
            const read = frameOther(subject)('GET', `${api}/catalogue`);
            assert.ok(read === undefined || read.status === 200, label);
            assert.equal(
                frameOther(subject)('GET', `${api}/inconnue`),
                undefined
            );
        }
});

test('une session peut garder seulement la modification et porter une identité de compte', async (t) => {
    const { subject } = await witness(t, 'account');
    const { projection, menu } = subject.session;
    menu.actions_pointer = '/verbs';
    const path = '/objets';
    subject.pages = [
        {
            access: { permissions: ['audit', 'supprimer'] },
            actions: [
                {
                    authorization: {
                        permissions: [
                            'creer',
                            path + '#add',
                            path + '#edit',
                            path + '#disable',
                        ],
                    },
                },
            ],
        },
    ];
    const service = frameService(subject);
    const options = {
        paths: [path],
        without: ['creer', 'supprimer', path + '#add', path + '#disable'],
        subject: { courriel: 'membre@example.test', telephone: '0123456789' },
    };
    const actionsOf = (body) => {
        const entry = at(body, projection.menu_pointer).find(
            (item) => at(item, menu.path_pointer) === path
        );
        return at(entry, menu.actions_pointer);
    };
    const body = service.opened(options);
    assert.deepEqual(actionsOf(body), ['edit']);
    assert.deepEqual(at(body, projection.permissions_pointer), ['audit']);

    // Le produit peut distinguer la ligne de la personne connectée tout
    // en lui laissant le droit de désactiver les autres comptes.
    const capable = service.opened({ ...options, without: [] });
    assert.ok(actionsOf(capable).includes('disable'));
    const person = at(capable, projection.subject_pointer);
    const ownRow = { courriel: 'membre@example.test' };
    assert.equal(person.courriel, ownRow.courriel);
    assert.equal(person.telephone, '0123456789');
    assert.throws(
        () => service.opened({ subject: { inconnu: 'membre' } }),
        /CHAMP_IDENTITE_INCONNU inconnu/
    );
});

test('une page fille suit sa source : le service ne l’envoie jamais', async (t) => {
    const { subject } = await witness(t, 'account');
    const { landing, served, children } = subject;
    assert.deepEqual(
        children.map(({ path, access }) => [path, access.path_from_page_id]),
        [
            ['/saisir', landing.id],
            ['/saisir-bilan', served.find(({ path }) => path === '/bilan').id],
        ]
    );
    assert.ok(served.every(({ path }) => !path.startsWith('/saisir')));
});

test('une réponse que le contrat ne permet pas de fabriquer est dite, jamais comptée verte', async (t) => {
    const { subject } = await witness(t, 'account');
    const [reference] = [...subject.contracts.values()];
    const [service] = reference.contract.services;
    const model = reference.contract.models[0];
    const loop = { ...model, id: 'boucle', fields: [] };
    loop.fields = [
        {
            ...model.fields[0],
            name: 'encore',
            type: { kind: 'model', model_id: 'boucle' },
        },
    ];
    reference.contract.models.push(loop);
    const login = reference.contract.operations[0];
    reference.contract.operations.push({
        ...login,
        id: 'lire-boucle',
        method: 'GET',
        path: '/boucle',
        responses: [
            {
                ...login.responses[0],
                body: { ...login.responses[0].body, model_id: 'boucle' },
            },
        ],
    });
    const answer = frameOther(subject)('GET', `/api/${service.id}/boucle`);
    // La session, elle, doit se jouer en entier, ou rien n'est joué.
    const { challenge } = subject.session;
    const { session_model_id } = challenge;
    challenge.session_model_id = 'boucle';
    assert.throws(
        () => frameService(subject).assertPlayable(),
        /rien n’est joué : .*« equipment-hire-enter » .*model cycle boucle/
    );
    challenge.session_model_id = session_model_id;
    assert.equal(answer.id, 'lire-boucle');
    assert.match(answer.reason, /model cycle boucle/);
    const { text } = frameReport({
        subject,
        played: [
            {
                name: 'D9',
                ...{ notes: [], refusals: [] },
                gaps: new Map([[answer.id, answer.reason]]),
            },
        ],
    });
    assert.match(text, /^NON JOUÉ réponse de « lire-boucle » : .*boucle/m);
});

test('les noms viennent du catalogue de l’application ; une source retouchée arrête tout', async (t) => {
    const { subject, productRoot, app } = await witness(t, 'account');
    assert.equal(subject.form, 'code');
    assert.equal(subject.text('app.logout'), 'Se déconnecter');
    assert.deepEqual(
        subject.languages.map(({ name }) => name),
        ['Français', 'English']
    );
    assert.deepEqual(
        [subject.open, subject.signedIn].map((pages) =>
            pages.map(({ path }) => path)
        ),
        [['/aide'], ['/compte']]
    );
    // Une fiche a une adresse à jouer, et le chemin que le service autorise.
    assert.deepEqual(
        subject.sheets.map(({ path, pattern }) => [path, pattern]),
        [['/bilan/1', '/bilan/:numero']]
    );
    const path = join(productRoot, subject.designPath);
    await writeFile(path, (await readFile(path, 'utf8')) + '\n');
    await assert.rejects(
        frameSubject({ productRoot, app }),
        /APP_SOURCES_STALE app design descriptions\/design\.json ; lancer update-app/
    );
    await assert.rejects(
        frameSubject({ productRoot, app: 'autre' }),
        /application inconnue : autre/
    );
});

test('chaque refus tient en deux phrases : ce qui manque à une personne, puis quoi écrire et où', async (t) => {
    const products = [
        (await witness(t, 'account')).subject,
        (await witness(t, 'account', 'members', 'angular-pwa')).subject,
    ];
    for (const subject of products)
        for (const gesture of GESTURES) {
            const text = refusalText(subject, {
                gesture,
                ...{ name: 'Exemple', target: 'header > button' },
            });
            const lines = text.split('\n');
            assert.equal(lines.length, 2, gesture);
            for (const line of lines)
                assert.match(line, /^[A-ZÀ-Ý].*\.$/, gesture);
            assert.doesNotMatch(text, /undefined|Error|\.mjs|Timeout/, gesture);
        }
    const [subject] = products;
    // Un nom écrit par l'auteur se change dans la description ; un nom de
    // l'atelier ne se change pas.
    const logout = refusalText(subject, { gesture: 'logout' });
    assert.match(logout, /aucun bouton ne s’appelle « Se déconnecter »/);
    assert.match(
        logout,
        /pour un autre mot, le changer dans descriptions\/design\.json/
    );
    assert.match(
        refusalText(subject, { gesture: 'skip' }),
        /ce mot est celui de l’atelier, la page le garde/
    );
    // Chaque geste qu'un cas ou une faute nomme a ses phrases, et chacune sert.
    const used = new Set();
    for (const file of [
        'frame-cases',
        'session-browser-frame',
        'session-browser-journey',
        'browser-network',
    ])
        for (const [, ...found] of (
            await readFile(
                new URL(`./proof-support/${file}.mjs`, import.meta.url),
                'utf8'
            )
        ).matchAll(
            /(?:about|blame)\(\s*(?:[^()']*\? )?'([\w-]+)'(?: : '([\w-]+)')?/g
        ))
            for (const gesture of found.filter(Boolean)) used.add(gesture);
    for (const gesture of [
        'page-error',
        'secret',
        'page-broken',
        'frame-broken',
    ])
        used.add(gesture);
    assert.deepEqual([...used].sort(), [...GESTURES].sort());
    for (const [name, { gesture }] of Object.entries(BREAKS))
        assert.ok(!gesture || GESTURES.includes(gesture), name);
});

test('le rapport dit un geste perdu une fois, sans trace technique ni réponse du service', async (t) => {
    const { subject } = await witness(t, 'account');
    const lost = (name) => ({
        name,
        notes: ['code expiré : aucun statut'],
        gaps: new Map(),
        refusals: [
            {
                gesture: 'logout',
                cause: 'Timeout 5000ms (session-browser-journey.mjs:1)',
            },
        ],
    });
    const result = { subject, played: [lost('D1'), lost('D7')] };
    const { accepted, text } = frameReport(result);
    assert.equal(accepted, false);
    assert.equal(text.match(/^REFUS /gm).length, 1);
    assert.match(text, /^NON JOUÉ code expiré : aucun statut$/m);
    assert.match(text, /^REFUSÉ 1 point\(s\) .* : D1, D7$/m);
    assert.doesNotMatch(text, /Timeout/);
    assert.match(frameReport(result, { details: true }).text, /D7 Timeout/);
    // Une faute du code se dit une fois, avec ses écrans, comptés au-delà de trois.
    const crash = (name) => ({
        ...{ name: 'D8', notes: [], gaps: new Map() },
        refusals: [{ gesture: 'page-error', name, cause: 'TypeError' }],
    });
    const crashed = frameReport(
        { subject, played: ['A', 'B', 'C', 'D', 'E'].map(crash) },
        { details: true }
    );
    assert.deepEqual(crashed.gestures, ['page-error']);
    assert.match(
        crashed.text,
        /^REFUS Écran « A », « B », « C » et 2 de plus : /m
    );
    assert.match(crashed.text, /D8 TypeError/);
    const plain = await witness(t, 'plain');
    const alone = frameReport({
        subject: plain.subject,
        played: [
            {
                ...{ name: 'D9', notes: [], refusals: [], plain: true },
                gaps: new Map(),
            },
        ],
    });
    assert.equal(alone.accepted, true);
    assert.match(alone.text, /sans session/);
    assert.match(alone.text, /l’apparence est absent : c’est permis/);
});

test('une faute du code porte son propre geste ; le geste qui passait par là n’est pas accusé', () => {
    const failed = (gesture) => ({ gesture, cause: 'délai' });
    const fault = (gesture, name = 'Connexion') => ({
        ...{ gesture, name, cause: 'TypeError' },
    });
    const said = (...given) =>
        conclude(...given).map(({ gesture, cause }) => `${gesture} ${cause}`);
    // Seul en cause, un geste se dit.
    assert.deepEqual(said([], failed('session')), ['session délai']);
    // Une erreur explique un écran qui ne vient pas, pas un nom absent.
    assert.deepEqual(said([fault('page-error')], failed('sign-in')), [
        'page-error TypeError',
    ]);
    assert.deepEqual(said([fault('page-error')], failed('logout')), [
        'page-error TypeError',
        'logout délai',
    ]);
    // Une requête coupée fausse toute la suite.
    assert.deepEqual(said([fault('undeclared')], failed('logout')), [
        'undeclared TypeError',
    ]);
    // Un écran arrêté se dit une fois, avec le type de son erreur.
    const stopped = { gesture: 'page-broken', name: 'Connexion' };
    assert.deepEqual(said([fault('page-error')], failed('sign-in'), stopped), [
        'page-broken TypeError',
    ]);
    // Un cas vert jusqu'au bout ne cache pas une faute.
    assert.deepEqual(said([fault('foreign')]), ['foreign TypeError']);
});

test('une construction absente ou plus ancienne que ses sources n’est pas jouée', async (t) => {
    const { subject, productRoot } = await witness(t, 'account');
    await assert.rejects(assertBuilt(productRoot, subject), /est absente/);
    const index = join(subject.build, subject.locale, 'index.html');
    await mkdir(join(index, '..'), { recursive: true });
    await writeFile(index, '');
    await assertBuilt(productRoot, subject);
    await utimes(index, 0, 0);
    await assert.rejects(
        assertBuilt(productRoot, subject),
        /plus ancienne que ses sources .* nx run app:build:production/
    );
});

test('le serveur du banc écrit au pointeur déclaré et garde les droits simples', () => {
    const config = {
        projection: {
            token_pointer: '/key',
            menu_pointer: '/menu',
            allowed_paths_pointer: '/paths',
            permissions_pointer: '/grants',
        },
        menu: {
            path_pointer: '/url',
            children_pointer: '/links',
            actions_pointer: '/rights/verbs',
        },
        stages: [],
    };
    const examplePages = [
        {
            access: { permissions: ['/catalogue#read', 'ordinary'] },
            actions: [{ authorization: { permissions: ['/archive#edit'] } }],
        },
    ];
    const sessionResult = {
        key: '',
        grants: [],
        paths: ['/catalogue', '/archive'],
        menu: [{ links: [{ url: '/catalogue' }, { url: '/archive' }] }],
    };
    const fixture = {
        sessionResult,
        wireResponse: sessionResult,
        examplePages,
    };
    const demo = loginResponse({ fixture, config }, 'un');
    const [first, second] = demo.menu[0].links;
    assert.deepEqual(first.rights.verbs, ['read']);
    assert.deepEqual(second.rights.verbs, ['edit']);
    assert.deepEqual(demo.grants, ['ordinary']);
});
