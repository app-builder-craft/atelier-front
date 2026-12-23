// Refus de liaison de la session (première application réelle, A2) : chacun dit
// le fichier, le champ, puis quoi écrire. La règle ne change pas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { validateApplicationSessions } from './core/application-design-session.mjs';
import { bindSessionProtocols } from './core/session-protocol.mjs';
import { challengeFixture } from './test-support/session-challenge-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';

const schema = JSON.parse(
    readFileSync(
        new URL('./schemas/application-design.schema.json', import.meta.url)
    )
);
const PROTOCOL = 'contracts/session.json';

async function errors(edit) {
    const f = challengeFixture({ shape: 'account', mode: 'members' });
    f.experience = f.design.experiences[0];
    f.session = f.experience.session;
    f.page = (id) => f.design.pages.find((entry) => entry.id === id);
    f.operation = (name) =>
        f.contract.operations.find((entry) => entry.id === f.id(name));
    const expected = edit?.(f);
    await bindSessionProtocols(f.design, async () => bytesOf(f.protocol));
    const contracts = new Map([
        [
            f.contract.contract.id,
            { ...f.design.backend_contracts[0], contract: f.contract },
        ],
    ]);
    return {
        expected,
        found: validateApplicationSessions(f.design, schema, contracts),
    };
}

// Un modèle du menu perd le champ que le protocole y lit.
function dropField(f, name) {
    const holders = f.contract.models.filter(({ fields }) =>
        fields?.some((field) => field.name === name)
    );
    assert.ok(holders.length, name);
    for (const model of holders)
        model.fields = model.fields.filter((field) => field.name !== name);
    return holders;
}

for (const [name, edit] of [
    [
        'enfants du menu non déclarés au contrat',
        (f) => {
            const pointer = f.protocol.menu.children_pointer;
            const [model] = dropField(f, pointer.slice(1));
            return `${PROTOCOL} $.menu.children_pointer: the contract does not declare ${pointer} on menu items (model ${model.id}); declare this array in the contract, or remove children_pointer for a flat menu`;
        },
    ],
    [
        'libellé du menu mal désigné',
        (f) => {
            f.protocol.menu.label_pointer = '/absent';
            return new RegExp(
                `^APP_SESSION_BINDING ${PROTOCOL} \\$\\.menu\\.label_pointer: the contract does not declare /absent on model \\S+; correct the pointer or declare the field in the contract$`
            );
        },
    ],
    [
        'pointeur du défi non déclaré',
        (f) => {
            f.protocol.challenge.lifetime_seconds_pointer += 'x';
            return new RegExp(
                `^APP_SESSION_BINDING ${PROTOCOL} \\$\\.challenge\\.lifetime_seconds_pointer: the contract does not declare \\S+x on model `
            );
        },
    ],
    [
        'page d’accueil publique',
        (f) => {
            const id = f.session.landing_page_id;
            f.page(id).access.mode = 'public';
            return `$.experiences[${f.experience.id}].session.landing_page_id: page ${id} must belong to this experience with authenticated access`;
        },
    ],
    [
        'page d’entrée autre que la connexion',
        (f) => {
            f.experience.entry_page_id = f.session.landing_page_id;
            return `$.experiences[${f.experience.id}].entry_page_id: expected the sign-in page ${f.session.producer.page_id}`;
        },
    ],
    [
        'page d’étape publique',
        (f) => {
            const [stage] = f.session.stages;
            f.page(stage.page_id).access.mode = 'public';
            return `$.experiences[${f.experience.id}].session.stages[${stage.id}].completion.page_id: page ${stage.page_id} must have authenticated access`;
        },
    ],
    [
        'statut de succès inconnu du contrat',
        (f) => {
            const { producer } = f.protocol.stages[0].completion;
            producer.response_status = 299;
            return `${PROTOCOL} $.stages[${f.protocol.stages[0].id}].completion.producer.response_status: operation ${producer.operation_ref.operation_id} declares no JSON success response 299`;
        },
    ],
    [
        'opération protégée oubliée',
        (f) => {
            const removed = f.protocol.protected_operations.shift();
            const key = removed.contract_id + ':' + removed.operation_id;
            const page = f.design.pages.find(({ actions }) =>
                actions.some(
                    ({ operation_ref }) =>
                        operation_ref?.operation_id === removed.operation_id
                )
            );
            const { id } = page.actions.find(
                ({ operation_ref }) =>
                    operation_ref?.operation_id === removed.operation_id
            );
            return `${PROTOCOL} $.protected_operations: page ${page.id} uses ${key} (${id}); add this operation, or remove it from the page`;
        },
    ],
    [
        'chemin d’opération différent du contrat',
        (f) => {
            const [binding] = f.protocol.protected_operations;
            const { path } = binding;
            binding.path = '/autre';
            return `${PROTOCOL} $.protected_operations[0].path: ${binding.contract_id}:${binding.operation_id} declares ${path} in the contract`;
        },
    ],
])
    test('refus nommé : ' + name, async () => {
        const { expected, found } = await errors(edit);
        assert.equal(found.length, 1);
        if (expected instanceof RegExp) assert.match(found[0], expected);
        else assert.equal(found[0], 'APP_SESSION_BINDING ' + expected);
    });

test('témoin sans défaut, et menu à plat quand le contrat tait les enfants', async () => {
    assert.deepEqual((await errors()).found, []);
    const { found } = await errors((f) => {
        dropField(f, f.protocol.menu.children_pointer.slice(1));
        delete f.protocol.menu.children_pointer;
    });
    assert.deepEqual(found, []);
});
