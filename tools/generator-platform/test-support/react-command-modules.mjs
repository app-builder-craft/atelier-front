// Lot 2, étape D, commit 12 : aides des tests du rendu React des commandes
// extérieures (\`react-action-request-render.test.mjs\`,
// \`react-action-request-facade.test.mjs\`). Le TypeScript RENDU est transpilé
// en modules ES dans un dossier temporaire et chargé sous Node, avec un module
// de session factice et React réduit aux hooks de la façade ; le socle factice
// enregistre \`url\` et \`init\` de chaque appel et rend des \`Response\`
// natives.
import { operationModule, requestJson } from './fake-json-transport.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { compileActionRequestV2ExecutionModel } from '../core/action-request-v2-compiler.mjs';
import { renderReactActionRequestV2 } from '../renderers/react-action-request-renderer.mjs';
import { pascalCase } from '../renderers/shared.mjs';
import {
    COMMAND_ROLES,
    entityCommandContract,
    entityCommandDefinitions,
} from './session-command-fixture.mjs';
import { entityFileDefinitions } from './session-file-fixture.mjs';

export const SERVICE = 'fixture-service';
export const BASE = 'https://api.example.test/v1/';
export const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';
export const HOST = (action) => ({
    services: {
        [action.transport.service_id]: {
            module: '@fixture/session',
            token: 'FIXTURE_API_URL',
        },
    },
});

// Module de session factice : `SessionFailure`, résolveur de base du service
// (mêmes refus que le socle : une seule liaison), `useSocle`.
const SESSION_STUB = `export class SessionFailure extends Error {
    constructor(code) { super('La session ne peut pas être utilisée.'); this.name = 'SessionFailure'; this.code = code; }
}
export const FIXTURE_API_URL = (endpoints) => {
    const bound = endpoints.filter((endpoint) => endpoint.service_id === ${JSON.stringify(SERVICE)});
    if (bound.length !== 1) throw new SessionFailure('SESSION_ENDPOINT');
    return bound[0].base_url.replace(/\\/$/, '');
};
export const useSocle = () => globalThis.reactCommandSocle;
`;
// React réduit aux trois hooks de la façade (le rendu des composants est
// éprouvé par la pile React, sous jsdom).
const REACT_STUB = `export const useState = (initial) => [typeof initial === 'function' ? initial() : initial, () => undefined];
export const useSyncExternalStore = (subscribe, getSnapshot) => getSnapshot();
export const useEffect = () => undefined;
`;

const transpile = (source) =>
    ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
        reportDiagnostics: false,
    }).outputText;

// Rendu React d'une commande, transpilé en modules ES dans un dossier
// temporaire ; rend la source, la façade, l'index et le module de session.
export async function loadReactCommand(t, model, options = {}) {
    const [action] = model.actions;
    const rendered = renderReactActionRequestV2(model, HOST(action), {
        deferServiceAddress: true,
        ...options,
    });
    const root = await mkdtemp(join(tmpdir(), 'react-command-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(join(root, 'operation-access.mjs'), operationModule);
    await writeFile(join(root, 'session.mjs'), SESSION_STUB);
    await writeFile(join(root, 'react.mjs'), REACT_STUB);
    for (const [path, content] of Object.entries(rendered.files)) {
        const target = join(root, path.replace(/\.ts$/, '.mjs'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(
            target,
            transpile(content)
                .replace(/from '(\.\/[^']+)'/g, "from '$1.mjs'")
                .replace(
                    /from (['"])@fixture\/session\/operation-access\1/g,
                    "from '../operation-access.mjs'"
                )
                .replaceAll("from '@fixture/session'", "from '../session.mjs'")
                .replaceAll("from 'react'", "from '../react.mjs'")
        );
    }
    const load = (path) =>
        import(pathToFileURL(join(root, `${path}.mjs`)).href);
    const base = pascalCase(action.id);
    const index = await load('src/index');
    return {
        base,
        action,
        files: rendered.files,
        index,
        session: await load('session'),
        decoder: await load(`src/${action.id}.decoder`),
        Source: index[`${base}Source`],
        Facade: index[`${base}Facade`],
    };
}

// Socle factice : `respond` rend la réponse (ou la promesse) de chaque appel.
export function fakeSocle(respond, { endpoints } = {}) {
    const calls = [];
    let epoch = 0;
    const socle = {
        session: {
            endpoints: endpoints ?? [
                {
                    contract_id: 'fixture-contract',
                    service_id: SERVICE,
                    base_url: BASE,
                },
            ],
            epoch: () => epoch,
            connected: () => true,
        },
        transport: {
            requestJson,
            async request(url, init) {
                calls.push({ url, init });
                return respond({ url, init, index: calls.length });
            },
        },
    };
    return {
        socle,
        calls,
        changeEpoch() {
            epoch += 1;
        },
    };
}
export const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
export const empty = (status) => new Response(null, { status });

export function entityModels(domain) {
    const backend = entityCommandContract(domain);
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
export function uploadModel(domain) {
    const backend = entityCommandContract(domain);
    return compileActionRequestV2ExecutionModel({
        definition: entityFileDefinitions(backend, domain).attach,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
    });
}

// Adresse attendue, écrite ICI (gabarit du contrat, segments encodés,
// paramètres de requête présents dans l'ordre du modèle) : jamais lue dans le
// code rendu.
export function expectedUrl(action, input) {
    const parameters = action.transport.parameters ?? [];
    const path = action.transport.path.replace(/\{([^}]+)\}/g, (_, name) =>
        encodeURIComponent(
            String(
                input[
                    parameters.find(
                        (entry) => entry.in === 'path' && entry.name === name
                    ).source_field
                ]
            )
        )
    );
    const query = new URLSearchParams(
        parameters
            .filter(
                (entry) =>
                    entry.in === 'query' &&
                    input[entry.source_field] !== undefined
            )
            .map((entry) => [entry.name, String(input[entry.source_field])])
    ).toString();
    return `${BASE.replace(/\/$/, '')}${path}${query ? `?${query}` : ''}`;
}
export function successWire(action) {
    const wire = Object.fromEntries(
        (action.response_wire_model?.fields ?? []).map((field) => [
            field.name,
            field.type.name === 'uuid'
                ? UUID
                : field.type.name === 'integer'
                  ? 3
                  : field.type.name === 'boolean'
                    ? true
                    : 'abc',
        ])
    );
    const envelope = action.transport.envelope;
    return {
        wire,
        body:
            envelope?.kind === 'object'
                ? {
                      [envelope.error_field]: false,
                      [envelope.message_field]: 'OK',
                      [envelope.data_field]: wire,
                  }
                : wire,
    };
}
export const success = (action) =>
    action.result_model
        ? json(
              successWire(action).body,
              action.transport.success_response_status
          )
        : empty(action.transport.success_response_status);
export const failureOf = (promise) =>
    promise.then(
        () => undefined,
        (error) => error
    );
export const outcomeOf = (promise) =>
    promise.then(
        (value) => ({ value }),
        (error) => ({ error })
    );
export function assertDiagnostic(error, kind, status, label) {
    assert.equal(error?.name, 'ActionRequestFailure', `${label} : échec nommé`);
    assert.equal(error.diagnostic.kind, kind, label);
    assert.equal(error.diagnostic.status, status, `${label} : statut`);
}

// Réponses tenues en attente, rendues à la demande du test.
export function deferredSocle(options) {
    const pending = [];
    const fake = fakeSocle(
        ({ init }) => new Promise((resolve) => pending.push({ resolve, init })),
        options
    );
    return { ...fake, pending };
}
export const settle = () => new Promise((resolve) => setImmediate(resolve));
