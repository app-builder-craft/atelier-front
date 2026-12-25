// Lot 2, commit 7 (remise de l'étape C, L-7-6) : une action de page lie un
// paramètre de chemin ou de requête de sa commande depuis un CONTRÔLE, avec
// la même règle de type que le corps ; un en-tête reste refusé, nommé. Le
// plan négocie les capacités des commandes étendues, et la composition rend
// les fichiers nouveaux de la commande sous leurs rôles.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
    validatePageExecutionCapabilities,
    validatePageExecutionPlan,
} from './core/page-execution-plan.mjs';
import { computeAngularPageCompositionTarget } from './page-composition-targets.mjs';
import { ANGULAR_PAGE_COMPOSITION_CAPABILITIES } from './renderers/angular-page-composition-renderer.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import {
    entityPage,
    pageExecutionPlanSchema,
} from './test-support/entity-page.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';

test('L-7-6 : paramètres de chemin et de requête liés depuis des contrôles', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { compile, backend } = await entityPage(t, domain);
        const plan = compile();
        assert.deepEqual(
            validatePageExecutionPlan(plan, pageExecutionPlanSchema),
            []
        );
        assert.deepEqual(
            validatePageExecutionCapabilities(
                plan,
                ANGULAR_PAGE_COMPOSITION_CAPABILITIES
            ),
            []
        );
        for (const node of plan.command_nodes) {
            const role = node.id.replace('-item', '');
            const parameters = backend.contract.operations.find(
                (entry) => entry.id === `${domain}-${role}`
            ).request.parameters;
            assert.deepEqual(
                node.input_bindings.map((binding) => binding.target),
                parameters.map((parameter) => ({
                    kind: 'backend-parameter',
                    in: parameter.in,
                    name: parameter.name,
                }))
            );
            assert.deepEqual(
                node.input_bindings.map((binding) => binding.source.ref),
                parameters.map((parameter) =>
                    parameter.in === 'path' ? 'item' : 'reason'
                )
            );
            // Capacités exigées par une commande étendue, chacune parce
            // qu'elle sert ; jamais « corps absent » (l'entrée porte un
            // paramètre).
            for (const capability of [
                'action.parameters@1',
                'action.result.none@1',
                'action.typed-input@1',
            ])
                assert.ok(node.capabilities.includes(capability), capability);
            assert.equal(
                node.capabilities.includes('action.body.none@1'),
                false
            );
        }
        // Une cible sans la capacité refuse le plan, nommément.
        for (const capability of [
            'action.parameters@1',
            'action.result.none@1',
            'action.typed-input@1',
        ])
            assert.deepEqual(
                validatePageExecutionCapabilities(
                    plan,
                    ANGULAR_PAGE_COMPOSITION_CAPABILITIES.filter(
                        (value) => value !== capability
                    )
                ),
                [`missing target capability ${capability}`]
            );
    }
});

test('L-7-6 : liaisons de paramètres refusées et nommées', async (t) => {
    const cases = [
        [
            /cannot bind header parameter X-Trace: header parameters are not supported/,
            (page) => {
                page.actions[0].input_bindings.push({
                    control_id: 'item',
                    target_kind: 'header-parameter',
                    target_name: 'X-Trace',
                });
            },
        ],
        [
            /remove-item is missing required parameter path:/,
            (page) => {
                page.actions[0].input_bindings = [];
            },
        ],
        [
            /remove-item binds unknown parameter query:unknown/,
            (page) => {
                page.actions[0].input_bindings.push({
                    control_id: 'item',
                    target_kind: 'query-parameter',
                    target_name: 'unknown',
                });
            },
        ],
        [
            /remove-item duplicates parameter path:/,
            (page) => {
                page.actions[0].input_bindings.push(
                    structuredClone(page.actions[0].input_bindings[0])
                );
            },
        ],
        [
            /remove-item control item is incompatible with (uuid|integer) input/,
            (page) => {
                page.controls[0].kind = 'toggle';
            },
        ],
        [
            /remove-item required input \w+ needs a required control/,
            (page) => {
                page.controls[0].required = false;
            },
        ],
        [
            /remove-item references unknown control ghost/,
            (page) => {
                page.actions[0].input_bindings[0].control_id = 'ghost';
            },
        ],
    ];
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [expected, edit] of cases) {
            const { compile } = await entityPage(t, domain, edit);
            assert.throws(compile, expected, `${domain} : ${expected}`);
        }
});

