// Lot 2, commit 7c (décision T-C2 du pilote, ADR 0108) : la frontière du
// jeton Bearer pour les chemins à paramètres, éprouvée sur le code RENDU (la
// projection de session et la validation d'une commande, TypeScript
// transpilé puis exécuté sous Node) :
// - R0 est UNE règle (core/path-parameter-value.mjs), rendue telle quelle
//   dans la session et dans la validation d'entrée de chaque commande ;
// - le jeu d'attaques du relecteur B (fixture neutre) : aucune fuite au sens
//   du navigateur, et exactement les requêtes attendues reçoivent le Bearer ;
// - la preuve CROISÉE : la validation d'une commande admet une valeur SI ET
//   SEULEMENT SI l'intercepteur reconnaît l'adresse construite (deux
//   domaines, valeurs nommées et 200 000 valeurs tirées à graine fixe) ;
// - C3 (segments forgés) et les contrôles de la base.
// La spec de pile Angular (`action-request-session.spec.ts`,
// `action-request-command.spec.ts`) éprouve le même code dans HttpClient.
import assert from 'node:assert/strict';
import test from 'node:test';

import ts from 'typescript';

import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import {
    PATH_PARAMETER_VALUE_SOURCE,
    PATH_TEMPLATE_MATCH_SOURCE,
    pathParameterValueAdmitted,
    pathSegmentRecognized,
} from './core/path-parameter-value.mjs';
import { renderAngularActionRequestV2 } from './renderers/angular-action-request-v2-renderer.mjs';
import { renderSessionProjection } from './renderers/angular-application-session-renderer.mjs';
import { sampleCommandInput } from './renderers/angular-page-composition-api.mjs';
import { pascalCase } from './renderers/shared.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import {
    API_BASE,
    ATTACKS,
    BEST_FIT_ADMITTED,
    DOCUMENT_URL,
    drawnValues,
    ENDPOINTS,
    EXPECTED_BEARER,
    FORGED_SEGMENTS,
    LEGITIMATE,
    NAMED_VALUES,
    PROTECTED_OPERATIONS,
    REFUSED_VALUES,
} from './test-support/bearer-boundary-attacks.mjs';
import { loadRenderedCommand } from './test-support/rendered-command-modules.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
    entityProtectedOperations,
} from './test-support/session-command-fixture.mjs';

import { renderOperationAccess } from './renderers/session-operation-access.mjs';
const projectionSource =
    renderSessionProjection() +
    renderOperationAccess(false).replace(
        "import {templateRequestMatches} from './session.projection';",
        ''
    );
const session = await import(
    'data:text/javascript;base64,' +
        Buffer.from(
            ts.transpileModule(projectionSource, {
                compilerOptions: {
                    target: ts.ScriptTarget.ES2022,
                    module: ts.ModuleKind.ESNext,
                },
            }).outputText
        ).toString('base64')
);

// Seul le banc parcourt les candidats pour réutiliser l’oracle historique.
// Chaque appel de la fonction du produit ne voit qu’une seule déclaration.
const declared = new WeakMap();
function matchesAny(url, method, operations, endpoints) {
    return operations.some((operation) => {
        if (!declared.has(operation))
            declared.set(operation, session.declareOperation(operation));
        return session.operationMatches(
            declared.get(operation),
            url,
            method,
            endpoints
        );
    });
}
const protectedAt = (method, url) =>
    matchesAny(url, method, PROTECTED_OPERATIONS, ENDPOINTS);

// Oracle de FUITE (B) : la cible telle que le NAVIGATEUR la résout (contre le
// document), instance stricte d'une opération protégée déclarée : même
// origine que la base, même méthode, littéraux égaux, chaque `{nom}` image
// exacte d'une valeur admise par R0 (fonctions de core, non rendues).
function strictInstance(method, url) {
    let target;
    try {
        target = new URL(url, DOCUMENT_URL);
    } catch {
        return false;
    }
    const base = new URL(API_BASE);
    if (target.origin !== base.origin) return false;
    return PROTECTED_OPERATIONS.some((operation) => {
        if (operation.method !== method) return false;
        const want = (base.pathname.replace(/\/$/, '') + operation.path).split(
            '/'
        );
        const got = target.pathname.split('/');
        return (
            want.length === got.length &&
            want.every((segment, index) =>
                /^\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(segment)
                    ? pathSegmentRecognized(got[index])
                    : segment === got[index]
            )
        );
    });
}

