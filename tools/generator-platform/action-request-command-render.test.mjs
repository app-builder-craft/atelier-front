// Lot 2, commit 7 (conception v1 § 4.4 point 2 ; remise de l'étape C, L-7-2
// à L-7-4) : les fonctions PURES rendues pour une commande étendue (adresse,
// paramètres de requête, corps, validation de l'entrée, décodage du succès)
// sont éprouvées par leur COMPORTEMENT : le TypeScript rendu est transpilé
// puis exécuté sous Node, sans Angular. Le typage et le lint natifs sont
// prouvés par `action-request-command-native.test.mjs`, la source Angular par
// la spec de pile `action-request-command.spec.ts`.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import { sampleCommandInput } from './renderers/angular-page-composition-api.mjs';
import { loadRenderedCommand } from './test-support/rendered-command-modules.mjs';
import { loadReactCommand } from './test-support/react-command-modules.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';

// `edit` retouche une copie du contrat (empreinte recalculée).
function compiled(domain, edit = undefined) {
    let backend = entityCommandContract(domain);
    if (edit) {
        const contract = structuredClone(backend.contract);
        edit(contract);
        const document = bytesOf(contract);
        backend = {
            ...backend,
            contract,
            document,
            sha256: createHash('sha256').update(document).digest('hex'),
        };
    }
    const definitions = entityCommandDefinitions(backend, domain);
    return Object.fromEntries(
        COMMAND_ROLES.map((role) => [
            role,
            compileActionRequestV2ExecutionModel({
                definition: definitions[role],
                backendContractDocument: backend.document,
                backendContractUri: backend.uri,
            }),
        ])
    );
}

const loadRendered = loadRenderedCommand;

function rejectsInput(validate, input, label) {
    assert.throws(
        () => validate(input),
        (error) =>
            error?.name === 'ActionRequestFailure' &&
            error.diagnostic.kind === 'invalid-response',
        label
    );
}

// Une réponse conforme au contrat, et le résultat que la commande en rend.
function sampleAnswer({ response_wire_model, result_model, transport }) {
    const value = Object.fromEntries(
        response_wire_model.fields.map((field) => [
            field.name,
            {
                uuid: '00000000-0000-4000-8000-000000000000',
                integer: 4,
                boolean: true,
            }[field.type.name] ?? 'abc',
        ])
    );
    const { kind, error_field, message_field, data_field } = transport.envelope;
    return {
        payload:
            kind === 'object'
                ? {
                      [error_field]: false,
                      [message_field]: 'OK',
                      [data_field]: value,
                  }
                : value,
        expected: Object.fromEntries(
            result_model.fields.map((field) => [
                field.name,
                value[field.source_field],
            ])
        ),
    };
}

test('L-7-2 : adresse encodée segment par segment, requête sans facultatif absent', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const models = compiled(domain);
        const modify = await loadRendered(t, models.modify);
        const { base, action, request } = modify;
        const [path, query] = action.transport.parameters;
        const input = {
            [path.source_field]: path.type.name === 'uuid' ? 'a/b c?#' : 7,
        };
        const expected = action.transport.path.replace(
            `{${path.name}}`,
            encodeURIComponent(String(input[path.source_field]))
        );
        assert.equal(request[`build${base}Path`](input), expected);
        if (path.type.name === 'uuid')
            assert.ok(expected.includes('a%2Fb%20c%3F%23'), expected);
        const built = request[`build${base}Query`]({
            ...input,
            [query.source_field]: query.type.name === 'boolean' ? false : 3,
        });
        assert.ok(Object.isFrozen(built));
        assert.equal(Object.getPrototypeOf(built), null);
        assert.deepEqual(
            { ...built },
            { [query.name]: query.type.name === 'boolean' ? 'false' : '3' }
        );
        if (!query.required)
            assert.deepEqual({ ...request[`build${base}Query`](input) }, {});
        // Sans paramètre de requête : objet vide, figé.
        const remove = await loadRendered(t, models.remove);
        assert.deepEqual(
            { ...remove.request[`build${remove.base}Query`](input) },
            {}
        );
    }
});

