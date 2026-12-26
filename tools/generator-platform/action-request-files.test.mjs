// Lot 2, commit 9 (conception v1 § 4.4 point 5, § 12.14 ligne 5 ; remise de
// l'étape C, L-9-1 et L-9-2) : formes de FICHIERS du contrat et ENVOI
// `multipart/form-data` par une commande étendue. Règles du contrat (refus
// nommés `CONTRACT_MULTIPART`, `CONTRACT_BINARY_IN_JSON`), résolution et
// validation de la commande (`AR_GRAPH_BODY`), et comportement du
// TypeScript rendu (corps `FormData`, validation du `Blob`) sous Node. La
// source Angular est éprouvée par la spec de pile `entity-files.spec.ts`.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { validateBackendContract } from './core/backend-contract.mjs';
import {
    compileActionRequestV2ExecutionModel,
    validateActionRequestV2ExecutionModel,
} from './core/action-request-v2-compiler.mjs';
import { loadRenderedCommand } from './test-support/rendered-command-modules.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import {
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';
import { entityFileDefinitions } from './test-support/session-file-fixture.mjs';
import { loadJson } from './validate-ir.mjs';

const SCHEMA = await loadJson(
    new URL('./schemas/backend-contract.schema.json', import.meta.url)
);
const primitive = (name) => ({ kind: 'primitive', name });

// Contrat étendu d'un domaine, retouché par `edit`, et ses octets.
function backendOf(domain, edit = undefined) {
    const { contract, uri } = entityCommandContract(domain);
    edit?.(contract, domain);
    const document = bytesOf(contract);
    return {
        contract,
        document,
        uri,
        sha256: createHash('sha256').update(document).digest('hex'),
    };
}
const model = (contract, id) =>
    contract.models.find((entry) => entry.id === id);
const operation = (contract, domain, role) =>
    contract.operations.find((entry) => entry.id === `${domain}-${role}`);
// Refus NOMMÉ de la définition (et non d'un modèle compilé invalide).
const refusedBy = (code) => (error) =>
    error?.message?.endsWith(`invalid definition\n${code}`);
const uploadModel = (contract, domain) =>
    model(
        contract,
        operation(contract, domain, 'attach').request.body.model_id
    );

function compileUpload(backend, domain, edit = undefined) {
    const definition = entityFileDefinitions(backend, domain).attach;
    edit?.(definition.operations[0]);
    return compileActionRequestV2ExecutionModel({
        definition,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
    });
}

test('L-9-1 : les contrats de fichiers des deux domaines sont admis', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS)
        assert.deepEqual(
            validateBackendContract(backendOf(domain).contract, SCHEMA),
            [],
            domain
        );
});

test('L-9-1 : un multipart mal formé est refusé, nommé (CONTRACT_MULTIPART)', () => {
    const cases = [
        [
            'déclaré avec un autre type',
            (contract, domain) =>
                operation(
                    contract,
                    domain,
                    'attach'
                ).request.body.media_types.push('application/json'),
            /media_types: CONTRACT_MULTIPART: multipart\/form-data is declared alone/,
        ],
        [
            'champ objet imbriqué',
            (contract, domain) => {
                uploadModel(contract, domain).fields[1].type = {
                    kind: 'model',
                    model_id: `${domain}-entity`,
                };
            },
            /CONTRACT_MULTIPART: a multipart body is a closed object of primitive or primitive-array fields/,
        ],
        [
            'clés libres',
            (contract, domain) => {
                uploadModel(contract, domain).additional_properties =
                    primitive('string');
            },
            /CONTRACT_MULTIPART: a multipart body is a closed object/,
        ],
        [
            'sans champ fichier',
            (contract, domain) => {
                const fields = uploadModel(contract, domain).fields;
                for (const field of fields)
                    if (field.type.kind === 'array')
                        field.type = {
                            kind: 'array',
                            items: primitive('string'),
                        };
                    else if (field.type.name === 'binary') {
                        field.type = primitive('string');
                        delete field.constraints;
                    }
            },
            /CONTRACT_MULTIPART: a multipart body carries at least one binary field/,
        ],
        [
            'tableau de modèles',
            (contract, domain) => {
                uploadModel(contract, domain).fields[1].type = {
                    kind: 'array',
                    items: { kind: 'model', model_id: `${domain}-entity` },
                };
            },
            /CONTRACT_MULTIPART: a multipart body is a closed object/,
        ],
    ];
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [label, edit, expected] of cases) {
            const errors = validateBackendContract(
                backendOf(domain, edit).contract,
                SCHEMA
            );
            assert.ok(
                errors.some((error) => expected.test(error)),
                `${domain} ${label}: ${errors.join('\n')}`
            );
        }
});