test('R0 : une seule règle, rendue telle quelle dans la session et la validation des commandes', async (t) => {
    assert.ok(
        projectionSource.includes(PATH_TEMPLATE_MATCH_SOURCE),
        'session : texte de core'
    );
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = entityCommandContract(domain);
        const definitions = entityCommandDefinitions(backend, domain);
        for (const role of COMMAND_ROLES) {
            const model = compileActionRequestV2ExecutionModel({
                definition: definitions[role],
                backendContractDocument: backend.document,
                backendContractUri: backend.uri,
            });
            const [action] = model.actions;
            const rendered = renderAngularActionRequestV2(
                model,
                {
                    services: {
                        [action.transport.service_id]: {
                            module: '@fixture/session',
                            token: 'FIXTURE_SERVICE',
                        },
                    },
                },
                { deferServiceAddress: true }
            ).files['src/validation.ts'];
            // Rendue avec un paramètre de chemin, jamais sans.
            const path = (action.transport.parameters ?? []).some(
                (parameter) => parameter.in === 'path'
            );
            assert.equal(
                rendered.includes(PATH_PARAMETER_VALUE_SOURCE),
                path,
                `${domain} ${role}`
            );
        }
        const { validation } = await loadRenderedCommand(
            t,
            compileActionRequestV2ExecutionModel({
                definition: definitions.relocate,
                backendContractDocument: backend.document,
                backendContractUri: backend.uri,
            })
        );
        // Non exportée : aucun conflit de noms entre bibliothèques.
        assert.deepEqual(Object.keys(validation), [
            `validate${pascalCase(`${domain}-relocate`)}Input`,
        ]);
    }
    for (const value of REFUSED_VALUES) {
        assert.equal(
            pathParameterValueAdmitted(value),
            false,
            JSON.stringify(value)
        );
        assert.equal(
            session.pathParameterValueAdmitted(value),
            false,
            JSON.stringify(value)
        );
    }
    for (const [, , value] of LEGITIMATE.filter(
        ([, , entry]) => entry !== null
    ))
        for (const rule of [
            pathParameterValueAdmitted,
            session.pathParameterValueAdmitted,
        ])
            assert.equal(rule(String(value)), true, String(value));
    // Les autres valeurs encodées que B mesurait admises restent admises.
    for (const value of ['...', '~u', '0', '1e+21', 'é', ' ', '#', '?', "a'b"])
        assert.equal(session.pathParameterValueAdmitted(value), true, value);
    // Limite écrite (ADR 0108, B-6) : ressemblances que NFKC ne replie pas,
    // admises et encodées ; elles ne sortent jamais de l'origine.
    for (const value of BEST_FIT_ADMITTED)
        for (const rule of [
            pathParameterValueAdmitted,
            session.pathParameterValueAdmitted,
        ])
            assert.equal(rule(value), true, `limite best-fit ${value}`);
});

test('jeu d’attaques de B : aucune fuite, exactement les requêtes attendues reçoivent le Bearer', () => {
    const bearer = new Set();
    for (const { family, method, url } of ATTACKS) {
        const verdict = protectedAt(method, url);
        assert.equal(typeof verdict, 'boolean', url);
        if (!verdict) continue;
        assert.ok(
            strictInstance(method, url),
            `FUITE (${family}) : ${method} ${JSON.stringify(url)}`
        );
        bearer.add(`${method} ${url}`);
    }
    assert.deepEqual([...bearer].sort(), [...EXPECTED_BEARER].sort());
    assert.equal(ATTACKS.length, 118);
});

test('requêtes légitimes rendues comme un client : toutes reçoivent le Bearer', () => {
    for (const [method, template, value] of LEGITIMATE) {
        const path =
            value === null
                ? template
                : template.replace(
                      /\{[A-Za-z_][A-Za-z0-9_]*\}/,
                      encodeURIComponent(String(value))
                  );
        const url = API_BASE.replace(/\/$/, '') + path;
        assert.equal(protectedAt(method, url), true, url);
    }
});

