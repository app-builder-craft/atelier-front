// La réponse de connexion à deux formes, telle que l'écrit OpenAPI. L'import
// en tire le modèle du fil et ses deux issues, ou la refuse avec sa raison.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { readTolerantOpenApi } from './adapters/openapi-tolerant-adapter.mjs';
import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import { validateApplicationDesign } from './core/application-design.mjs';
import { CLIENT_REPORT } from './core/application-client.mjs';
import { hasTwoOutcomes, TWO_OUTCOMES } from './core/response-outcomes.mjs';
import { SOCLE_CLIENT_DIR, socleRoot } from './core/socle-names.mjs';
import { compileReferenceBackendAdoption } from './core/structured-backend-adapter.mjs';
import {
    answer,
    imperfectDocument,
    json,
} from './fixtures/openapi-imperfect-document.mjs';
import { validDocument } from './fixtures/openapi-test-document.mjs';
import { challengeFixture } from './test-support/session-challenge-fixture.mjs';
import { importedWitness } from './test-support/session-challenge-openapi.mjs';
import { createChallengeProduct } from './test-support/session-challenge-product.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { bytesOf, digest } from './test-support/session-fixture-contract.mjs';

const schemaOf = async (name) =>
    JSON.parse(
        await readFile(
            new URL(`./schemas/${name}.schema.json`, import.meta.url),
            'utf8'
        )
    );
const backendContractSchema = await schemaOf('backend-contract');
const source = {
    backendContractSchema,
    snapshotUri: 'descriptions/openapi.json',
    snapshotSha256: 'a'.repeat(64),
};
const strict = (document) =>
    compileOpenApiBackendContract({ ...source, document });
const tolerant = (document) => readTolerantOpenApi({ ...source, document });

const SCHEMAS = '#/components/schemas/';
const ref = (name) => ({ $ref: SCHEMAS + name });
const text = { type: 'string', description: 'Texte.' };
const number = { type: 'integer', description: 'Nombre.' };
const object = (properties, required = Object.keys(properties)) => ({
    type: 'object',
    description: 'Objet.',
    properties,
    required,
});
const link = (name) => ({ description: 'Objet.', ...ref(name) });

// Deux enveloppes communes ; la différence est sous `corps`.
function document(edit) {
    const result = validDocument();
    result.components.schemas = {
        Entrer: object({ nom: text }),
        Refus: object({ motif: text }),
        Issue: {
            description: 'Deux issues.',
            oneOf: [ref('Ouvert'), ref('Attente')],
        },
        Ouvert: object({ ok: number, note: text, corps: link('Acces') }, [
            'ok',
            'corps',
        ]),
        Attente: object({ ok: number, note: text, corps: link('Demande') }),
        Acces: object({ jeton: text, reste: number }, ['jeton']),
        Demande: object({ duree: number }),
    };
    const reply = (name) => ({
        description: 'Réponse.',
        content: json(ref(name)),
    });
    result.paths = {
        '/entrer': {
            post: {
                operationId: 'entrer',
                description: 'Ouvrir.',
                security: [],
                requestBody: { required: true, content: json(ref('Entrer')) },
                responses: { 200: reply('Issue'), 422: reply('Refus') },
            },
        },
    };
    edit?.(result.components.schemas, result.paths['/entrer'].post, result);
    return result;
}
const modelOf = (contract, id) => contract.models.find((m) => m.id === id);
const shape = (model) =>
    Object.fromEntries(
        model.fields.map((f) => [
            f.name,
            [
                f.required ? 'requis' : 'facultatif',
                f.type.model_id ?? f.type.name,
                ...(f.allowed_values ?? []),
            ].join(' '),
        ])
    );
const locators = (entity) => entity.evidence.map(({ locator }) => locator);