test('L-9-1 : un binaire attendu en JSON est refusé, nommé (CONTRACT_BINARY_IN_JSON)', () => {
    const json = (contract, domain) => {
        operation(contract, domain, 'attach').request.body.media_types = [
            'application/json',
        ];
    };
    const cases = [
        [
            'corps JSON à fichier',
            json,
            /request\.body: CONTRACT_BINARY_IN_JSON/,
        ],
        [
            'corps JSON+suffixe, fichier imbriqué',
            (contract, domain) => {
                const body = operation(contract, domain, 'modify').request.body;
                body.media_types = ['application/merge-patch+json'];
                const nested = contract.models.find(
                    (entry) =>
                        entry.kind === 'object' &&
                        entry.id !== body.model_id &&
                        model(contract, body.model_id).fields.some((field) =>
                            JSON.stringify(field.type).includes(entry.id)
                        )
                );
                nested.fields[0].type = primitive('binary');
                delete nested.fields[0].constraints;
            },
            /request\.body: CONTRACT_BINARY_IN_JSON/,
        ],
        [
            'corps JSON, tableau de fichiers',
            (contract, domain) => {
                const body = operation(contract, domain, 'modify').request.body;
                const field = model(contract, body.model_id).fields.find(
                    (entry) => entry.type.kind === 'array'
                );
                field.type = { kind: 'array', items: primitive('binary') };
            },
            /request\.body: CONTRACT_BINARY_IN_JSON/,
        ],
        [
            'corps JSON, clés libres binaires',
            (contract, domain) => {
                const body = operation(contract, domain, 'modify').request.body;
                model(contract, body.model_id).additional_properties =
                    primitive('binary');
            },
            /request\.body: CONTRACT_BINARY_IN_JSON/,
        ],
        [
            'réponse JSON binaire',
            (contract, domain) => {
                operation(
                    contract,
                    domain,
                    'retrieve'
                ).responses[0].body.media_type = 'application/json';
            },
            /responses\[0\]\.body: CONTRACT_BINARY_IN_JSON/,
        ],
        [
            'réponse JSON, tableau de binaires',
            (contract, domain) => {
                const body = operation(contract, domain, 'retrieve')
                    .responses[0].body;
                body.media_type = 'application/json';
                const file = model(contract, body.model_id);
                delete file.type;
                file.kind = 'array';
                file.items = primitive('binary');
            },
            /responses\[0\]\.body: CONTRACT_BINARY_IN_JSON/,
        ],
    ];
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [label, edit, expected] of cases) {
            const errors = validateBackendContract(
                backendOf(domain, edit).contract,
                SCHEMA
            );
            assert.ok(
                errors.some((error) => expected.test(error)),
                `${domain} ${label}: ${errors.join('\n')}`
            );
        }
});

test('L-9-1 : un modèle JSON cyclique sans binaire est admis ; un contrat mal formé ne fait pas planter la règle', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain, (contract) => {
            const body = operation(contract, domain, 'modify').request.body;
            const update = model(contract, body.model_id);
            update.fields.push({
                ...structuredClone(update.fields[0]),
                name: 'previous',
                type: { kind: 'model', model_id: body.model_id },
                required: false,
                nullable: true,
            });
            delete update.fields.at(-1).constraints;
            delete update.fields.at(-1).allowed_values;
            delete update.fields.at(-1).format;
        });
        assert.deepEqual(
            validateBackendContract(backend.contract, SCHEMA),
            [],
            domain
        );
    }
    for (const contract of [
        { schema_version: '1.1.0', models: [] },
        { schema_version: '1.1.0', operations: [{}] },
        { schema_version: '1.1.0', operations: [{ request: {} }], models: [] },
    ])
        assert.ok(
            Array.isArray(validateBackendContract(contract, SCHEMA)),
            JSON.stringify(contract)
        );
});

