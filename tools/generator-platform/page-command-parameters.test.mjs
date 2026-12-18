import { resolvePageReference } from './core/page-session-reference.mjs';
// Lot 2, commit 7 (remise de l'étape C, L-7-6) : une action de page lie un
// paramètre de chemin ou de requête de sa commande depuis un CONTRÔLE, avec
// la même règle de type que le corps ; un en-tête reste refusé, nommé. Le
// plan négocie les capacités des commandes étendues, et la composition rend
// les fichiers nouveaux de la commande sous leurs rôles.
import assert from 'node:assert/strict';
import { readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import {
    compilePageExecutionPlan,
    validatePageExecutionCapabilities,
    validatePageExecutionPlan,
} from './core/page-execution-plan.mjs';
import { computeAngularPageCompositionTarget } from './page-composition-targets.mjs';
import { ANGULAR_PAGE_COMPOSITION_CAPABILITIES } from './renderers/angular-page-composition-renderer.mjs';
import { pageContract as nativePageContract } from './renderers/angular-pwa-shell-renderer.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
    sessionArtifact,
} from './test-support/application-session-fixture.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { bytesOf, digest } from './test-support/session-fixture-contract.mjs';

const schema = async (name) =>
    JSON.parse(
        await readFile(
            new URL(`./schemas/${name}.schema.json`, import.meta.url),
            'utf8'
        )
    );
const applicationDesignSchema = await schema('application-design');
const pageExecutionPlanSchema = await schema('page-execution-plan');

// Page « dashboard » de la fixture de session (aucune étape de session ne la
// produit), dont les actions deviennent « supprimer » et « archiver »
// l'entité désignée par un contrôle, sur le modèle de l'action de la page
// « agree ». `edit(page, names)` change la page avant son contrat.
async function entityPage(t, domain, edit) {
    const data = await createApplicationSessionFixture({ domain });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const backend = entityCommandContract(
        domain,
        data.design.backend_contracts[0].snapshot_uri
    );
    const definitions = entityCommandDefinitions(backend, domain);
    const artifacts = {};
    for (const role of COMMAND_ROLES) {
        const model = compileActionRequestV2ExecutionModel({
            definition: definitions[role],
            backendContractDocument: backend.document,
            backendContractUri: backend.uri,
        });
        artifacts[role] = sessionArtifact(
            `generated/${model.actions[0].id}.action.json`,
            model
        );
    }
    const design = structuredClone(data.design);
    design.backend_contracts[0].sha256 = backend.sha256;
    const page = structuredClone(
        design.pages.find((entry) => entry.path === '/dashboard')
    );
    const [template] = design.pages.find(
        (entry) => entry.path === '/agree'
    ).actions;
    const contractId = template.operation_ref.contract_id;
    const operation = (role) =>
        backend.contract.operations.find(
            (entry) => entry.id === `${domain}-${role}`
        );
    const [pathParameter] = operation('remove').request.parameters;
    const query = operation('archive').request.parameters[1];
    page.controls = [
        {
            id: 'item',
            kind: pathParameter.type.name === 'uuid' ? 'text' : 'number',
            label: 'Item',
            description: 'Fixture input.',
            required: true,
        },
        ...(query
            ? [
                  {
                      id: 'reason',
                      kind: 'text',
                      label: 'Reason',
                      description: 'Fixture input.',
                      required: false,
                  },
              ]
            : []),
    ];
    page.actions = ['remove', 'archive'].map((role) => ({
        ...structuredClone(template),
        id: `${role}-item`,
        operation_ref: {
            contract_id: contractId,
            operation_id: `${domain}-${role}`,
        },
        input_bindings: [
            {
                control_id: 'item',
                target_kind: 'path-parameter',
                target_name: pathParameter.name,
            },
            ...(role === 'archive' && query
                ? [
                      {
                          control_id: 'reason',
                          target_kind: 'query-parameter',
                          target_name: query.name,
                      },
                  ]
                : []),
        ],
    }));
    page.regions[0].elements = [
        page.regions[0].elements[0],
        {
            id: 'form',
            kind: 'form',
            accessible_name: 'Fixture controls',
            content: 'Declared controls',
            control_ids: page.controls.map((control) => control.id),
            action_ids: page.actions.map((action) => action.id),
            data_binding_ids: [],
        },
    ];
    edit?.(page, { pathParameter, query, contractId, operation });
    page.regions[0].elements[1].control_ids = page.controls.map(
        (control) => control.id
    );
    design.pages[design.pages.findIndex((entry) => entry.id === page.id)] =
        page;
    const pageContract = sessionArtifact(
        `pages/${page.id}.json`,
        nativePageContract(
            design,
            design.experiences[0],
            page,
            `design/${domain}.json`,
            digest(bytesOf(design))
        )
    );
    await writeFile(join(data.root, `design/${domain}.json`), bytesOf(design));
    const sessionResolution = await resolvePageReference(
        pageContract.document,
        async () => bytesOf(design)
    );
    const compile = () =>
        compilePageExecutionPlan({
            pageContract,
            sessionResolution,
            actionRequestModels: Object.values(artifacts),
            listQueryModels: [],
            applicationDesignSchema,
            pageExecutionPlanSchema,
        });
    return { data, backend, artifacts, page, pageContract, compile };
}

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
