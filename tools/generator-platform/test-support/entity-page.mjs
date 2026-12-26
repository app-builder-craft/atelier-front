// Page fictive dont les actions sont des commandes sur une entité existante,
// et son plan. `edit(page, noms)` change la page avant son contrat ; `more`
// donne des définitions de commande en plus, par rôle.
import { rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { compileActionRequestV2ExecutionModel } from '../core/action-request-v2-compiler.mjs';
import { compilePageExecutionPlan } from '../core/page-execution-plan.mjs';
import { resolvePageReference } from '../core/page-session-reference.mjs';
import { pageContract as nativePageContract } from '../renderers/angular-pwa-shell-renderer.mjs';
import {
    createApplicationSessionFixture,
    sessionArtifact,
} from './application-session-fixture.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
} from './session-command-fixture.mjs';
import { bytesOf, digest } from './session-fixture-contract.mjs';

const schema = async (name) =>
    JSON.parse(
        await readFile(
            new URL(`../schemas/${name}.schema.json`, import.meta.url),
            'utf8'
        )
    );
const applicationDesignSchema = await schema('application-design');
export const pageExecutionPlanSchema = await schema('page-execution-plan');

// Page « dashboard » de la fixture de session (aucune étape de session ne la
// produit), dont les actions deviennent « supprimer » et « archiver »
// l'entité désignée par un contrôle, sur le modèle de l'action de la page
// « agree ». `edit(page, names)` change la page avant son contrat.
export async function entityPage(t, domain, edit, more = () => ({})) {
    const data = await createApplicationSessionFixture({ domain });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const backend = entityCommandContract(
        domain,
        data.design.backend_contracts[0].snapshot_uri
    );
    const definitions = {
        ...entityCommandDefinitions(backend, domain),
        ...more(backend, domain),
    };
    const artifacts = {};
    for (const role of [
        ...COMMAND_ROLES,
        ...Object.keys(more(backend, domain)),
    ]) {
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
