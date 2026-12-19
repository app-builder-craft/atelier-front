// Lot 2, étape D, commit 12 (conception v1 § 4.6 et § 12.14 ligne 8) : rendu
// React des commandes extérieures, 1/2 : fichiers et pièces neutres
// partagées avec l'Angular, adresse, méthode, en-têtes, corps JSON et
// multipart, entrée refusée sans requête, base absente, succès sans corps et
// réponses invalides. Le TypeScript RENDU est transpilé puis EXÉCUTÉ sous
// Node avec un socle factice (\`test-support/react-command-modules.mjs\`) ; le
// typage, le lint et la pile React (jsdom) sont prouvés à part, dans un
// produit natif. Suite : \`react-action-request-facade.test.mjs\`.
import assert from 'node:assert/strict';
import test from 'node:test';

import { renderAngularActionRequestV2 } from './renderers/angular-action-request-v2-renderer.mjs';
import { sampleCommandInput } from './renderers/angular-page-composition-api.mjs';
import { renderReactActionRequestV2 } from './renderers/react-action-request-renderer.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { COMMAND_ROLES } from './test-support/session-command-fixture.mjs';
import {
    assertDiagnostic,
    empty,
    entityModels,
    expectedUrl,
    failureOf,
    fakeSocle,
    HOST,
    json,
    loadReactCommand,
    success,
    successWire,
    UUID,
    uploadModel,
} from './test-support/react-command-modules.mjs';

test('React C-0 : mêmes fichiers que le rendu Angular, pièces neutres identiques à l’octet', async () => {
    let compared = 0;
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const model of [
            ...Object.values(entityModels(domain)),
            uploadModel(domain),
        ]) {
            const [action] = model.actions;
            const options = { deferServiceAddress: true };
            const react = renderReactActionRequestV2(
                model,
                HOST(action),
                options
            ).files;
            const angular = renderAngularActionRequestV2(
                model,
                HOST(action),
                options
            ).files;
            assert.deepEqual(
                Object.keys(react).sort(),
                Object.keys(angular).sort(),
                `${action.id} : mêmes chemins, donc mêmes rôles`
            );
            for (const path of Object.keys(react))
                if (!/\.(source|facade)\.ts$/.test(path)) {
                    compared++;
                    assert.equal(
                        react[path],
                        angular[path],
                        `${action.id} ${path} : pièce neutre partagée`
                    );
                }
            for (const path of [
                `src/${action.id}.source.ts`,
                `src/${action.id}.facade.ts`,
            ])
                assert.doesNotMatch(
                    react[path],
                    /@angular|rxjs/,
                    `${action.id} ${path} : sans Angular ni RxJS`
                );
        }
    assert.ok(compared > 0);
});

test('React C-0 bis : le modèle 1.0 et une liaison d’hôte ouverte sont refusés, nommés', () => {
    const model = entityModels('observatory').modify;
    const [action] = model.actions;
    assert.throws(
        () =>
            renderReactActionRequestV2(
                { ...model, schema_version: '1.0.0' },
                HOST(action)
            ),
        /REACT_ACTION_REQUEST_VERSION/
    );
    assert.throws(
        () =>
            renderReactActionRequestV2(model, {
                services: {
                    [action.transport.service_id]: {
                        module: '@fixture/session',
                        token: 'FIXTURE_API_URL',
                        extra: true,
                    },
                },
            }),
        /missing closed host binding/
    );
});

