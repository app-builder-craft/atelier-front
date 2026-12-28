// Preuve NATIVE de deux pages qui lisent et qui écrivent : une liste, dont une
// action prend l'identifiant de la ligne et fait relire la liste ; une fiche
// ouverte par son adresse, qui lit aussi une liste de choix, et dont une action
// envoie un fichier et relit la fiche.
// Deux produits fictifs ; tout passe par les commandes de publication, puis par
// les cibles scellées du socle, qui compilent la page et jouent ses specs.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { validDocument } from './fixtures/openapi-test-document.mjs';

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
import { declaration } from './test-support/session-fixture-contract.mjs';
import { sampleResponse } from './core/list-query-conformance.mjs';
import {
    sessionIndexPath,
    queryExecutionModelPath,
    queryOutputRoot,
    actionOutputRoot,
} from './core/external-publication-paths.mjs';
import { pascalCase } from './renderers/shared.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { nullableLabel } from './test-support/external-query-page.mjs';
import {
    addDetailPage,
    detailPageId,
} from './test-support/session-detail-page.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';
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

// Un choix facultatif référencé, lu depuis un véritable formulaire OpenAPI.
const document = validDocument();
document.components.schemas.Size = {
    type: 'string',
    description: 'Size',
    enum: ['small', 'large'],
};
document.components.schemas.CreateReport.properties.size = {
    anyOf: [{ $ref: '#/components/schemas/Size' }, { type: 'null' }],
};
const uploadSize = compileOpenApiBackendContract({
    document,
    snapshotUri: 'contracts/form.openapi.json',
    snapshotSha256: sha256(JSON.stringify(document)),
    backendContractSchema: JSON.parse(
        await readFile(
            new URL('./schemas/backend-contract.schema.json', import.meta.url)
        )
    ),
})
    .models.find((model) => model.id === 'create-report')
    .fields.find((field) => field.name === 'size');

const CONTROLS = {
    string: 'text',
    uuid: 'text',
    integer: 'number',
    number: 'number',
    binary: 'file',
};

// Une écriture ajoutée à une page, et l'élément qui la montre. Elle fait relire
// la lecture de la page.
function addWrite(page, contract, domain, role, input_bindings) {
    const [load] = page.loads;
    const id = `ecrire-${role}`;
    page.actions.push({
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
        invalidates_load_ids: [load.id],
    });
    page.regions
        .find(({ role: place }) => place === 'main')
        .elements.push({
            id: `zone-${role}`,
            kind: 'form',
            accessible_name: 'Écriture',
            content: 'Écriture',
            control_ids: page.controls.map((control) => control.id),
            action_ids: [id],
            data_binding_ids: [],
        });
}