test('L-7-6 : un corps à objet ou tableau requis ne se lie pas depuis un contrôle ; le résultat d’un 204 ne se montre pas', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backendContract = entityCommandContract(domain).contract;
        const backendModel = (operation) =>
            backendContract.models.find(
                (entry) => entry.id === operation.request.body.model_id
            );
        // « modifier » : paramètres et champs primitifs du corps liés depuis
        // des contrôles compatibles ; le premier champ REQUIS objet ou
        // tableau, lié depuis un texte, est refusé et nommé.
        const kinds = {
            string: 'text',
            uuid: 'text',
            integer: 'number',
            number: 'number',
            boolean: 'toggle',
            date: 'date',
            datetime: 'date',
        };
        const modify = await entityPage(
            t,
            domain,
            (page, { contractId, operation }) => {
                const target = operation('modify');
                const fields = backendModel(target).fields;
                const action = page.actions[1];
                action.operation_ref = {
                    contract_id: contractId,
                    operation_id: `${domain}-modify`,
                };
                action.input_bindings = [];
                const bind = (id, kind, required, target_kind, target_name) => {
                    page.controls.push({
                        id,
                        kind,
                        label: id,
                        description: 'Fixture input.',
                        required,
                    });
                    action.input_bindings.push({
                        control_id: id,
                        target_kind,
                        target_name,
                    });
                };
                for (const parameter of target.request.parameters)
                    bind(
                        `p-${parameter.name.replaceAll('_', '-')}`,
                        kinds[parameter.type.name],
                        parameter.required,
                        `${parameter.in}-parameter`,
                        parameter.name
                    );
                for (const field of fields) {
                    if (!field.required) continue;
                    const kind =
                        field.type.kind === 'primitive'
                            ? kinds[field.type.name]
                            : 'text';
                    bind(
                        `b-${field.name.replaceAll('_', '-')}`,
                        kind,
                        true,
                        'body-field',
                        field.name
                    );
                    if (field.type.kind !== 'primitive') break;
                }
            }
        );
        assert.throws(
            modify.compile,
            /archive-item control b-\S+ is incompatible with non-primitive input/
        );
        const shown = await entityPage(t, domain, (page, { contractId }) => {
            page.data_bindings = [
                {
                    id: 'removed',
                    operation_ref: {
                        contract_id: contractId,
                        operation_id: `${domain}-remove`,
                    },
                    response_status: 204,
                    model_id: `${domain}-entity`,
                    field_names: [],
                    visible_in_state_ids: [page.actions[0].success_state_id],
                },
            ];
            page.regions[0].elements[1].data_binding_ids = ['removed'];
        });
        assert.throws(
            shown.compile,
            /removed binds the result of a command without result/
        );
    }
});

test('composition : la commande étendue rendue sous ses rôles, à son chemin', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { data, artifacts, pageContract, compile } = await entityPage(
            t,
            domain
        );
        for (const artifact of [...Object.values(artifacts), pageContract]) {
            await mkdir(dirname(join(data.root, artifact.uri)), {
                recursive: true,
            });
            await writeFile(join(data.root, artifact.uri), artifact.document);
        }
        const result = await computeAngularPageCompositionTarget({
            plan: compile(),
            artifactRoot: data.root,
            hostBindings: data.hostBindings,
        });
        for (const role of ['remove', 'archive']) {
            const id = `${domain}-${role}`;
            const files = Object.keys(result.angular.files).filter((path) =>
                path.includes(`/${role}-item/`)
            );
            assert.ok(
                files.some((path) => path.endsWith(`/${id}.request.ts`)),
                `${domain} ${role} : ${files.join(' ')}`
            );
        }
    }
});