test('React C-1 : adresse, méthode, en-têtes et corps de chaque commande étendue (deux domaines)', async (t) => {
    let seen = 0;
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [role, model] of Object.entries(entityModels(domain))) {
            const { action, Source } = await loadReactCommand(t, model);
            const input = sampleCommandInput(model);
            const { socle, calls } = fakeSocle(() => success(action));
            const label = `${domain} ${role}`;
            const { signal } = new AbortController();
            const result = await new Source(socle).submit(input, signal);
            assert.equal(calls.length, 1, `${label} : une requête`);
            const [{ url, init }] = calls;
            assert.equal(url, expectedUrl(action, input), `${label} : adresse`);
            assert.equal(
                init.method,
                action.transport.method,
                `${label} : méthode`
            );
            assert.equal(
                init.operation?.operation_id,
                init.skipAuth ? undefined : action.transport.operation_id
            );
            assert.equal(
                init.skipAuth,
                false,
                `${label} : opération protégée, jeton du transport`
            );
            assert.equal(init.signal, signal, `${label} : signal transmis`);
            const body = action.request_model.id !== null;
            assert.deepEqual(
                init.headers,
                body
                    ? {
                          Accept: 'application/json',
                          'Content-Type': 'application/json',
                      }
                    : { Accept: 'application/json' },
                `${label} : en-têtes`
            );
            if (body)
                assert.deepEqual(
                    JSON.parse(init.body),
                    Object.fromEntries(
                        action.request_model.fields
                            .filter(
                                (field) =>
                                    input[field.source_field] !== undefined
                            )
                            .map((field) => [
                                field.name,
                                input[field.source_field],
                            ])
                    ),
                    `${label} : corps aux noms du fil`
                );
            else assert.equal(init.body, undefined, `${label} : aucun corps`);
            if (action.result_model) {
                const { wire } = successWire(action);
                assert.ok(Object.isFrozen(result), `${label} : résultat gelé`);
                assert.deepEqual(
                    { ...result },
                    Object.fromEntries(
                        action.result_model.fields.map((field) => [
                            field.name,
                            wire[field.source_field],
                        ])
                    ),
                    `${label} : résultat décodé`
                );
            } else assert.equal(result, null, `${label} : succès sans corps`);
            seen++;
        }
    assert.equal(seen, COMMAND_ROLES.length * SESSION_FIXTURE_DOMAINS.length);
});

test('React C-2 : un paramètre de requête facultatif absent n’est pas envoyé', async (t) => {
    let seen = 0;
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [role, model] of Object.entries(entityModels(domain))) {
            const { action, Source } = await loadReactCommand(t, model);
            const optional = (action.transport.parameters ?? []).filter(
                (entry) => entry.in === 'query' && !entry.required
            );
            if (!optional.length) continue;
            seen++;
            const input = { ...sampleCommandInput(model) };
            for (const entry of optional) delete input[entry.source_field];
            const { socle, calls } = fakeSocle(() => success(action));
            await new Source(socle).submit(input);
            const sent = new URL(calls[0].url).searchParams;
            for (const entry of optional)
                assert.equal(
                    sent.has(entry.name),
                    false,
                    `${domain} ${role} : ${entry.name} absent, non envoyé`
                );
            assert.equal(calls[0].url, expectedUrl(action, input));
        }
    assert.ok(seen >= 2, 'au moins un facultatif par domaine');
});

test('React C-3 : corps multipart, FormData natif sans Content-Type posé', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = uploadModel(domain);
        const { action, Source } = await loadReactCommand(t, model);
        const file = new File(['bytes'], 'scan.png', { type: 'image/png' });
        const input = {};
        for (const parameter of action.transport.parameters)
            input[parameter.source_field] =
                parameter.type.name === 'uuid' ? UUID : 7;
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
        const { socle, calls } = fakeSocle(() => success(action));
        await new Source(socle).submit(input);
        const { init } = calls[0];
        assert.ok(init.body instanceof FormData, `${domain} : corps FormData`);
        assert.deepEqual(
            init.headers,
            { Accept: 'application/json' },
            `${domain} : aucun Content-Type posé à la main`
        );
        const sent = [...init.body.values()].filter(
            (value) => value instanceof Blob
        );
        assert.ok(
            sent.some((value) => value.name === 'scan.png'),
            `${domain} : fichier envoyé avec son nom`
        );
    }
});