test("l'union devient un modèle du fil et deux issues, chacun avec sa preuve", () => {
    const contract = strict(document());
    const wire = modelOf(contract, 'issue');
    assert.deepEqual(shape(wire), {
        corps: 'requis issue-corps',
        note: 'facultatif string',
        ok: 'requis integer',
    });
    assert.deepEqual(shape(modelOf(contract, 'issue-corps')), {
        duree: 'facultatif integer',
        jeton: 'facultatif string',
        reste: 'facultatif integer',
    });
    assert.deepEqual(shape(modelOf(contract, 'acces')), {
        jeton: 'requis string',
        reste: 'facultatif integer',
    });
    assert.deepEqual(locators(wire), [
        SCHEMAS + 'Issue',
        SCHEMAS + 'Issue/oneOf/0',
        SCHEMAS + 'Issue/oneOf/1',
        SCHEMAS + 'Ouvert',
        SCHEMAS + 'Attente',
    ]);
    assert.deepEqual(locators(wire.fields.find((f) => f.name === 'corps')), [
        SCHEMAS + 'Ouvert/properties/corps',
        SCHEMAS + 'Attente/properties/corps',
    ]);
    // Aucun champ nouveau au contrat, et une seule réponse marquée.
    assert.equal(contract.schema_version, '1.0.0');
    assert.deepEqual(
        contract.models.filter(hasTwoOutcomes).map(({ id }) => id),
        ['issue']
    );
    assert.deepEqual(
        contract,
        strict(
            document((schemas) => {
                schemas.Issue = {
                    oneOf: schemas.Issue.oneOf,
                    description: schemas.Issue.description,
                };
            })
        )
    );
});

test('une valeur constante suffit à distinguer deux issues de mêmes champs', () => {
    for (const [first, second] of [
        [{ const: 'a' }, { const: 'b' }],
        [{ enum: ['a'] }, { const: 'b' }],
    ]) {
        const contract = strict(
            document((schemas) => {
                schemas.Acces = object({ etat: { ...text, ...first } });
                schemas.Demande = object({ etat: { ...text, ...second } });
            })
        );
        assert.deepEqual(shape(modelOf(contract, 'acces')), {
            etat: 'requis string a',
        });
        assert.deepEqual(shape(modelOf(contract, 'demande')), {
            etat: 'requis string b',
        });
        assert.deepEqual(shape(modelOf(contract, 'issue-corps')), {
            etat: 'requis string a b',
        });
    }
    // Une constante qui ne départage rien garde son traitement habituel.
    const contract = strict(
        document((schemas) => {
            for (const name of ['Ouvert', 'Attente'])
                schemas[name].properties.note = { ...text, const: 'a' };
            schemas.Demande.properties.genre = { ...text, const: 'code' };
            schemas.Demande.required.push('genre');
        })
    );
    assert.equal(shape(modelOf(contract, 'attente')).note, 'requis string');
    // Celle d'une clé propre à une issue sert à reconnaître son contenu.
    assert.equal(
        shape(modelOf(contract, 'demande')).genre,
        'requis string code'
    );
    assert.equal(
        shape(modelOf(contract, 'issue-corps')).genre,
        'facultatif string code'
    );
});