// Correction après les relecteurs A et B (A-3, B-1) : un paramètre de chemin
// ENTIER d'une commande est un entier SÛR, sinon `invalid-input` sans
// adresse. Le contrat est retouché SANS borne sur cet entier : seule la règle
// de l'entier sûr juge (`0` et `-7` admis).
const unboundedPathIntegers = (contract) => {
    for (const operation of contract.operations)
        for (const parameter of operation.request.parameters ?? [])
            if (parameter.in === 'path' && parameter.type?.name === 'integer')
                delete parameter.constraints;
};

test('A-3, B-1 : un paramètre de chemin entier est un entier sûr, sinon invalid-input sans adresse', async (t) => {
    let seen = 0;
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [role, model] of Object.entries(
            compiled(domain, unboundedPathIntegers)
        )) {
            const [action] = model.actions;
            const [integer] = (action.transport.parameters ?? []).filter(
                (parameter) =>
                    parameter.in === 'path' && parameter.type.name === 'integer'
            );
            if (!integer) continue;
            seen++;
            assert.equal(integer.constraints, undefined, `${domain} ${role}`);
            const { base, request, validation } = await loadRendered(t, model);
            const validate = validation[`validate${base}Input`];
            const at = (value) => ({
                ...sampleCommandInput(model),
                [integer.source_field]: value,
            });
            for (const value of [
                42,
                0,
                -7,
                Number.MAX_SAFE_INTEGER,
                -Number.MAX_SAFE_INTEGER,
            ])
                assert.equal(
                    request[`build${base}Path`](validate(at(value))),
                    action.transport.path.replace(
                        `{${integer.name}}`,
                        String(value)
                    ),
                    `${domain} ${role} : ${value} admis`
                );
            for (const value of [
                2 ** 53,
                Number('9007199254740993'),
                1e21,
                -(2 ** 53),
            ])
                assert.throws(
                    () => validate(at(value)),
                    (error) =>
                        error?.name === 'ActionRequestFailure' &&
                        error.diagnostic.kind === 'invalid-input',
                    `${domain} ${role} : entier non sûr ${value} refusé`
                );
        }
    // Les trois commandes d'equipment-hire à `{rental_ref}` entier.
    assert.equal(seen, 3);
});

// Étape D, reprise D-0 (validation de l'étape C, réserve (c) ; ADR 0108) : un
// paramètre de REQUÊTE entier d'une commande est, lui aussi, un entier SÛR.
// « modify » de l'observatoire a un entier de requête REQUIS borné en bas
// seulement (`revision`, `minimum: 1`) ; une copie du contrat le rend
// FACULTATIF : absent, il n'est pas jugé ; présent et non sûr, refusé.
const optionalQueryIntegers = (contract) => {
    for (const operation of contract.operations)
        for (const parameter of operation.request.parameters ?? [])
            if (parameter.in === 'query' && parameter.type?.name === 'integer')
                parameter.required = false;
};