test('L-9-1, L-9-2 : un tableau de fichiers seul suffit', () => {
    const domain = 'equipment-hire';
    const backend = backendOf(domain, (contract) => {
        const fields = uploadModel(contract, domain).fields;
        fields.find((field) => field.type.name === 'binary').type =
            primitive('string');
    });
    assert.deepEqual(validateBackendContract(backend.contract, SCHEMA), []);
    const [action] = compileUpload(backend, domain).actions;
    assert.ok(
        action.request_model.fields.some(
            (field) =>
                field.type.kind === 'array' &&
                field.type.items.name === 'binary'
        )
    );
});

test('L-9-2 : la commande multipart compile au type de média du contrat, sans graphe du corps', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain);
        const [action] = compileUpload(backend, domain).actions;
        assert.equal(
            action.transport.request_media_type,
            'multipart/form-data'
        );
        assert.equal(Object.hasOwn(action, 'request_graph'), false);
        const upload = uploadModel(backend.contract, domain);
        assert.deepEqual(
            action.request_model.fields.map((field) => [
                field.name,
                field.type,
                field.constraints,
            ]),
            upload.fields.map((field) => [
                field.name,
                field.type,
                field.constraints,
            ])
        );
        assert.ok(
            action.port.input.fields.some(
                (field) =>
                    JSON.stringify(field.type).includes('"binary"') &&
                    field.required
            )
        );
    }
});

test('L-9-2 : liaisons et formes refusées, nommées', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain);
        assert.throws(
            () =>
                compileUpload(backend, domain, (entry) => {
                    entry.request_body = 'json';
                }),
            refusedBy('AR_GRAPH_BODY'),
            `${domain} multipart lié en json`
        );
        const json = entityCommandDefinitions(backend, domain).modify;
        json.operations[0].request_body = 'multipart';
        assert.throws(
            () =>
                compileActionRequestV2ExecutionModel({
                    definition: json,
                    backendContractDocument: backend.document,
                    backendContractUri: backend.uri,
                }),
            refusedBy('AR_GRAPH_BODY'),
            `${domain} json lié en multipart`
        );
        assert.throws(
            () =>
                compileUpload(
                    backendOf(domain, (contract) => {
                        operation(
                            contract,
                            domain,
                            'attach'
                        ).request.body.media_types = [
                            'application/octet-stream',
                        ];
                    }),
                    domain
                ),
            refusedBy('AR_GRAPH_BODY'),
            `${domain} autre type de média lié en multipart`
        );
        for (const [label, edit] of [
            [
                'champ json',
                (contract) => {
                    const fields = uploadModel(contract, domain).fields;
                    const text = fields.find(
                        (field) =>
                            field.type.name === 'boolean' ||
                            field.type.name === 'date'
                    );
                    text.type = primitive('json');
                },
            ],
            [
                'motif sur un fichier',
                (contract) => {
                    const file = uploadModel(contract, domain).fields.find(
                        (field) => field.type.name === 'binary'
                    );
                    file.constraints = { pattern: '^a' };
                },
            ],
        ])
            assert.throws(
                () => compileUpload(backendOf(domain, edit), domain),
                refusedBy('AR_GRAPH_BODY'),
                `${domain} ${label}`
            );
    }
});

test('un champ qui admet la valeur nulle s’envoie rempli ou pas du tout', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { actions } = compileUpload(backendOf(domain), domain);
        const admitting = compileUpload(
            backendOf(domain, (contract) => {
                for (const field of uploadModel(contract, domain).fields)
                    field.nullable = true;
            }),
            domain
        );
        assert.deepEqual(validateActionRequestV2ExecutionModel(admitting), []);
        assert.deepEqual(admitting.actions, actions, domain);
    }
});

