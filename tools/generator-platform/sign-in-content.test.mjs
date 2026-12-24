// Page de connexion par code, posée par le modèle (interface libre ; première
// application réelle, F4) : le libellé et la description de chaque champ sont ceux du
// contrôle de la conception, jamais un « Identifiant » fixe ; un lien déclaré
// vers une page publique est rendu, un autre jamais.
import assert from 'node:assert/strict';
import test from 'node:test';

import { interfaceMessages } from '../extract-messages.mjs';
import { canonicalOperationPath } from './core/application-design-session.mjs';
import { designMessages, mergeMessages } from './core/message-merge.mjs';
import { compileChallenge } from './core/session-challenge.mjs';
import {
    bindSessionProtocols,
    composedSession,
} from './core/session-protocol.mjs';
import { ACCOUNT, addOwnPages } from './test-support/own-pages.mjs';
import {
    challengeFixture,
    variants,
} from './test-support/session-challenge-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';
import { renderFrameFiles } from './test-support/frame-files.mjs';

// Un texte libre peut porter les signes que `$localize` réserve.
const FIELDS = {
    username: ['Adresse : `pro` | $perso', 'Compte : celui du service.'],
    password: ['Phrase secrète', 'Secret | jamais affiché.'],
    code: ['Code reçu', 'Reçu par message.'],
};

async function signIn(options, own) {
    const f = challengeFixture(options);
    const { design, protocol } = f;
    const { challenge } = protocol;
    const [page] = design.pages;
    const { session } = design.experiences[0];
    const describe = (action, name, [label, description]) => {
        const { control_id } = page.actions
            .find(({ id }) => id === action)
            .input_bindings.find(({ target_name }) => target_name === name);
        Object.assign(
            page.controls.find(({ id }) => id === control_id),
            { label, description }
        );
    };
    const login = session.producer.action_id;
    describe(login, challenge.username_field, FIELDS.username);
    describe(login, challenge.password_field, FIELDS.password);
    describe(
        session.challenge.verification_action_id,
        challenge.verification.code_field,
        FIELDS.code
    );
    if (own) {
        addOwnPages(design);
        // Un lien vers une page réservée serait renvoyé ici : il n'est pas rendu.
        page.actions.push({
            ...structuredClone(page.actions.at(-1)),
            id: 'ouvrir-compte',
            destination_page_id: ACCOUNT,
        });
    }
    await bindSessionProtocols(design, async () => bytesOf(protocol));
    const contracts = new Map([
        [
            f.contract.contract.id,
            { ...design.backend_contracts[0], contract: f.contract },
        ],
    ]);
    const form = async (stack) => {
        const composed = composedSession(session);
        const { model } = renderFrameFiles(
            stack,
            design,
            compileChallenge(
                composed,
                design,
                contracts,
                canonicalOperationPath
            )
        );
        return model.signIn[
            stack === 'angular' ? 'page.component.html' : 'page.tsx'
        ];
    };
    return { form, messages: designMessages(design, design.experiences[0]) };
}

const decoded = (text) =>
    text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(code));

test('chaque champ porte le libellé et la description de la conception, pour chaque témoin', async () => {
    for (const options of variants) {
        const { form, messages } = await signIn(options);
        const angular = await form('angular');
        const react = await form('react');
        for (const [name, [source, description]] of Object.entries(FIELDS)) {
            const id = 'app.signin.' + name;
            assert.deepEqual(messages[id], {
                description,
                source,
                origin: 'conception',
            });
            const [, note, text] = new RegExp(
                `<ng-container i18n="([^"]*)@@${id}">([^<]*)</ng-container>`
            ).exec(angular);
            assert.equal(decoded(text), source);
            assert.equal(decoded(note), description.replaceAll('|', '/'));
            assert.ok(react.includes(`{m['${id}']()}<input {...${name}} />`));
        }
        for (const text of [angular, react]) {
            assert.doesNotMatch(text, /Identifiant/);
            assert.doesNotMatch(text, /RouterLink|<Link|<ul>/, 'aucun lien');
        }
    }
});

test('un lien déclaré vers une page publique est rendu, et lui seul', async () => {
    const { form, messages } = await signIn(
        { shape: 'account', mode: 'members' },
        true
    );
    assert.equal(messages['app.signin.link.ouvrir-aide'].source, 'Aide');
    assert.deepEqual(
        Object.keys(messages).filter((id) => /\.link\./.test(id)),
        ['app.signin.link.ouvrir-aide']
    );
    assert.match(
        await form('angular'),
        /<li><a routerLink="\/aide" i18n="[^"]+@@app\.signin\.link\.ouvrir-aide">Aide<\/a><\/li>/
    );
    assert.match(
        await form('react'),
        /<li><Link to="\/aide">\{m\['app\.signin\.link\.ouvrir-aide'\]\(\)\}<\/Link><\/li>/
    );
});

test('une ancienne coque ne contredit pas la conception ; la page de l’application, si', () => {
    const code = { 'app.signin.username': {}, 'app.title': {} };
    const read = (path) =>
        Object.keys(
            interfaceMessages(code, {
                app_name: 'demo',
                generated_files: [{ path }],
            })
        );
    assert.deepEqual(read('apps/demo/src/app/sign-in-page_1.ts'), [
        'app.title',
    ]);
    assert.deepEqual(read('apps/demo/src/app/app.ts'), Object.keys(code));
    const message = (source, origin) => ({
        'app.signin.username': { description: 'Compte', source, origin },
    });
    assert.throws(
        () =>
            mergeMessages({ messages: {} }, [
                message('Courriel', 'conception'),
                message('Compte', 'code'),
            ]),
        /MESSAGE_CONFLICT app\.signin\.username : « Courriel » et « Compte » ; écrire le même texte dans la page/
    );
});
