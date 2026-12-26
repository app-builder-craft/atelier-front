// Preuve NATIVE d'une page qui lit et qui écrit : une liste, une action qui
// prend l'identifiant de la ligne et fait relire la liste, un envoi de fichier.
// Deux produits fictifs ; tout passe par les commandes de publication, puis par
// les cibles scellées du socle, qui compilent la page et jouent ses specs.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
    planExternalActionRequest,
    publishExternalActionRequest,
} from './core/external-action-request.mjs';
import {
    planExternalListQuery,
    publishExternalListQuery,
} from './core/external-list-query.mjs';
import {
    planExternalPageComposition,
    publishExternalPageComposition,
} from './core/external-page-composition.mjs';
import {
    planExternalPagePlan,
    publishExternalPagePlan,
} from './core/external-page-plan.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { nullableLabel } from './test-support/external-query-page.mjs';
import { writeExternalQueryDefinition } from './test-support/external-session-fixture.mjs';
import { linkDependencies, nxTarget } from './test-support/native-product.mjs';
import { declareEntityGroup } from './test-support/session-client-fixture.mjs';
import {
    addEntityCommands,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import {
    addEntityFiles,
    entityFileDefinitions,
} from './test-support/session-file-fixture.mjs';

const CONTROLS = {
    string: 'text',
    uuid: 'text',
    integer: 'number',
    number: 'number',
    binary: 'file',
};

// La page de la liste gagne deux actions : « retirer » sur la ligne, « joindre »
// par des contrôles, fichier compris.
const withWrites = (domain) => (input) => {
    const { contract, design } = input;
    addEntityCommands(contract, domain);
    addEntityFiles(contract, domain);
    declareEntityGroup(input, domain, ['remove', 'attach']);
    nullableLabel(domain, 'Non renseigné')(input);
    const operation = (role) =>
        contract.operations.find(({ id }) => id === `${domain}-${role}`);
    const model = (id) => contract.models.find((entry) => entry.id === id);
    const page = design.pages.find(({ loads }) => loads.length > 0);
    const [load] = page.loads;
    const [target] = operation('remove').request.parameters;
    // La ligne porte l'identifiant que l'action attend.
    const key = model(`${domain}-item`).fields.find(
        ({ nullable }) => !nullable
    );
    key.type = structuredClone(target.type);
    delete key.constraints;
    const act = (id, role, input_bindings, more = {}) => ({
        id,
        kind: 'backend',
        label: id,
        description: 'Écriture fictive.',
        authorization: { mode: 'none' },
        available_in_state_ids: [load.success_state_id],
        operation_ref: {
            contract_id: contract.contract.id,
            operation_id: `${domain}-${role}`,
        },
        success_state_id: load.success_state_id,
        error_state_id: load.error_state_id,
        input_bindings,
        ...more,
    });
    const attach = operation('attach');
    const sent = [
        ...attach.request.parameters.map((entry) => ['path-parameter', entry]),
        ...model(attach.request.body.model_id)
            .fields.filter(({ required }) => required)
            .map((entry) => ['body-field', entry]),
    ].map(([target_kind, { name, type }]) => {
        const id = `saisie-${name.replaceAll('_', '-')}`;
        page.controls.push({
            id,
            kind: CONTROLS[type.name],
            label: id,
            description: 'Saisie fictive.',
            required: true,
        });
        return { control_id: id, target_kind, target_name: name };
    });
    page.actions.push(
        act(
            'retirer',
            'remove',
            [
                {
                    source_kind: 'data',
                    source_ref: 'catalogue-rows',
                    source_field: key.name,
                    target_kind: 'path-parameter',
                    target_name: target.name,
                },
            ],
            { invalidates_load_ids: [load.id] }
        ),
        act('joindre', 'attach', sent)
    );
    page.regions
        .find(({ role }) => role === 'main')
        .elements.push({
            id: 'ecritures',
            kind: 'form',
            accessible_name: 'Écritures',
            content: 'Écritures',
            control_ids: page.controls.map(({ id }) => id),
            action_ids: page.actions.map(({ id }) => id),
            data_binding_ids: [],
        });
};

const native = { run: () => undefined };
async function published(plan, publish, options) {
    const { plan_id } = await plan(options);
    await publish({ ...options, expectedPlanId: plan_id }, native);
}

for (const [profile, domain] of [
    ['angular-pwa', 'observatory'],
    ['react-spa', 'equipment-hire'],
])
    test(
        `page qui lit et qui écrit : cibles natives du socle (${profile})`,
        { timeout: 900_000 },
        async (t) => {
            const product = await sessionApp(
                t,
                domain,
                withWrites(domain),
                profile
            );
            await published(planExternalListQuery, publishExternalListQuery, {
                ...product.base,
                definitionPath: await writeExternalQueryDefinition(
                    product.root,
                    domain
                ),
            });
            const uri = `descriptions/session-${domain}/backend.json`;
            const document = await readFile(join(product.root, uri));
            const backend = {
                contract: JSON.parse(document),
                uri,
                sha256: sha256(document),
            };
            const { remove } = entityCommandDefinitions(backend, domain);
            remove.operations[0].execution.invalidation = {
                mode: 'caller-declared',
            };
            const { attach } = entityFileDefinitions(backend, domain);
            for (const [role, definition] of Object.entries({
                remove,
                attach,
            })) {
                const definitionPath = `descriptions/session-${domain}/actions/${role}.json`;
                const path = join(product.root, definitionPath);
                await mkdir(dirname(path), { recursive: true });
                await writeFile(path, JSON.stringify(definition));
                await published(
                    planExternalActionRequest,
                    publishExternalActionRequest,
                    { ...product.base, definitionPath }
                );
            }
            const { id: pageId } = product.input.design.pages.find(
                ({ loads }) => loads.length > 0
            );
            const options = { ...product.base, pageId };
            await published(
                planExternalPagePlan,
                publishExternalPagePlan,
                options
            );
            await published(
                planExternalPageComposition,
                publishExternalPageComposition,
                options
            );
            await linkDependencies(product.root);
            for (const target of ['typecheck', 'lint', 'test']) {
                const run = await nxTarget(
                    product.root,
                    `${options.appName}-socle`,
                    target
                );
                assert.equal(
                    run.code,
                    0,
                    `${target}\n${run.output.slice(-6000)}`
                );
            }
        }
    );
