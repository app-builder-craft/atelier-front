// Page de connexion par code, rendue par la coque (première application
// réelle, F4) : le libellé et la description de chaque champ sont ceux du
// contrôle de la conception, jamais un « Identifiant » fixe ; un lien déclaré
// vers une page publique est rendu, un autre jamais.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ɵparseMessage as parseMessage } from '@angular/localize';

import { interfaceMessages } from '../extract-messages.mjs';
import { canonicalOperationPath } from './core/application-design-session.mjs';
import { designMessages } from './core/message-merge.mjs';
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
import { renderSessionFiles } from './test-support/session-legacy-digest.mjs';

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
        const files = await renderSessionFiles(
            stack,
            design,
            compileChallenge(
                composed,
                design,
                contracts,
                canonicalOperationPath
            )
        );
        const extension = stack === 'angular' ? '.ts' : '.tsx';
        return files['src/app/sign-in-' + page.id + extension];
    };
    return { form, messages: designMessages(design, design.experiences[0]) };
}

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
            const [, block] = new RegExp(
                name + ':\\s*(\\$localize`(?:[^`\\\\]|\\\\.)*`)'
            ).exec(angular);
            const read = new Function('$localize', 'return ' + block)(
                (strings) => parseMessage(strings, [])
            );
            assert.equal(read.id, id);
            assert.equal(read.text, source);
            assert.equal(read.description, description.replaceAll('|', '/'));
            assert.ok(react.includes(`${name}: m["${id}"]()`), react);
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
        /<li><a routerLink="\/aide">\{\{ text\.linkOuvrirAide \}\}<\/a><\/li>/
    );
    assert.match(
        await form('react'),
        /<li><Link to="\/aide">\{text\.linkOuvrirAide\}<\/Link><\/li>/
    );
});

test('le code en place de la coque ne contredit pas la conception', () => {
    assert.deepEqual(
        Object.keys(
            interfaceMessages({
                'app.signin.username': {},
                'app.title': {},
                'accueil.titre': {},
            })
        ),
        ['app.title', 'accueil.titre']
    );
});