test('L-9-2 : le modèle compilé garde ses invariants (validateur)', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = compileUpload(backendOf(domain), domain);
        assert.deepEqual(validateActionRequestV2ExecutionModel(model), []);
        const nullable = structuredClone(model);
        nullable.actions[0].request_model.fields[0].nullable = true;
        nullable.actions[0].port.input.fields.find(
            (field) =>
                field.name ===
                nullable.actions[0].request_model.fields[0].source_field
        ).nullable = true;
        assert.ok(
            validateActionRequestV2ExecutionModel(nullable).includes(
                'AR_GRAPH_BODY'
            )
        );
        const fileless = structuredClone(model);
        const [action] = fileless.actions;
        const files = action.request_model.fields.filter((field) =>
            JSON.stringify(field.type).includes('"binary"')
        );
        action.request_model.fields = action.request_model.fields.filter(
            (field) => !files.includes(field)
        );
        action.port.input.fields = action.port.input.fields.filter(
            (field) => !files.some((file) => file.source_field === field.name)
        );
        // Un fichier facultatif peut être laissé de côté par la définition.
        assert.deepEqual(
            validateActionRequestV2ExecutionModel(fileless),
            [],
            `${domain} sans fichier`
        );
        const other = structuredClone(model);
        other.actions[0].transport.request_media_type = 'text/plain';
        assert.ok(
            validateActionRequestV2ExecutionModel(other).some((error) =>
                /only application\/json is proven/.test(error)
            )
        );
    }
});

test('L-9-2 : corps FormData rendu, fichier et taille validés (TypeScript rendu, Node)', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = backendOf(domain);
        const { base, action, request, validation } = await loadRenderedCommand(
            t,
            compileUpload(backend, domain)
        );
        const file = new File(['bytes'], 'scan.png', { type: 'image/png' });
        const input = {};
        for (const parameter of action.transport.parameters)
            input[parameter.source_field] =
                parameter.type.name === 'uuid'
                    ? '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c'
                    : 7;
        for (const field of action.request_model.fields) {
            if (!field.required) continue;
            const type =
                field.type.kind === 'array' ? field.type.items : field.type;
            const value =
                type.name === 'binary'
                    ? file
                    : type.name === 'number' || type.name === 'integer'
                      ? 3
                      : type.name === 'string'
                        ? (field.allowed_values?.[0] ?? 'x')
                        : true;
            input[field.source_field] =
                field.type.kind === 'array' ? [value, value] : value;
        }
        const optional = action.request_model.fields.find(
            (field) => !field.required
        );
        const validated = validation[`validate${base}Input`](input);
        const body = request[`build${base}Body`](validated);
        assert.ok(body instanceof FormData);
        assert.deepEqual(
            [...new Set(body.keys())].sort(),
            action.request_model.fields
                .filter((field) => field.required)
                .map((field) => field.name)
                .sort(),
            `${domain} : un facultatif absent n'est pas envoyé`
        );
        for (const field of action.request_model.fields.filter(
            (entry) => entry.required
        )) {
            const sent = body.getAll(field.name);
            const given = input[field.source_field];
            if (given instanceof Blob) {
                assert.equal(sent.length, 1);
                assert.equal(sent[0].name, 'scan.png');
                assert.equal(sent[0].size, file.size);
            } else assert.deepEqual(sent, [String(given)]);
        }
        const many = {
            ...input,
            [optional.source_field]:
                optional.type.kind === 'array'
                    ? [file, file]
                    : optional.type.name === 'string'
                      ? 'note'
                      : true,
        };
        const all = request[`build${base}Body`](
            validation[`validate${base}Input`](many)
        );
        assert.equal(
            all.getAll(optional.name).length,
            optional.type.kind === 'array' ? 2 : 1
        );
        const binary = action.request_model.fields.find(
            (field) => field.type.name === 'binary'
        );
        for (const refused of ['x', null, { size: 1 }, [file]])
            assert.throws(
                () =>
                    validation[`validate${base}Input`]({
                        ...input,
                        [binary.source_field]: refused,
                    }),
                (error) => error?.name === 'ActionRequestFailure',
                `${domain} ${JSON.stringify(refused)}`
            );
        const limit = binary.constraints?.max_length;
        if (limit !== undefined) {
            validation[`validate${base}Input`]({
                ...input,
                [binary.source_field]: new Blob([new Uint8Array(limit)]),
            });
            for (const size of [0, limit + 1])
                assert.throws(
                    () =>
                        validation[`validate${base}Input`]({
                            ...input,
                            [binary.source_field]: new Blob([
                                new Uint8Array(size),
                            ]),
                        }),
                    (error) => error?.name === 'ActionRequestFailure',
                    `${domain} taille ${size}`
                );
        }
    }
});