test('preuve croisée : la validation d’une commande admet une valeur ⇔ l’intercepteur reconnaît son adresse', async (t) => {
    const drawn = drawnValues();
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = entityCommandContract(domain);
        const model = compileActionRequestV2ExecutionModel({
            definition: entityCommandDefinitions(backend, domain).relocate,
            backendContractDocument: backend.document,
            backendContractUri: backend.uri,
        });
        const { base, action, request, validation } = await loadRenderedCommand(
            t,
            model
        );
        const parameters = action.transport.parameters;
        // La valeur éprouvée va au paramètre que le contrat ne borne pas en
        // longueur minimale : seule R0 peut la refuser ; l'autre reste fixe.
        const free = parameters.find(
            (parameter) => parameter.constraints?.min_length === undefined
        );
        assert.ok(free, domain);
        const operations = entityProtectedOperations(backend.contract, domain);
        const endpoint = {
            contract_id: backend.contract.contract.id,
            service_id: action.transport.service_id,
            base_url: `https://${domain}.example/api`,
        };
        const counterExamples = [];
        let admittedCount = 0;
        for (const value of [...NAMED_VALUES, ...drawn]) {
            const input = Object.fromEntries(
                parameters.map((parameter) => [
                    parameter.source_field,
                    parameter === free ? value : 'fixe-1',
                ])
            );
            let admitted = true;
            try {
                validation[`validate${base}Input`](input);
            } catch {
                admitted = false;
            }
            assert.equal(
                admitted,
                pathParameterValueAdmitted(value),
                `R0 à l’entrée (${domain}) : ${JSON.stringify(value)}`
            );
            if (!admitted) {
                // Une valeur refusée n'atteint jamais l'adresse.
                continue;
            }
            admittedCount++;
            const path = request[`build${base}Path`](input);
            assert.ok(path.includes(encodeURIComponent(value)));
            const url = [endpoint.base_url, path.replace(/^\//, '')].join('/');
            const bearer = matchesAny(
                url,
                action.transport.method,
                operations,
                [endpoint]
            );
            if (!bearer && counterExamples.length < 4)
                counterExamples.push(JSON.stringify(value));
        }
        // Sens réciproque : une adresse qui reçoit le Bearer vient d'une
        // valeur admise (C3) ; les valeurs refusées ne forment pas d'adresse
        // reconnue même encodées à la main.
        for (const value of REFUSED_VALUES) {
            let segment;
            try {
                segment = encodeURIComponent(value);
            } catch {
                continue;
            }
            const url = `${endpoint.base_url}${action.transport.path
                .replace(`{${free.name}}`, segment)
                .replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/, 'fixe-1')}`;
            assert.equal(
                matchesAny(url, action.transport.method, operations, [
                    endpoint,
                ]),
                false,
                JSON.stringify(value)
            );
        }
        assert.deepEqual(counterExamples, [], domain);
        assert.ok(admittedCount > 100000, `${domain} : ${admittedCount}`);
    }
});

test('C3 : un segment n’est reconnu que s’il est l’image exacte d’une valeur admise', () => {
    for (const [segment, image] of FORGED_SEGMENTS) {
        assert.equal(session.pathSegmentRecognized(segment), image, segment);
        assert.equal(
            protectedAt('GET', `${API_BASE}instruments/${segment}`),
            image,
            segment
        );
    }
    // Décodage invalide : refusé, jamais une exception.
    for (const segment of ['%', '%zz', '%c0%af', '%ed%a0%80', '%E0%A4%A'])
        assert.equal(session.pathSegmentRecognized(segment), false, segment);
});

test('contrôles de la base : une base hors règle ne donne jamais le Bearer', () => {
    const instance = `${API_BASE}instruments/42`;
    assert.equal(protectedAt('GET', instance), true);
    for (const base_url of [
        'ftp://api.example/v1.0/',
        'https://user@api.example/v1.0/',
        'https://user:secret@api.example/v1.0/',
        'https://:secret@api.example/v1.0/',
        'https://api.example/v1.0/?x=1',
        'https://api.example/v1.0/#x',
        'https://api.example/v1%2E0/',
        'https://api.example/v1\\0/',
        'pas une URL',
    ]) {
        const endpoints = [{ ...ENDPOINTS[0], base_url }];
        const url = instance.replace(API_BASE, base_url.replace(/[?#].*$/, ''));
        for (const candidate of new Set([instance, url]))
            assert.equal(
                matchesAny(candidate, 'GET', PROTECTED_OPERATIONS, endpoints),
                false,
                `${base_url} ${candidate}`
            );
    }
    // Point d'accès absent ou en double pour le service : aucun Bearer.
    for (const [label, endpoints] of [
        ['point d’accès absent', []],
        ['point d’accès en double', [ENDPOINTS[0], ENDPOINTS[0]]],
    ])
        assert.equal(
            matchesAny(instance, 'GET', PROTECTED_OPERATIONS, endpoints),
            false,
            label
        );
});

test('validation d’entrée : R0 s’applique à CHAQUE paramètre de chemin, jamais à la requête ni au corps', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = entityCommandContract(domain);
        const definitions = entityCommandDefinitions(backend, domain);
        const load = async (role) =>
            loadRenderedCommand(
                t,
                compileActionRequestV2ExecutionModel({
                    definition: definitions[role],
                    backendContractDocument: backend.document,
                    backendContractUri: backend.uri,
                })
            );
        const relocate = await load('relocate');
        const validate = relocate.validation[`validate${relocate.base}Input`];
        const fields = relocate.action.transport.parameters.map(
            (parameter) => parameter.source_field
        );
        const valid = Object.fromEntries(
            fields.map((field) => [field, 'ok-1'])
        );
        assert.deepEqual({ ...validate(valid) }, valid);
        for (const field of fields)
            for (const value of ['..', 'a/b', 'a;b'])
                assert.throws(
                    () => validate({ ...valid, [field]: value }),
                    (error) => error?.diagnostic?.kind === 'invalid-input',
                    `${domain} ${field} ${value}`
                );
        // Un texte de requête ou de corps n'est pas un segment de chemin.
        const modify = await load('modify');
        const sample = sampleCommandInput(modify.model);
        const text = modify.action.request_model.fields.find(
            (field) =>
                field.type.kind === 'primitive' &&
                field.type.name === 'string' &&
                !field.allowed_values &&
                field.format !== 'email' &&
                (field.constraints?.max_length ?? 64) >= 3
        );
        assert.ok(text, domain);
        assert.doesNotThrow(() =>
            modify.validation[`validate${modify.base}Input`]({
                ...sample,
                [text.source_field]: 'a/b',
            })
        );
    }
});