test('D-0 : un paramètre de requête entier d’une commande est un entier sûr, sinon invalid-input', async (t) => {
    let seen = 0;
    for (const [variant, edit] of [
        ['requis', undefined],
        ['facultatif', optionalQueryIntegers],
    ])
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const model = compiled(domain, edit).modify;
            const [action] = model.actions;
            const [integer] = action.transport.parameters.filter(
                (parameter) =>
                    parameter.in === 'query' &&
                    parameter.type.name === 'integer'
            );
            if (!integer) continue;
            seen++;
            assert.equal(integer.required, variant === 'requis', variant);
            assert.equal(integer.constraints?.maximum, undefined);
            const { base, request, validation } = await loadRendered(t, model);
            const validate = validation[`validate${base}Input`];
            const at = (value) => ({
                ...sampleCommandInput(model),
                [integer.source_field]: value,
            });
            for (const value of [1, 3, Number.MAX_SAFE_INTEGER])
                assert.deepEqual(
                    {
                        ...request[`build${base}Query`](validate(at(value))),
                    },
                    { [integer.name]: String(value) },
                    `${domain} ${variant} : entier de requête sûr ${value} admis`
                );
            for (const value of [
                2 ** 53,
                Number('9007199254740993'),
                1e21,
                Number.MAX_SAFE_INTEGER + 2,
            ])
                assert.throws(
                    () => validate(at(value)),
                    (error) =>
                        error?.name === 'ActionRequestFailure' &&
                        error.diagnostic.kind === 'invalid-input',
                    `${domain} ${variant} : entier de requête non sûr ${value} refusé`
                );
            if (variant === 'facultatif') {
                const { [integer.source_field]: _absent, ...absent } =
                    sampleCommandInput(model);
                void _absent;
                const label = `${domain} : entier de requête facultatif absent admis`;
                let built;
                assert.doesNotThrow(() => {
                    built = request[`build${base}Query`](validate(absent));
                }, label);
                assert.deepEqual({ ...built }, {}, label);
            }
        }
    // « modify » de l'observatoire, requis puis facultatif.
    assert.equal(seen, 2);
});

test('L-7-3 : corps typé aux noms du fil, facultatif absent omis', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = compiled(domain).modify;
        const { base, action, request } = await loadRendered(t, model);
        const sample = sampleCommandInput(model);
        const body = request[`build${base}Body`](sample);
        assert.deepEqual(
            body,
            Object.fromEntries(
                action.request_model.fields.map((field) => [
                    field.name,
                    sample[field.source_field],
                ])
            )
        );
        const optional = action.request_model.fields.find(
            (field) => !field.required
        );
        const { [optional.source_field]: _absent, ...partial } = sample;
        void _absent;
        assert.equal(
            Object.hasOwn(request[`build${base}Body`](partial), optional.name),
            false
        );
    }
});

