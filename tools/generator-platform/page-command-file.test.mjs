// Une écriture dont le corps porte un fichier se met sur une page : un contrôle
// « fichier » la lie, sa spec reçoit un fichier d'exemple, et un champ
// facultatif que la page ne propose pas est laissé de côté.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
    compileActionRequestV2ExecutionModel,
    validateActionRequestV2ExecutionModel,
} from './core/action-request-v2-compiler.mjs';
import {
    sampleCommandInput,
    sampleSource,
} from './renderers/angular-page-composition-api.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { entityPage } from './test-support/entity-page.mjs';
import {
    fakeSocle,
    json,
    empty,
    loadReactCommand,
    uploadModel,
} from './test-support/react-command-modules.mjs';
import { loadRenderedCommand } from './test-support/rendered-command-modules.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import { entityFileDefinitions } from './test-support/session-file-fixture.mjs';

const holdsFile = ({ type }) =>
    type.name === 'binary' || type.items?.name === 'binary';
const files = (model) =>
    model.actions[0].port.input.fields.filter(
        ({ type }) => type.name === 'binary'
    );

test('fichier : l’exemple d’une commande est admis par son validateur, et s’écrit en source', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = uploadModel(domain);
        const sample = sampleCommandInput(model);
        const [file] = files(model);
        assert.ok(sample[file.name] instanceof Blob, domain);
        const { min_length: min = 1 } = file.constraints ?? {};
        assert.equal(sample[file.name].size, Math.max(1, min));
        const { base, validation, request } = await loadRenderedCommand(
            t,
            model
        );
        const input = validation[`validate${base}Input`](sample);
        const body = request[`build${base}Body`](input);
        const wire = model.actions[0].request_model.fields.find(
            ({ source_field }) => source_field === file.name
        ).name;
        assert.ok(body.get(wire) instanceof Blob);
        // La même entrée, écrite dans une spec générée.
        const written = new Function(`return ${sampleSource(sample)};`)();
        assert.equal(written[file.name].size, sample[file.name].size);
        assert.deepEqual(
            { ...written, [file.name]: null },
            { ...sample, [file.name]: null }
        );
    }
    assert.equal(sampleSource({ a: ['x', null, 2] }), '{"a":["x",null,2]}');
});

// Page dont la première action envoie un fichier lié à un contrôle `kind`.
const upload = (t, domain, kind) =>
    entityPage(
        t,
        domain,
        (page, { contractId, operation }) => {
            const target = operation('attach');
            const backend = entityCommandContract(domain).contract;
            const body = backend.models.find(
                ({ id }) => id === target.request.body.model_id
            );
            const kinds = {
                string: 'text',
                uuid: 'text',
                integer: 'number',
                number: 'number',
                binary: kind,
            };
            const [action] = page.actions;
            action.operation_ref.operation_id = `${domain}-attach`;
            action.operation_ref.contract_id = contractId;
            action.input_bindings = [
                ...target.request.parameters.map((entry) => [
                    'path-parameter',
                    entry,
                ]),
                ...body.fields
                    .filter(({ required }) => required)
                    .map((entry) => ['body-field', entry]),
            ].map(([target_kind, entry]) => {
                const id = `c-${entry.name.replaceAll('_', '-')}`;
                page.controls.push({
                    id,
                    kind: kinds[entry.type.name],
                    label: id,
                    description: 'Fixture input.',
                    required: true,
                });
                return { control_id: id, target_kind, target_name: entry.name };
            });
        },
        (backend) => ({ attach: entityFileDefinitions(backend, domain).attach })
    );

test('fichier : un contrôle « fichier » ou « photo » lie un champ binaire, un texte non', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        for (const kind of ['file', 'photo']) {
            const plan = (await upload(t, domain, kind)).compile();
            const { input_bindings } = plan.command_nodes.find(
                ({ operation_ref: { operation_id } }) =>
                    operation_id === `${domain}-attach`
            );
            assert.ok(input_bindings.some(holdsFile), `${domain} ${kind}`);
        }
        const text = await upload(t, domain, 'text');
        assert.throws(text.compile, /is incompatible with binary input/);
    }
});

test('un champ facultatif que la page ne propose pas est laissé de côté', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        // Le fichier devient facultatif : le corps peut partir sans lui.
        const backend = entityCommandContract(domain, undefined, (contract) => {
            const { request } = contract.operations.find(
                ({ id }) => id === `${domain}-attach`
            );
            for (const field of contract.models.find(
                ({ id }) => id === request.body.model_id
            ).fields)
                if (holdsFile(field)) field.required = false;
        });
        const compile = (keep) => {
            const definition = entityFileDefinitions(backend, domain).attach;
            const { input } = definition.operations[0];
            input.fields = input.fields.filter(keep);
            return compileActionRequestV2ExecutionModel({
                definition,
                backendContractDocument: backend.document,
                backendContractUri: backend.uri,
            });
        };
        const required = ({ validations }) =>
            validations.some(({ kind }) => kind === 'required');
        const model = compile(required);
        assert.deepEqual(validateActionRequestV2ExecutionModel(model), []);
        const { request_model, transport } = model.actions[0];
        assert.ok(
            request_model.fields.every(({ required: r }) => r),
            domain
        );
        assert.equal(transport.request_media_type, 'multipart/form-data');
        const sample = sampleCommandInput(model);
        for (const load of [loadRenderedCommand, loadReactCommand]) {
            const { Source, request, base } = await load(t, model);
            let body;
            if (Source) {
                const socle = fakeSocle(() =>
                    transport.response_media_type
                        ? json({}, transport.success_response_status)
                        : empty(transport.success_response_status)
                );
                await new Source(socle.socle).submit(sample).catch(() => null);
                body = socle.calls[0].init.body;
            } else body = request[`build${base}Body`](sample);
            assert.ok(body instanceof FormData);
            assert.deepEqual(
                [...body.keys()].sort(),
                request_model.fields.map(({ name }) => name).sort(),
                domain
            );
        }
        // Un champ exigé par le contrat ne se laisse jamais de côté.
        const [first] = request_model.fields;
        assert.throws(
            () => compile((entry) => entry.body_field !== first.name),
            new RegExp(`body field ${first.name} requires exactly one binding`)
        );
    }
});
