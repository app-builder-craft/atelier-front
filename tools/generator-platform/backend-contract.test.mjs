import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
    validateBackendContract,
    verifyBackendContractSnapshots,
} from './core/backend-contract.mjs';
import { loadJson } from './validate-ir.mjs';

const schema = await loadJson(
    new URL('./schemas/backend-contract.schema.json', import.meta.url)
);

function evidence(locator = '$') {
    return [{ source_id: 'source', locator }];
}

function validContract(
    snapshotUri = 'contracts/source.json',
    sha256 = 'a'.repeat(64)
) {
    return {
        schema_version: '1.0.0',
        kind: 'backend-contract',
        contract: {
            id: 'sample-app-api',
            title: 'Sample App backend',
            version: '1.0.0',
            status: 'planned',
            description:
                'Contrat canonique minimal prouvant une lecture CMS publique.',
        },
        sources: [
            {
                id: 'source',
                kind: 'manual',
                authority: 'declared',
                status: 'planned',
                snapshot_uri: snapshotUri,
                sha256,
            },
        ],
        services: [
            {
                id: 'catalogue',
                status: 'planned',
                description: 'Service éditorial fictif.',
                base_urls: [
                    {
                        environment: 'production',
                        url: 'https://service-api.example/catalogue/v1.0/',
                    },
                ],
                evidence: evidence('$.service'),
            },
        ],
        security_schemes: [],
        models: [
            {
                id: 'editorial-block',
                kind: 'object',
                status: 'planned',
                description: "Bloc éditorial de l'accueil.",
                evidence: evidence('$.models.editorial-block'),
                fields: [
                    {
                        name: 'title',
                        description: 'Titre affiché.',
                        required: true,
                        nullable: false,
                        type: { kind: 'primitive', name: 'string' },
                        evidence: evidence('$.models.editorial-block.title'),
                    },
                ],
            },
            {
                id: 'editorial-block-list',
                kind: 'array',
                status: 'planned',
                description: 'Liste des blocs éditoriaux.',
                evidence: evidence('$.models.editorial-block-list'),
                items: { kind: 'model', model_id: 'editorial-block' },
            },
        ],
        operations: [
            {
                id: 'editorial.list-blocks',
                service_id: 'catalogue',
                status: 'planned',
                description: 'Charge les blocs éditoriaux actifs.',
                method: 'GET',
                path: '/editorial/blocks',
                access: {
                    mode: 'public',
                    security_scheme_ids: [],
                    permissions: [],
                },
                request: { parameters: [] },
                responses: [
                    {
                        status: 200,
                        outcome: 'success',
                        description: 'Blocs disponibles.',
                        body: {
                            media_type: 'application/json',
                            model_id: 'editorial-block-list',
                            envelope: {
                                kind: 'object',
                                data_field: 'data',
                                error_field: 'error',
                                message_field: 'message',
                            },
                            evidence: evidence('$.responses.200.body'),
                        },
                        evidence: evidence('$.responses.200'),
                    },
                ],
                evidence: evidence('$.operations.list-editorial-blocks'),
            },
        ],
    };
}

test('accepte un contrat canonique fermé, traçable et indépendant de la source', () => {
    assert.deepEqual(validateBackendContract(validContract(), schema), []);
});

test('rejette les références non résolues et les identités dupliquées', () => {
    const contract = validContract();
    contract.operations[0].service_id = 'unknown-service';
    contract.models[1].items.model_id = 'unknown-model';
    contract.models.push(structuredClone(contract.models[0]));
    const errors = validateBackendContract(contract, schema).join('\n');
    assert.match(errors, /duplicate editorial-block/);
    assert.match(errors, /unresolved service unknown-service/);
    assert.match(errors, /unresolved model unknown-model/);
});

test('rejette toute incohérence fail-open entre accès et sécurité', () => {
    const publicWithBearer = validContract();
    publicWithBearer.security_schemes.push({
        id: 'bearer',
        kind: 'bearer',
        description: 'Jeton utilisateur.',
        evidence: evidence('$.security.bearer'),
    });
    publicWithBearer.operations[0].access.security_scheme_ids = ['bearer'];
    assert.match(
        validateBackendContract(publicWithBearer, schema).join('\n'),
        /public access cannot declare a security scheme/
    );

    const authorizedWithoutPermission = validContract();
    authorizedWithoutPermission.security_schemes.push({
        id: 'bearer',
        kind: 'bearer',
        description: 'Jeton utilisateur.',
        evidence: evidence('$.security.bearer'),
    });
    Object.assign(authorizedWithoutPermission.operations[0].access, {
        mode: 'authorized',
        security_scheme_ids: ['bearer'],
    });
    assert.match(
        validateBackendContract(authorizedWithoutPermission, schema).join('\n'),
        /authorized access requires permissions/
    );
});

