// Une action de ligne ou de fiche tire son identifiant de la donnée affichée ou
// de l'adresse : aucun contrôle fictif n'est à déclarer.
import assert from 'node:assert/strict';
import test from 'node:test';

import { actionSourceError } from './core/action-input-source.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { designErrors } from './test-support/design-errors.mjs';
import { entityPage } from './test-support/entity-page.mjs';
import { nullableLabel } from './test-support/external-query-page.mjs';

const primitive = (name) => ({ kind: 'primitive', name });
const field = (name, type, change = {}) => ({
    name,
    type,
    required: true,
    nullable: false,
    ...change,
});
const page = {
    id: 'liste',
    parameters: [{ name: 'numero', type: 'integer' }],
    data_bindings: [{ id: 'lignes', model_id: 'ligne' }],
};
const models = {
    ligne: {
        fields: [
            field('numero', primitive('integer')),
            field('note', primitive('string'), { nullable: true }),
            field('auteur', { kind: 'model', model_id: 'personne' }),
        ],
    },
};
const judge = (binding, target) =>
    actionSourceError(
        { target_kind: 'path-parameter', target_name: 'id', ...binding },
        page,
        { required: true, type: primitive('string'), ...target },
        (id) => models[id]
    );
const row = (source_field, source_ref = 'lignes') => ({
    source_kind: 'data',
    source_ref,
    source_field,
});
const route = (source_ref) => ({ source_kind: 'route', source_ref });

test('la valeur vient de la ligne ou de l’adresse, au bon type et toujours présente', () => {
    assert.equal(judge(row('numero')), undefined);
    assert.equal(
        judge(row('numero'), { type: primitive('integer') }),
        undefined
    );
    assert.equal(judge(route('numero')), undefined);
    assert.equal(judge(row('note'), { required: false }), undefined);
    for (const [binding, target, reason] of [
        [row('note'), {}, /note may be absent/],
        [row('auteur'), {}, /no simple field auteur/],
        [row('absent'), {}, /no simple field absent/],
        [row('numero', 'autres'), {}, /has no data autres/],
        [route('autre'), {}, /declares no parameter autre/],
        [
            row('numero'),
            { type: primitive('uuid') },
            /integer does not fit uuid/,
        ],
        [
            row('numero'),
            { type: { kind: 'array', items: primitive('string') } },
            /does not fit array/,
        ],
    ])
        assert.match(judge(binding, target), reason);
});

test('conception et plan : une action de ligne se lie sans contrôle', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { compile } = await entityPage(
            t,
            domain,
            (entry, { pathParameter }) => {
                entry.parameters = [
                    { name: 'cible', type: pathParameter.type.name },
                ];
                for (const action of entry.actions) {
                    const [first] = action.input_bindings;
                    delete first.control_id;
                    Object.assign(first, route('cible'));
                }
                entry.controls = entry.controls.filter(
                    ({ id }) => id !== 'item'
                );
            }
        );
        const plan = compile();
        for (const node of plan.command_nodes)
            assert.deepEqual(node.input_bindings[0].source, {
                kind: 'route',
                ref: 'cible',
            });
    }
});

test('conception : la liaison à une ligne est jugée avec le contrat', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        // La page de la liste gagne une action, nourrie par la ligne choisie.
        const errors = async (source) =>
            (
                await designErrors(t, domain, (input) => {
                    nullableLabel(domain, 'Non renseigné')(input);
                    const { pages } = input.design;
                    const { fields } = input.contract.models.find(
                        ({ id }) => id === `${domain}-item`
                    );
                    const binding = source(fields);
                    const action = structuredClone(
                        pages
                            .flatMap(({ actions }) => actions)
                            .find(({ input_bindings: [first] = [] }) => first)
                    );
                    const [{ target_kind, target_name }] =
                        action.input_bindings;
                    action.input_bindings = [
                        { ...binding, target_kind, target_name },
                    ];
                    pages
                        .find(({ data_bindings }) =>
                            data_bindings.some(
                                ({ id }) => id === 'catalogue-rows'
                            )
                        )
                        .actions.push(action);
                })
            ).filter((error) => /input_bindings\[|must|oneOf/.test(error));
        const line = (choose) => (fields) =>
            row(fields.find(choose).name, 'catalogue-rows');
        assert.deepEqual(
            await errors(
                line(({ required, nullable }) => required && !nullable)
            ),
            [],
            domain
        );
        for (const [source, reason] of [
            [() => row('absent', 'catalogue-rows'), /no simple field absent/],
            [line(({ nullable }) => nullable), /may be absent/],
            [() => route('autre'), /declares no parameter autre/],
        ]) {
            const [found, ...others] = await errors(source);
            assert.deepEqual(others, []);
            assert.match(found, /: ACTION_INPUT_SOURCE: /);
            assert.match(found, reason);
        }
    }
});