test('React C-4 : entrée invalide → invalid-input, SANS requête (R0, entiers sûrs, clé inconnue)', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const models = entityModels(domain);
        const cases = [];
        const relocate = await loadReactCommand(t, models.relocate);
        for (const parameter of relocate.action.transport.parameters.filter(
            (entry) => entry.in === 'path'
        ))
            for (const value of ['..', 'a/b', '50%', ''])
                cases.push([
                    relocate,
                    {
                        ...sampleCommandInput(models.relocate),
                        [parameter.source_field]: value,
                    },
                    `relocate ${parameter.name} R0 ${JSON.stringify(value)}`,
                ]);
        const modify = await loadReactCommand(t, models.modify);
        for (const parameter of modify.action.transport.parameters.filter(
            (entry) => entry.type.name === 'integer'
        ))
            cases.push([
                modify,
                {
                    ...sampleCommandInput(models.modify),
                    [parameter.source_field]: 2 ** 53,
                },
                `modify ${parameter.in} ${parameter.name} entier non sûr`,
            ]);
        cases.push([
            modify,
            { ...sampleCommandInput(models.modify), inconnue: true },
            'modify clé inconnue',
        ]);
        for (const [command, input, label] of cases) {
            const { socle, calls } = fakeSocle(() => success(command.action));
            const error = await failureOf(
                new command.Source(socle).submit(input)
            );
            assertDiagnostic(error, 'invalid-input', 0, `${domain} ${label}`);
            assert.equal(
                calls.length,
                0,
                `${domain} ${label} : aucune requête`
            );
        }
    }
});

test('React C-5 : base du service absente → transport, sans requête, avant toute validation', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = entityModels(domain).modify;
        const { action, Source } = await loadReactCommand(t, model);
        for (const [input, label] of [
            [sampleCommandInput(model), 'entrée valide'],
            [
                { ...sampleCommandInput(model), inconnue: true },
                'entrée invalide',
            ],
        ]) {
            const { socle, calls } = fakeSocle(() => success(action), {
                endpoints: [],
            });
            const error = await failureOf(new Source(socle).submit(input));
            assertDiagnostic(
                error,
                'transport',
                0,
                `${domain} ${label} : base absente`
            );
            assert.equal(
                calls.length,
                0,
                `${domain} ${label} : aucune requête`
            );
        }
    }
});

// Un 204 ne peut pas porter de corps (le constructeur de \`Response\` le
// refuse, comme le navigateur) : le corps inattendu est éprouvé sous un
// autre statut de succès.
test('React C-6 : succès sans corps null ; autre statut de succès, avec ou sans corps, corps illisible : réponse invalide', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const models = entityModels(domain);
        const remove = await loadReactCommand(t, models.remove);
        const input = sampleCommandInput(models.remove);
        const status = remove.action.transport.success_response_status;
        assert.equal(
            await new remove.Source(
                fakeSocle(() => empty(status)).socle
            ).submit(input),
            null,
            `${domain} : 204 → null`
        );
        for (const [response, code, label] of [
            [
                () => json({ unexpected: true }, 200),
                200,
                'autre statut de succès, avec corps',
            ],
            [() => empty(200), 200, 'autre statut de succès, sans corps'],
        ]) {
            const error = await failureOf(
                new remove.Source(fakeSocle(response).socle).submit(input)
            );
            assertDiagnostic(
                error,
                'invalid-response',
                code,
                `${domain} remove : ${label}`
            );
        }
        const modify = await loadReactCommand(t, models.modify);
        const unreadable = await failureOf(
            new modify.Source(
                fakeSocle(
                    () =>
                        new Response('pas du json', {
                            status: modify.action.transport
                                .success_response_status,
                        })
                ).socle
            ).submit(sampleCommandInput(models.modify))
        );
        assertDiagnostic(
            unreadable,
            'invalid-response',
            modify.action.transport.success_response_status,
            `${domain} modify : corps de succès illisible`
        );
    }
});