test('exige une correspondance exacte entre placeholders et paramètres de chemin', () => {
    const contract = validContract();
    contract.operations[0].path = '/requests/{id}';
    let errors = validateBackendContract(contract, schema).join('\n');
    assert.match(errors, /placeholder \{id\} has no path parameter/);

    contract.operations[0].request.parameters.push({
        name: 'other',
        in: 'path',
        description: 'Mauvais paramètre.',
        required: true,
        type: { kind: 'primitive', name: 'uuid' },
        evidence: evidence('$.parameters.other'),
    });
    errors = validateBackendContract(contract, schema).join('\n');
    assert.match(errors, /path parameter other has no placeholder/);
});

test('rejette une forme de type ou d’enveloppe ambiguë', () => {
    const contract = validContract();
    contract.models[0].fields[0].type.model_id = 'editorial-block';
    delete contract.operations[0].responses[0].body.envelope.data_field;
    const errors = validateBackendContract(contract, schema).join('\n');
    assert.match(errors, /invalid closed type shape/);
    assert.match(errors, /invalid closed shape/);
});

test('rejette deux identifiants qui décrivent le même endpoint HTTP', () => {
    const contract = validContract();
    const duplicate = structuredClone(contract.operations[0]);
    duplicate.id = 'editorial.list-blocks-again';
    contract.operations.push(duplicate);
    assert.match(
        validateBackendContract(contract, schema).join('\n'),
        /duplicate \["catalogue","GET","\/editorial\/blocks"\] endpoint/
    );
});

// Décision T-C2, c′ (ADR 0108) : deux gabarits de même forme, même service et
// même méthode, sont refusés ; une autre méthode, ou le doublon exact (son
// propre refus), non.
test('rejette deux gabarits de même forme pour le même service et la même méthode', () => {
    const templated = (operation, id, name) => ({
        ...structuredClone(operation),
        id,
        path: `/editorial/blocks/{${name}}`,
        request: {
            ...structuredClone(operation.request ?? {}),
            parameters: [
                {
                    name,
                    in: 'path',
                    description: 'Declared path parameter.',
                    required: true,
                    type: { kind: 'primitive', name: 'string' },
                    evidence: evidence(),
                },
            ],
        },
    });
    const shapeErrors = (contract) =>
        validateBackendContract(contract, schema).filter((error) =>
            error.includes('template shape')
        );
    const contract = validContract();
    const [first] = contract.operations;
    contract.operations.push(
        templated(first, 'editorial.read-block', 'block_id'),
        templated(first, 'editorial.read-block-by-slug', 'slug')
    );
    const last = contract.operations.length - 1;
    assert.deepEqual(shapeErrors(contract), [
        `$.operations[${last}]: template shape ["catalogue","GET","/editorial/blocks/{}"] repeats $.operations[${last - 1}]`,
    ]);
    contract.operations[last].method = 'DELETE';
    assert.deepEqual(shapeErrors(contract), []);
    contract.operations[last].method = first.method;
    contract.operations[last].service_id = 'another-service';
    assert.deepEqual(shapeErrors(contract), []);
    contract.operations[last] = templated(
        first,
        'editorial.read-block-again',
        'block_id'
    );
    const errors = validateBackendContract(contract, schema);
    assert.deepEqual(shapeErrors(contract), []);
    assert.ok(
        errors.some((error) => /duplicate .* endpoint$/.test(error)),
        errors.join('\n')
    );
});

test('rejette des valeurs autorisées incompatibles avec le type du champ', () => {
    const contract = validContract();
    contract.models[0].fields[0].allowed_values = [42];
    assert.match(
        validateBackendContract(contract, schema).join('\n'),
        /value does not match string/
    );
});

test('borne les valeurs d’un tableau primitif au niveau de chaque item', () => {
    const contract = validContract();
    contract.models[0].fields[0] = {
        ...contract.models[0].fields[0],
        name: 'channels',
        type: {
            kind: 'array',
            items: { kind: 'primitive', name: 'string' },
        },
        allowed_values: ['sms', 'email', 'voice'],
    };
    assert.deepEqual(validateBackendContract(contract, schema), []);

    contract.models[0].fields[0].allowed_values.push(42);
    assert.match(
        validateBackendContract(contract, schema).join('\n'),
        /value does not match string/
    );
});

test('représente une réponse tableau sans inventer de propriété items', () => {
    const contract = validContract();
    assert.deepEqual(contract.models[1], {
        id: 'editorial-block-list',
        kind: 'array',
        status: 'planned',
        description: 'Liste des blocs éditoriaux.',
        evidence: evidence('$.models.editorial-block-list'),
        items: { kind: 'model', model_id: 'editorial-block' },
    });
    assert.deepEqual(validateBackendContract(contract, schema), []);
});