test('L-7-3 : l’entrée est validée par les décodeurs bornés du contrat', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = compiled(domain).modify;
        const { base, action, validation } = await loadRendered(t, model);
        const validate = validation[`validate${base}Input`];
        // L'entrée d'exemple de la composition (donnée réelle du rendu) passe.
        const sample = sampleCommandInput(model);
        const validated = validate(sample);
        assert.ok(Object.isFrozen(validated));
        assert.equal(Object.getPrototypeOf(validated), null);
        assert.deepEqual(JSON.parse(JSON.stringify(validated)), sample);
        const field = (predicate) =>
            action.port.input.fields.find(predicate).name;
        const integer = field(
            (entry) => entry.type.name === 'integer' && entry.constraints
        );
        const bounded = action.port.input.fields.find(
            (entry) => entry.name === integer
        ).constraints;
        const nested = field((entry) =>
            ['model', 'array'].includes(entry.type.kind)
        );
        const required = field(
            (entry) => entry.required && entry.type.kind === 'primitive'
        );
        const cases = [
            ['clé inconnue', { ...sample, unknownKey: 'x' }],
            ['champ requis absent', { ...sample, [required]: undefined }],
            ['nul refusé', { ...sample, [required]: null }],
            ['texte pour un entier', { ...sample, [integer]: '3' }],
            ['entier non entier', { ...sample, [integer]: 1.5 }],
            [
                'borne du contrat',
                {
                    ...sample,
                    [integer]:
                        bounded.maximum === undefined
                            ? bounded.minimum - 1
                            : bounded.maximum + 1,
                },
            ],
            ['objet imbriqué ou tableau faux', { ...sample, [nested]: 'x' }],
            ['pas un objet', 'x'],
        ];
        if (domain === 'observatory')
            cases.push(
                ['valeur hors énumération', { ...sample, modeValue: 'other' }],
                ['texte trop court', { ...sample, labelValue: '' }],
                [
                    'mois invalide',
                    { ...sample, calibratedOnValue: '2000-13-01' },
                ],
                [
                    'jour invalide',
                    { ...sample, calibratedOnValue: '2000-02-30' },
                ],
                [
                    '29 février hors bissextile',
                    { ...sample, calibratedOnValue: '1999-02-29' },
                ],
                [
                    'date au format libre',
                    { ...sample, calibratedOnValue: '01/02/2000' },
                ],
                ['courriel invalide', { ...sample, contactValue: 'x' }],
                [
                    'trop d’éléments',
                    { ...sample, tagsValue: ['a', 'b', 'c', 'd', 'e'] },
                ],
                [
                    'uuid invalide',
                    { ...sample, instrumentId: 'not-an-identifier' },
                ],
                [
                    'champ imbriqué faux',
                    { ...sample, mountValue: { site: 'a', slot: 'x' } },
                ]
            );
        else
            cases.push(
                ...[
                    '2000-01-01',
                    '2000-02-30T10:00:00Z',
                    '2000-01-01T24:00:00Z',
                    '2000-01-01T10:60:00Z',
                    '2000-01-01T10:00:60Z',
                    '2000-01-01T10:00:00+24:00',
                    '2000-01-01T10:00:00',
                ].map((from) => [
                    `date et heure invalides ${from}`,
                    { ...sample, windowValue: { from, to: null } },
                ]),
                [
                    'élément de tableau faux',
                    { ...sample, accessoriesValue: [{ code: 'a', count: 1 }] },
                ],
                ['booléen attendu', { ...sample, notify: 'true' }]
            );
        for (const [label, input] of cases)
            rejectsInput(validate, input, `${domain} : ${label}`);
        // Formes valides du calendrier admises (bissextile, fraction, décalage).
        if (domain === 'observatory')
            validate({ ...sample, calibratedOnValue: '2000-02-29' });
        else
            validate({
                ...sample,
                windowValue: {
                    from: '2000-02-29T23:59:59.123456789+14:00',
                    to: '2000-12-31T00:00:00Z',
                },
            });
        // Nul admis là où le contrat l'admet ; facultatif omis admis.
        const nullable = action.port.input.fields.find(
            (entry) => entry.nullable
        );
        validate({ ...sample, [nullable.name]: null });
        const optional = action.port.input.fields.find(
            (entry) => !entry.required
        );
        const { [optional.name]: _omitted, ...withoutOptional } = sample;
        void _omitted;
        validate(withoutOptional);
    }
});

test('L-7-4 : succès sans corps, `null` ; un corps rendu est une réponse invalide', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const models = compiled(domain);
        for (const role of ['remove', 'archive', 'refresh']) {
            const { base, decoder, validation } = await loadRendered(
                t,
                models[role]
            );
            // L'entrée d'exemple de la composition est valide ici aussi.
            const sample = sampleCommandInput(models[role]);
            assert.deepEqual(
                JSON.parse(
                    JSON.stringify(validation[`validate${base}Input`](sample))
                ),
                sample
            );
            rejectsInput(
                validation[`validate${base}Input`],
                { ...sample, unexpected: true },
                `${domain} ${role} : clé inconnue`
            );
            const decode = decoder[`decode${base}Response`];
            assert.equal(decode(null), null);
            assert.equal(decode(undefined), null);
            for (const body of [{}, '', 0, [], { ok: true }])
                assert.throws(
                    () => decode(body),
                    (error) =>
                        error?.name === 'ActionRequestFailure' &&
                        error.diagnostic.kind === 'invalid-response',
                    `${domain} ${role} : ${JSON.stringify(body)}`
                );
        }
        // Le succès à corps décode le résultat projeté, figé.
        const modify = await loadRendered(t, models.modify);
        const { payload, expected } = sampleAnswer(modify.action);
        const result = modify.decoder[`decode${modify.base}Response`](payload);
        assert.ok(Object.isFrozen(result));
        assert.deepEqual({ ...result }, expected);
    }
});