const withWrites = (domain) => (input) => {
    const { contract, design } = input;
    addDetailPage(input, domain);
    addEntityCommands(contract, domain);
    addEntityFiles(contract, domain);
    declareEntityGroup(input, domain, ['remove', 'attach']);
    nullableLabel(domain, 'Non renseigné')(input);
    const operation = (role) =>
        contract.operations.find(({ id }) => id === `${domain}-${role}`);
    const model = (id) => contract.models.find((entry) => entry.id === id);

    // La page ne lie ni la date ni la mesure facultatives du catalogue.
    for (const name of ['datetime', 'number']) {
        operation('catalogue').request.parameters.push({
            name,
            in: 'query',
            description: 'Unused filter.',
            required: false,
            type: { kind: 'primitive', name },
            evidence: operation('catalogue').evidence,
        });
    }

    // Le catalogue est accessible par le menu seul, puis donne accès à la fiche.
    const home = design.pages.find(({ path }) => path === '/dashboard');
    home.actions = home.actions.filter(({ id }) => id !== 'open-catalogue');
    for (const element of home.regions[0].elements)
        element.action_ids = element.action_ids.filter(
            (id) => id !== 'open-catalogue'
        );

    const sheet = model(operation('inspect').responses[0].body.model_id);
    for (const name of ['tags', 'aliases', 'channels']) {
        sheet.fields.push({
            name,
            description: 'Text list.',
            required: true,
            nullable: false,
            evidence: sheet.evidence,
            type: {
                kind: 'array',
                items: { kind: 'primitive', name: 'string' },
                ...(name === 'aliases' ? {} : { items_nullable: true }),
            },
            ...(name === 'channels' ? { allowed_values: ['A', 'B'] } : {}),
        });
    }

    design.experiences[0].session.menu.actions_pointer = '/verbs';
    const leaf = model(domain + '-leaf');
    leaf.fields.push({
        ...leaf.fields[0],
        name: 'verbs',
        required: false,
        type: { kind: 'array', items: { kind: 'primitive', name: 'string' } },
    });
    const note = structuredClone(operation('modify').request.body);
    note.required = false;
    const fields = model(note.model_id).fields;
    const comment = {
        ...fields[0],
        name: 'note',
        type: { kind: 'primitive', name: 'string' },
        constraints: { max_length: 8, pattern: '^x$' },
        required: false,
    };
    const labels = {
        ...comment,
        name: 'labels',
        type: { kind: 'array', items: { kind: 'primitive', name: 'string' } },
        allowed_values: ['A', 'B'],
        constraints: { max_items: 3 },
    };
    model(note.model_id).fields = [comment, labels];
    operation('remove').request.body = note;

    // Sur la liste : la ligne porte l'identifiant que l'action attend.
    const [target] = operation('remove').request.parameters;
    const key = model(`${domain}-item`).fields.find(
        ({ nullable }) => !nullable
    );
    key.type = structuredClone(target.type);
    delete key.constraints;
    const list = design.pages.find(({ loads }) => loads.length > 0);
    addWrite(list, contract, domain, 'remove', [
        {
            source_kind: 'data',
            source_ref: 'catalogue-rows',
            source_field: key.name,
            target_kind: 'path-parameter',
            target_name: target.name,
        },
    ]);

    list.actions.find(({ id }) => id === 'ecrire-remove').authorization = {
        mode: 'required',
        permissions: ['/catalogue#remove'],
        denied_behavior: 'hide',
        evidence: structuredClone(list.evidence),
    };

    // Sur la fiche : l'adresse donne l'identifiant, la personne saisit le reste.
    const detail = design.pages.find(({ id }) => id === detailPageId(domain));
    // Deux lectures à l'ouverture : la fiche, et la liste où l'on choisit.
    const [record] = detail.loads;
    detail.loads.push({
        ...structuredClone(list.loads[0]),
        id: 'choix',
        loading_state_id: record.loading_state_id,
        success_state_id: record.success_state_id,
        empty_state_id: record.empty_state_id,
        error_state_id: record.error_state_id,
    });
    const rows = list.data_bindings.find(({ id }) => id === 'catalogue-rows');
    detail.data_bindings.push({
        ...structuredClone(rows),
        id: 'choix-lignes',
        visible_in_state_ids: [record.success_state_id],
    });
    detail.regions[0].elements
        .find(({ id }) => id === 'detail-fields')
        .data_binding_ids.push('choix-lignes');
    const { request } = operation('attach');
    const form = model(request.body.model_id);
    form.fields.push({ ...uploadSize, evidence: form.evidence });
    const typed = form.fields
        .filter(({ required }) => required)
        .map(({ name, type }) => {
            const id = `saisie-${name.replaceAll('_', '-')}`;
            detail.controls.push({
                id,
                kind: CONTROLS[type.name],
                label: id,
                description: 'Saisie fictive.',
                required: true,
            });
            return {
                control_id: id,
                target_kind: 'body-field',
                target_name: name,
            };
        });
    addWrite(detail, contract, domain, 'attach', [
        ...request.parameters.map(({ name }) => ({
            source_kind: 'route',
            source_ref: detail.parameters[0].name,
            target_kind: 'path-parameter',
            target_name: name,
        })),
        ...typed,
    ]);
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
        `pages qui lisent et qui écrivent : cibles natives du socle (${profile})`,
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
            const publishFrom = async (name, definition, plan, publish) => {
                const definitionPath = `descriptions/session-${domain}/${name}.json`;
                const path = join(product.root, definitionPath);
                await mkdir(dirname(path), { recursive: true });
                await writeFile(path, JSON.stringify(definition));
                await published(plan, publish, {
                    ...product.base,
                    definitionPath,
                });
            };
            await publishFrom(
                'queries/inspect',
                entityReadDefinitions(backend, domain).inspect,
                planExternalListQuery,
                publishExternalListQuery
            );
            const { remove } = entityCommandDefinitions(backend, domain);
            const { attach } = entityFileDefinitions(backend, domain);
            for (const [role, definition] of Object.entries({
                remove,
                attach,
            })) {
                definition.operations[0].execution.invalidation = {
                    mode: 'caller-declared',
                };
                await publishFrom(
                    `actions/${role}`,
                    definition,
                    planExternalActionRequest,
                    publishExternalActionRequest
                );
            }
            for (const { id: pageId } of product.input.design.pages.filter(
                ({ loads }) => loads.length > 0
            )) {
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
            }
            const app = product.shell.appName;
            const { names: n } = declaration(domain);
            const candidate = {
                [n.token]: { [n.secret]: 'synthetic' },
                [n.subject]: {
                    [n.privacy]: { [n.accepted]: 'ok' },
                    [n.rotate]: false,
                    [n.paths]: ['/catalogue', '/restricted'],
                    [n.permissions]: ['other', '/restricted#remove'],
                    [n.menu]: [
                        {
                            [n.label]: 'Group',
                            [n.path]: null,
                            [n.children]: [
                                {
                                    [n.label]: 'Catalogue',
                                    [n.path]: '/catalogue',
                                    verbs: ['remove'],
                                },
                                {
                                    [n.label]: 'Other',
                                    [n.path]: '/restricted',
                                    verbs: [null, 'remove'],
                                },
                            ],
                        },
                    ],
                },
            };
            await writeFile(
                join(
                    product.root,
                    dirname(sessionIndexPath(app)),
                    'menu-actions.spec.ts'
                ),
                `
import {expect,it} from 'vitest';
import {projectSession} from './session.projection';
import {SESSION_CONFIGURATION} from './session.store';

it('garde les permissions simples et réserve chemin#action au menu', () => {
    const candidate = ${JSON.stringify(candidate)};
    expect(projectSession(candidate, SESSION_CONFIGURATION).permissions).toEqual(['other','/catalogue#remove']);
});
`
            );
            const inspect = domain + '-inspect';
            const [query] = JSON.parse(
                await readFile(
                    join(product.root, queryExecutionModelPath(app, inspect))
                )
            ).queries;
            const payload = sampleResponse(query);
            const envelope = query.transport.envelope;
            const row =
                envelope.kind === 'object'
                    ? 'payload.' + envelope.data_field
                    : 'payload';
            await writeFile(
                join(
                    product.root,
                    queryOutputRoot(app, inspect),
                    'src/texts.spec.ts'
                ),
                `
import {expect,expectTypeOf,it} from 'vitest';
import {decode${pascalCase(inspect)}Response as decode} from './${inspect}.decoder';

it('distingue les éléments nuls, libres et énumérés', () => {
    const payload = ${JSON.stringify(payload)};
    const row = ${row};
    Object.assign(row, { tags:['libre',null], aliases:[''], channels:[null,'A'] });
    const record = decode(payload);
    expectTypeOf(record.tagsRead).toEqualTypeOf<readonly (string|null)[]>();
    expectTypeOf(record.aliasesRead).toEqualTypeOf<readonly string[]>();
    expect(record.tagsRead).toEqual(['libre',null]);
    expect(record.channelsRead).toEqual([null,'A']);
    for (const [name, value] of Object.entries({tags:[1], aliases:[null], channels:['C']})) {
        const before = {...row};
        Object.assign(row,{[name]:value});
        expect(() => decode(payload)).toThrow();
        Object.assign(row,before);
    }
});
`
            );
            const id = domain + '-remove';
            const base = pascalCase(id);
            const key =
                domain === 'observatory'
                    ? { instrumentId: '00000000-0000-4000-8000-000000000000' }
                    : { rentalRef: 1 };
            await writeFile(
                join(
                    product.root,
                    actionOutputRoot(product.shell.appName, id),
                    'src/optional.spec.ts'
                ),
                `
import { expect, it } from 'vitest';
import { validate${base}Input as validate } from './validation';
import { build${base}Body as body } from './${id}.request';

it('omet le corps absent et valide la note fournie', () => {
    const key = ${JSON.stringify(key)};
    expect(body(validate(key))).toBeUndefined();
    expect(body(validate({ ...key, noteValue: '' }))).toEqual({note:''});
    expect(body(validate({ ...key, noteValue: 'test' }))).toEqual({note:'test'});
    expect(() => validate({ ...key, noteValue: '123456789' })).toThrow();
    expect(body(validate({ ...key, labelsValue: ['A','B'] }))).toEqual({labels:['A','B']});
    expect(() => validate({ ...key, labelsValue: ['A','C'] })).toThrow();
});
`
            );
            const upload = domain + '-attach';
            const required =
                domain === 'observatory'
                    ? 'frameValue: file, exposureValue: 2'
                    : "scanValue: file, kindValue: 'contract', pagesValue: 2";
            await writeFile(
                join(
                    product.root,
                    actionOutputRoot(app, upload),
                    'src/choice.spec.ts'
                ),
                `
import { expect, it } from 'vitest';
import { validate${pascalCase(upload)}Input as validate } from './validation';
import { build${pascalCase(upload)}Body as body } from './${upload}.request';

it('transmet le choix référencé ou omet le champ facultatif', () => {
    const file = new File(['bytes'], 'photo.png');
    const input = { ...${JSON.stringify(key)}, ${required} };
    expect(body(validate(input)).has('size')).toBe(false);
    expect(body(validate({ ...input, sizeValue: 'small' })).get('size')).toBe('small');
    expect(() => validate({ ...input, sizeValue: 'other' })).toThrow();
    expect(() => validate({ ...input, sizeValue: null })).toThrow();
});
`
            );
            await linkDependencies(product.root);
            for (const target of ['typecheck', 'lint', 'test']) {
                const run = await nxTarget(
                    product.root,
                    `${product.shell.appName}-socle`,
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