test('sépare un analogue reference du contrat cible planned', () => {
    const dishonestPromotion = validContract();
    dishonestPromotion.sources[0].status = 'reference';
    dishonestPromotion.sources[0].authority = 'observational';
    const errors = validateBackendContract(dishonestPromotion, schema).join(
        '\n'
    );
    assert.match(errors, /planned exceeds its strongest target evidence/);

    const reference = validContract();
    reference.contract.status = 'reference';
    reference.sources[0].status = 'reference';
    reference.sources[0].authority = 'observational';
    for (const collection of [
        reference.services,
        reference.security_schemes,
        reference.models,
        reference.operations,
    ]) {
        for (const entity of collection) entity.status = 'reference';
    }
    assert.deepEqual(validateBackendContract(reference, schema), []);
});

test('le statut global reflète toujours l’élément cible le moins mature', () => {
    const contract = validContract();
    contract.sources.push({
        id: 'implementation',
        kind: 'legacy-code',
        authority: 'observational',
        status: 'implemented',
        snapshot_uri: 'contracts/implementation.ts',
        sha256: 'b'.repeat(64),
    });
    contract.operations[0].status = 'implemented';
    contract.operations[0].evidence.push({
        source_id: 'implementation',
        locator: '$.operation',
    });
    assert.deepEqual(validateBackendContract(contract, schema), []);

    contract.contract.status = 'implemented';
    assert.match(
        validateBackendContract(contract, schema).join('\n'),
        /must equal the least mature target entity/
    );
});

test('verified-live exige une observation runtime et jamais une déclaration manuelle', () => {
    const dishonest = validContract();
    dishonest.contract.status = 'verified-live';
    dishonest.sources[0].status = 'verified-live';
    dishonest.sources[0].authority = 'observational';
    for (const collection of [
        dishonest.services,
        dishonest.security_schemes,
        dishonest.models,
        dishonest.operations,
    ]) {
        for (const entity of collection) entity.status = 'verified-live';
    }
    let errors = validateBackendContract(dishonest, schema).join('\n');
    assert.match(errors, /manual sources cannot prove verified-live/);
    assert.match(errors, /verified-live requires runtime-observation evidence/);

    dishonest.sources[0].kind = 'runtime-observation';
    errors = validateBackendContract(dishonest, schema).join('\n');
    assert.doesNotMatch(errors, /verified-live requires/);
    assert.equal(errors, '');
});

test('rejette une contrainte incompatible, inversée ou une expression invalide', () => {
    const contract = validContract();
    contract.models[0].fields[0].constraints = {
        min_length: 10,
        max_length: 2,
        pattern: '[',
    };
    let errors = validateBackendContract(contract, schema).join('\n');
    assert.match(errors, /min_length exceeds max_length/);
    assert.match(errors, /invalid regular expression/);

    contract.models[0].fields[0].constraints = { minimum: 1 };
    errors = validateBackendContract(contract, schema).join('\n');
    assert.match(errors, /minimum: incompatible with declared type/);
});

test('analyse les expressions régulières métier de plus de 512 caractères', () => {
    const contract = validContract();
    contract.models[0].fields[0].constraints = { pattern: 'a'.repeat(513) };
    const errors = validateBackendContract(contract, schema).join('\n');
    assert.equal(errors, '');
});

test('vérifie les snapshots de provenance octet par octet', async () => {
    const root = await mkdtemp(join(tmpdir(), 'backend-contract-'));
    await mkdir(join(root, 'contracts'));
    const content = Buffer.from('{"source":"manual"}\n');
    await writeFile(join(root, 'contracts/source.json'), content);
    const hash = createHash('sha256').update(content).digest('hex');
    assert.deepEqual(
        await verifyBackendContractSnapshots(
            validContract('contracts/source.json', hash),
            root
        ),
        []
    );

    await writeFile(join(root, 'contracts/source.json'), '{"tampered":true}\n');
    assert.match(
        (
            await verifyBackendContractSnapshots(
                validContract('contracts/source.json', hash),
                root
            )
        ).join('\n'),
        /sha256 mismatch/
    );
});

test('refuse traversée de chemin et snapshot symbolique', async () => {
    const root = await mkdtemp(join(tmpdir(), 'backend-contract-'));
    const outside = join(root, '..', 'outside-backend-contract.json');
    await writeFile(outside, '{}\n');
    const hash = createHash('sha256').update('{}\n').digest('hex');
    assert.match(
        (
            await verifyBackendContractSnapshots(
                validContract('../outside-backend-contract.json', hash),
                root
            )
        ).join('\n'),
        /escapes workspace/
    );

    await mkdir(join(root, 'contracts'));
    await symlink(outside, join(root, 'contracts/source.json'));
    assert.match(
        (
            await verifyBackendContractSnapshots(
                validContract('contracts/source.json', hash),
                root
            )
        ).join('\n'),
        /regular non-symlink file/
    );
});