const twice = 'cannot be told apart';
const misplaced = 'two outcomes are only supported in the success response';
const lossy = 'is not representable without loss';
const refusals = [
    ['trois issues', (s) => s.Issue.oneOf.push(ref('Refus')), `oneOf ${lossy}`],
    ['une seule issue', (s) => s.Issue.oneOf.pop(), `oneOf ${lossy}`],
    [
        'une issue qui est un texte',
        (s) => (s.Issue.oneOf[1] = ref('Mot')) && (s.Mot = text),
        'must be an object',
    ],
    [
        'une issue qui est une union',
        (s) => {
            s.Issue.oneOf[1] = ref('Autre');
            s.Autre = {
                description: 'Union.',
                oneOf: [ref('Attente'), ref('Refus')],
            };
        },
        'must be an object',
    ],
    [
        'un mot-clé voisin',
        (s) => (s.Issue.discriminator = { propertyName: 'ok' }),
        `oneOf ${lossy}`,
    ],
    [
        'deux fois la même issue',
        (s) => (s.Issue.oneOf[1] = ref('Ouvert')),
        twice,
    ],
    [
        'les mêmes champs',
        (s) => (s.Demande = object({ jeton: text, reste: number })),
        twice,
    ],
    [
        'une clé propre à une seule issue',
        (s) => (s.Demande = object({ reste: number })),
        twice,
    ],
    ['une clé propre facultative', (s) => (s.Demande.required = []), twice],
    [
        'une clé propre nulle',
        (s) =>
            (s.Demande.properties.duree = {
                ...number,
                type: ['integer', 'null'],
            }),
        twice,
    ],
    [
        'une différence sous un objet facultatif',
        (s) => s.Attente.required.splice(2),
        twice,
    ],
    [
        'la même constante',
        (s) => {
            s.Acces = object({ etat: { ...text, const: 'a' } });
            s.Demande = object({ etat: { ...text, const: 'a' } });
        },
        twice,
    ],
    [
        'un champ de deux types',
        (s) => (s.Attente.properties.ok = text),
        'two types',
    ],
    [
        'un champ de deux longueurs',
        (s) => (s.Attente.properties.note = { ...text, maxLength: 3 }),
        'two sets of constraints',
    ],
    [
        'un objet ouvert',
        (s) => (s.Acces.additionalProperties = true),
        'object maps',
    ],
    [
        'une issue récursive',
        (s) => {
            s.Acces.properties.suite = link('Acces');
            s.Demande.properties.suite = link('Demande');
        },
        twice,
    ],
    [
        'un nom déjà pris',
        (s) => (s.IssueCorps = object({ autre: text })),
        'already a model',
    ],
    [
        'un corps envoyé',
        (s, o) => (o.requestBody.content = json(ref('Issue'))),
        misplaced,
    ],
    [
        "une réponse d'erreur",
        (s, o) => (o.responses[422].content = json(ref('Issue'))),
        misplaced,
    ],
    [
        "le champ d'un autre modèle",
        (s) => (s.Refus.properties.issue = link('Issue')),
        misplaced,
    ],
    [
        "l'élément d'une liste",
        (s) =>
            (s.Liste = {
                description: 'Liste.',
                type: 'array',
                items: ref('Issue'),
            }),
        misplaced,
    ],
    [
        'une lecture',
        (s, o, d) => {
            const { requestBody: _, ...read } = o;
            d.paths['/entrer'] = { get: read };
        },
        misplaced,
    ],
    [
        'une suppression, même avec un corps',
        (s, o, d) => (d.paths['/entrer'] = { delete: o }),
        misplaced,
    ],
    [
        'une opération protégée',
        (s, o) => (o.security = [{ BearerAuth: [] }]),
        misplaced,
    ],
    ['une commande sans corps', (s, o) => delete o.requestBody, misplaced],
];
for (const [name, edit, reason] of refusals)
    test('import strict, refus : ' + name, () =>
        assert.throws(
            () => strict(document(edit)),
            (error) => error.message.includes(reason)
        )
    );

// Un export natif : schémas en ligne, aucune description, `const` sur un texte.
function native(edit) {
    const result = imperfectDocument();
    const inline = (properties) => ({
        type: 'object',
        properties,
        required: Object.keys(properties),
    });
    const word = { type: 'string' };
    const union = {
        anyOf: [
            inline({
                fait: { type: 'boolean', const: true },
                corps: inline({ jeton: word }),
            }),
            inline({
                fait: { type: 'boolean', const: true },
                corps: inline({
                    duree: { type: 'integer' },
                    aide: { ...word, const: 'code' },
                }),
            }),
        ],
    };
    const post = {
        operationId: 'entrer',
        requestBody: { content: json(inline({ nom: word })) },
        responses: { 200: answer(union) },
    };
    result.components = {};
    result.paths = { '/entrer': { post } };
    edit?.(union, post, result);
    return result;
}
const AT = '#/paths//entrer/post/responses/200/content/application/json/schema';