for (const [stack, load] of [
    ['Angular', loadRenderedCommand],
    ['React', loadReactCommand],
]) {
    test(`${stack} : une réponse se lit malgré un champ que le contrat ne déclare pas`, async (t) => {
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const { action, base, decoder } = await load(
                t,
                compiled(domain).modify
            );
            const decode = decoder[`decode${base}Response`];
            const { payload, expected } = sampleAnswer(action);
            assert.deepEqual({ ...decode(payload) }, expected);
            for (const parent of [
                (body) => body,
                (body) => body[action.transport.envelope.data_field] ?? body,
            ]) {
                const body = structuredClone(payload);
                parent(body).ajout = { autre: ['type'] };
                assert.deepEqual({ ...decode(body) }, expected, domain);
            }
            // Un modèle publié avant cette règle garde la sienne.
            const before = compiled(domain).modify;
            before.actions[0].response_wire_model.unknown_fields = 'reject';
            const older = (await load(t, before)).decoder;
            assert.throws(() =>
                older[`decode${base}Response`]({ ...payload, ajout: 1 })
            );
            // Un champ déclaré et faux ferme toujours.
            const broken = structuredClone(payload);
            const data = broken[action.transport.envelope.data_field] ?? broken;
            for (const key of Object.keys(data)) data[key] = { faux: true };
            assert.throws(() => decode(broken));
            // Un refus du service garde son message.
            const failure = decoder[`decode${base}Failure`];
            const { message_pointer } = action.error_presentations.find(
                ({ status }) => status === 422
            );
            const refusal = { [message_pointer.slice(1)]: 'Non', errors: {} };
            const said = failure(422, refusal);
            assert.equal(said.message, 'Non');
            assert.deepEqual(failure(422, { ...refusal, trace: [1] }), said);
            // Le statut décide, le corps ne fait que l'expliquer : un membre
            // absent ou nul ne fait pas perdre la raison donnée.
            for (const errors of [undefined, null])
                assert.deepEqual(failure(422, { ...refusal, errors }), said);
            for (const body of [undefined, null, 'panne', [], {}]) {
                const silent = failure(422, body);
                assert.equal(silent.kind, 'request', String(body));
                assert.notEqual(silent.message, '');
                assert.equal(failure(401, body).kind, 'unauthenticated');
            }
        }
    });

    test(`${stack} : un 422 conserve chaque champ et chaque message textuel`, async (t) => {
        const model = compiled('observatory', ({ models }) => {
            const body = models.find(
                (m) => m.id === 'observatory-entity-update'
            );
            body.fields = Array.from({ length: 40 }, (_, i) => ({
                ...body.fields[0],
                name: `x${i}`,
            }));
        }).modify;
        const { decoder, base } = await load(t, model);
        const decode = (errors) =>
            decoder[`decode${base}Failure`](422, { message: 'err', errors });
        for (const [count, size] of [
            [32, 16],
            [33, 1],
            [1, 17],
            [40, 17],
        ]) {
            const errors = Object.fromEntries(
                Array.from({ length: count }, (_, i) => [
                    `x${i}`,
                    Array.from({ length: size }, (_, j) => `message ${i}/${j}`),
                ])
            );
            const result = decode(errors);
            assert.equal(result.kind, 'fields', `${count} × ${size}`);
            assert.equal(Object.keys(result.fields).length, count);
            for (const [wire, messages] of Object.entries(errors)) {
                const actual = result.fields[wire + 'Value'];
                assert.deepEqual(actual, messages);
                assert.ok(Object.isFrozen(actual));
            }
        }
        const message = 'é'.repeat(299) + '!';
        const long = decoder[`decode${base}Failure`](422, {
            message,
            errors: { x0: [message] },
        });
        assert.equal(long.message, message);
        assert.deepEqual(long.fields.x0Value, [message]);
        const invalid = decode({ x0: ['ok'], x1: [3] });
        assert.equal(invalid.kind, 'invalid-response');
        assert.deepEqual(Object.keys(invalid.fields), []);
    });
}