test('backend 1.1: typed extra properties and runtime alias are explicit and versioned', () => {
    const contract = validContract();
    contract.schema_version = '1.1.0';
    delete contract.services[0].base_urls;
    contract.services[0].runtime_binding = 'private-laboratory';
    contract.models[0].additional_properties = {
        kind: 'array',
        items: { kind: 'primitive', name: 'string' },
    };
    contract.models[0].fields[0].format = 'email';
    assert.deepEqual(validateBackendContract(contract, schema), []);
    const old = structuredClone(contract);
    old.schema_version = '1.0.0';
    assert.ok(
        validateBackendContract(old, schema).some((error) =>
            error.includes('require backend-contract 1.1.0')
        )
    );
    const both = structuredClone(contract);
    both.services[0].base_urls = [
        { environment: 'test', url: 'https://fixture.invalid/' },
    ];
    assert.ok(
        validateBackendContract(both, schema).some((error) =>
            error.includes('exactly one')
        )
    );
    const bad = structuredClone(contract);
    bad.models[0].additional_properties = true;
    assert.ok(
        validateBackendContract(bad, schema).some((error) =>
            error.includes('additional_properties')
        )
    );
    const format = structuredClone(contract);
    format.models[0].fields[0].type.name = 'number';
    assert.ok(
        validateBackendContract(format, schema).some((error) =>
            error.includes('email format')
        )
    );
    const nullOnly = structuredClone(contract);
    delete nullOnly.models[0].fields[0].format;
    nullOnly.models[0].fields[0].type.name = 'null';
    assert.ok(
        validateBackendContract(nullOnly, schema).some((error) =>
            error.includes('null-only')
        )
    );
    nullOnly.models[0].fields[0].nullable = true;
    assert.deepEqual(validateBackendContract(nullOnly, schema), []);
});

test('closed kind tables never treat inherited Object names as model/type variants', () => {
    const value = validContract();
    value.models[0].kind = 'toString';
    assert.doesNotThrow(() => validateBackendContract(value, schema));
    assert.ok(validateBackendContract(value, schema).length);
});

test('les tags exigent la version 1.2 et une version inconnue reste refusée', () => {
    const contract = validContract();
    contract.operations[0].tags = ['Public'];
    for (const version of ['1.0.0', '1.1.0']) {
        contract.schema_version = version;
        assert.match(
            validateBackendContract(contract, schema).join(' '),
            /tags require backend-contract 1.2.0/
        );
    }
    contract.schema_version = '1.2.0';
    assert.deepEqual(validateBackendContract(contract, schema), []);
    contract.schema_version = '1.3.0';
    assert.match(
        validateBackendContract(contract, schema).join(' '),
        /schema_version/
    );
});

test('valide séparément chaque variante de réponse du même statut', () => {
    const contract = validContract();
    const responses = contract.operations[0].responses;
    const { body, ...response } = responses[0];
    const variant = {
        ...structuredClone(body),
        media_type: 'application/a2ui+json',
    };
    responses[0] = { ...response, bodies: [variant, body] };
    assert.deepEqual(validateBackendContract(contract, schema), []);

    for (const [edit, diagnostic] of [
        [
            (r) => {
                r.body = body;
            },
            /responses\[0\]/,
        ],
        [
            (r) => {
                r.bodies.pop();
            },
            /bodies/,
        ],
        [
            (r) => {
                r.bodies[1].media_type = variant.media_type;
            },
            /bodies.*duplicate/,
        ],
        [
            (r) => {
                r.bodies[1].model_id = 'missing';
            },
            /bodies\[1\]\.model_id: unresolved model missing/,
        ],
        [
            (r) => {
                r.bodies[1].evidence[0].source_id = 'missing';
            },
            /bodies\[1\]\.evidence.*missing/,
        ],
        [
            (r) => {
                r.bodies[1].envelope = {
                    kind: 'status-object',
                    error_field: 'wrong',
                    message_field: 'text',
                };
            },
            /bodies\[1\]\.envelope\.error_field/,
        ],
    ]) {
        const invalid = structuredClone(contract);
        edit(invalid.operations[0].responses[0]);
        assert.match(
            validateBackendContract(invalid, schema).join('\n'),
            diagnostic
        );
    }
    const duplicate = structuredClone(contract);
    duplicate.operations[0].responses.push(response);
    assert.match(
        validateBackendContract(duplicate, schema).join('\n'),
        /responses\[1\].*duplicate 200/
    );
});