test('la lecture tolérante nomme les deux issues et cite leur vraie place', () => {
    const { contract, reading } = tolerant(native());
    assert.deepEqual(reading.excluded, []);
    const wire = modelOf(contract, 'post-entrer-200');
    assert.ok(hasTwoOutcomes(wire));
    assert.deepEqual(locators(wire), [AT, AT + '/anyOf/0', AT + '/anyOf/1']);
    assert.deepEqual(shape(wire), {
        corps: 'requis post-entrer-200-corps',
        fait: 'requis boolean',
    });
    assert.deepEqual(shape(modelOf(contract, 'post-entrer-200-corps')), {
        aide: 'facultatif string code',
        duree: 'facultatif integer',
        jeton: 'facultatif string',
    });
    assert.deepEqual(shape(modelOf(contract, 'post-entrer-200-2')), {
        corps: 'requis post-entrer-200-2-corps',
        fait: 'requis boolean',
    });
    // Cette constante ne départage rien : sa perte reste annoncée.
    assert.deepEqual(reading.ignored_keywords, {
        const: [0, 1].map((rank) => `${AT}/anyOf/${rank}/properties/fait`),
    });
});

test('une table propre à une issue entre au contrat avec ses valeurs', () => {
    const { contract, reading } = tolerant(
        native((union) => {
            union.anyOf[0].properties.corps.properties.droits = {
                type: 'object',
                additionalProperties: {
                    type: 'array',
                    items: { type: 'string' },
                },
            };
        })
    );
    assert.deepEqual(reading.excluded, []);
    const table = modelOf(contract, 'post-entrer-200-1-corps-droits');
    assert.equal(table.additional_properties.items.name, 'string');
    assert.equal(
        shape(modelOf(contract, 'post-entrer-200-corps')).droits,
        'facultatif post-entrer-200-1-corps-droits'
    );
});

test("l'adoption de la référence garde les deux issues reconnues", () => {
    const { contract: basis } = tolerant(native());
    const sha = 'b'.repeat(64);
    const adopted = compileReferenceBackendAdoption({
        backendContractSchema,
        basis,
        basisSha256: sha,
        snapshotUri: 'descriptions/adoption.json',
        snapshotSha256: sha,
        definition: {
            schema_version: '1.1.0',
            kind: 'backend-contract-definition',
            source: { id: 'adoption', authority: 'declared' },
            contract: { ...basis.contract, status: 'planned' },
            basis: { snapshot_uri: 'descriptions/basis.json', sha256: sha },
            decision: { snapshot_uri: 'descriptions/choix.json', sha256: sha },
        },
    });
    assert.equal(adopted.contract.status, 'planned');
    assert.deepEqual(
        adopted.models.filter(hasTwoOutcomes).map(({ id }) => id),
        ['post-entrer-200']
    );
});

test('la lecture tolérante garde la constante qui départage, et ne la dit pas perdue', () => {
    const { contract, reading } = tolerant(
        native((union) => {
            union.anyOf = ['a', 'b'].map((value) => ({
                type: 'object',
                properties: { etat: { type: 'string', const: value } },
                required: ['etat'],
            }));
        })
    );
    assert.deepEqual(shape(modelOf(contract, 'post-entrer-200')), {
        etat: 'requis string a b',
    });
    assert.deepEqual(reading.ignored_keywords, {});
});

for (const [name, edit, reason, place] of [
    ['trois issues', (u) => u.anyOf.push(u.anyOf[0]), `anyOf ${lossy}`, AT],
    [
        'une issue nulle en plus',
        (u) => u.anyOf.push({ type: 'null' }),
        `anyOf ${lossy}`,
        AT,
    ],
    [
        'des issues semblables',
        (u) => (u.anyOf[1] = structuredClone(u.anyOf[0])),
        twice,
        AT,
    ],
    [
        'un objet commun ouvert',
        (u) =>
            (u.anyOf[0].properties.corps.additionalProperties = {
                type: 'string',
            }),
        'closed objects',
        AT + '/anyOf/0/properties/corps/additionalProperties',
    ],
    [
        'un champ illisible',
        (u) => (u.anyOf[1].properties.corps.properties.duree = {}),
        'unsupported primitive',
        AT + '/anyOf/1/properties/corps/properties/duree',
    ],
    [
        'une lecture',
        (u, o, d) => {
            const { requestBody: _, ...read } = o;
            d.paths['/entrer'] = { get: read };
        },
        misplaced,
        '#/paths//entrer/get/responses/0/body',
    ],
])
    test('lecture tolérante, exclusion : ' + name, () => {
        const { contract, reading } = tolerant(native(edit));
        assert.equal(contract, undefined);
        assert.equal(reading.excluded.length, 1);
        const [{ reason: found, at }] = reading.excluded;
        assert.ok(found.includes(reason), found);
        assert.equal(at, place);
    });

test('à la conception, seule la connexion à défi lit une réponse à deux issues', async () => {
    const schema = await schemaOf('application-design');
    const check = (edit) => {
        const f = importedWitness(
            challengeFixture({ shape: 'account', mode: 'members' })
        );
        const { design, contract } = f;
        edit?.(design, f);
        return validateApplicationDesign(
            design,
            schema,
            new Map([
                [
                    contract.contract.id,
                    { ...design.backend_contracts[0], contract },
                ],
            ])
        ).filter((error) => error.includes(TWO_OUTCOMES));
    };
    const at = (place) => `${place}.operation_ref: ${TWO_OUTCOMES}`;
    assert.deepEqual(check(), []);
    assert.deepEqual(
        check((design) => delete design.experiences[0].session.challenge),
        [at('$.pages[0].actions[0]')],
        'une session sans défi'
    );
    const enter = (design) => design.pages[0].actions[0].operation_ref;
    assert.deepEqual(
        check((design) => {
            const [page, other] = design.pages;
            other.actions = [
                { ...structuredClone(page.actions[0]), id: 'ordinaire' },
            ];
            other.loads = [{ id: 'lecture', operation_ref: enter(design) }];
            page.data_bindings = [
                { id: 'valeur', operation_ref: enter(design) },
            ];
        }),
        [
            at('$.pages[0].data_bindings[0]'),
            at('$.pages[1].actions[0]'),
            at('$.pages[1].loads[0]'),
        ],
        'une page ordinaire'
    );
});

test('une commande ordinaire refuse une réponse à deux issues', () => {
    const domain = 'observatory';
    const base = entityCommandContract(domain);
    const contract = structuredClone(base.contract);
    const [role] = COMMAND_ROLES;
    const operation = contract.operations.find(
        ({ id }) => id === `${domain}-${role}`
    );
    const { model_id } = operation.responses.find(
        ({ outcome }) => outcome === 'success'
    ).body;
    const model = contract.models.find(({ id }) => id === model_id);
    const [{ source_id }] = model.evidence;
    model.evidence = ['', '/anyOf/0', '/anyOf/1'].map((branch) => ({
        source_id,
        locator: '#/components/schemas/Issue' + branch,
    }));
    operation.access = {
        mode: 'public',
        security_scheme_ids: [],
        permissions: [],
    };
    const bytes = bytesOf(contract);
    const backend = {
        ...base,
        contract,
        document: bytes,
        sha256: digest(bytes),
    };
    assert.throws(
        () =>
            compileActionRequestV2ExecutionModel({
                definition: entityCommandDefinitions(backend, domain)[role],
                backendContractDocument: bytes,
                backendContractUri: backend.uri,
            }),
        /AR_GRAPH_OUTCOMES/
    );
});

test('le client du produit nomme la connexion à deux issues parmi ses refus', async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'deux-issues-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    await createChallengeProduct(root, 'react-spa', {
        shape: 'account',
        mode: 'members',
        imported: true,
    });
    const report = JSON.parse(
        await readFile(
            join(root, socleRoot('app'), SOCLE_CLIENT_DIR, CLIENT_REPORT),
            'utf8'
        )
    );
    assert.deepEqual(
        report.operations
            .filter((entry) =>
                JSON.stringify(entry).includes('CLIENT_COMMAND_OUTCOMES')
            )
            .map(({ operation_id }) => operation_id),
        ['equipment-hire-enter']
    );
});
