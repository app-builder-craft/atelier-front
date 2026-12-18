// Lot 2, étape D, commit 12 : banc d'exécution des LECTURES React rendues,
// sous Node (lu par `react-list-query-render.test.mjs` et
// `react-file-read-render.test.mjs`). Le TypeScript rendu est transpilé, le
// module de session et React remplacés par des bouchons ; un socle factice
// pilote la session (époque, connexion) et retient chaque requête du
// transport, dont le test décide la réponse.
import { operationModule, requestJson } from './fake-json-transport.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { compileListQueryV2ExecutionModel } from '../core/list-query-v2-compiler.mjs';
import { renderReactExternalListQuery } from '../renderers/react-external-list-query.mjs';
import { pascalCase } from '../renderers/shared.mjs';
import { createApplicationSessionFixture } from './application-session-fixture.mjs';
import { entityCommandContract } from './session-command-fixture.mjs';
import { entityReadDefinitions } from './session-entity-read-fixture.mjs';
import { bytesOf } from './session-fixture-contract.mjs';
import { entityFileDefinitions } from './session-file-fixture.mjs';

export const BINDING = Object.freeze({
    module: '@fixture/session',
    token: 'FIXTURE_SERVICE',
});
export const BASE = 'https://api.example.test/v2';
export const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';

// Module de session factice : les erreurs natives et le résolveur de base ;
// les hooks ne sont pas appelés sous Node.
const SESSION_STUB = `export class InvalidPayloadError extends Error {
    constructor(path, expected) { super(path + ' ' + expected); this.name = 'InvalidPayloadError'; this.path = path; this.expected = expected; }
}
export class ServerResponseError extends Error {
    constructor(message) { super(message); this.name = 'ServerResponseError'; }
}
export function FIXTURE_SERVICE(endpoints) {
    if (endpoints.length !== 1) throw new Error('SESSION_ENDPOINT');
    return endpoints[0].base_url;
}
export function useSocle() { throw new Error('hook hors de React'); }
`;
const REACT_STUB = `const none = () => { throw new Error('hook hors de React'); };
export const useEffect = none, useState = none, useSyncExternalStore = none;
`;

const transpile = (source) =>
    ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
        reportDiagnostics: false,
    }).outputText;

// Fichiers rendus → modules `.mjs` d'un dossier temporaire : le module de
// session et React par leurs bouchons, les imports relatifs en `.mjs`.
async function loadModules(t, files) {
    const root = await mkdtemp(join(tmpdir(), 'react-read-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(join(root, 'operation-access.mjs'), operationModule);
    await writeFile(join(root, 'session.mjs'), SESSION_STUB);
    await writeFile(join(root, 'react.mjs'), REACT_STUB);
    const modules = {};
    for (const [path, content] of Object.entries(files)) {
        const name = path.replace(/^src\//, '').replace(/\.ts$/, '');
        const code = transpile(content)
            .replace(
                /from (['"])@fixture\/session\/operation-access\1/g,
                "from './operation-access.mjs'"
            )
            .replace(/from (['"])@fixture\/session\1/g, "from './session.mjs'")
            .replace(/from (['"])react\1/g, "from './react.mjs'")
            .replace(/from (['"])\.\/([^'"]+?)\1/g, (_, quote, target) =>
                target.endsWith('.mjs')
                    ? `from './${target}'`
                    : `from './${target}.mjs'`
            );
        await writeFile(join(root, `${name}.mjs`), code);
        modules[name] = pathToFileURL(join(root, `${name}.mjs`)).href;
    }
    const loaded = {};
    for (const [name, url] of Object.entries(modules))
        loaded[name] = await import(url);
    return loaded;
}

export async function renderedRead(t, model) {
    const { files, queryId } = renderReactExternalListQuery(model, BINDING);
    const modules = await loadModules(t, files);
    const base = pascalCase(queryId);
    return {
        query: model.queries[0],
        files,
        base,
        Facade: modules[`${queryId}.facade`][`${base}Facade`],
        facadeModule: modules[`${queryId}.facade`],
    };
}

// Socle factice : session pilotable, transport qui retient chaque requête
// (url, init) et la laisse en attente ; l'abandon rejette comme `fetch`.
export function fakeSocle({ connected = true, endpoints = undefined } = {}) {
    const listeners = new Set();
    let epoch = 0;
    let isConnected = connected;
    const session = {
        endpoints: endpoints ?? [
            { contract_id: 'contract', service_id: 'service', base_url: BASE },
        ],
        epoch: () => epoch,
        connected: () => isConnected,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        change(next = isConnected) {
            epoch++;
            isConnected = next;
            for (const listener of [...listeners]) listener();
        },
        listeners: () => listeners.size,
    };
    const calls = [];
    const transport = {
        requestJson,
        request(url, init) {
            return new Promise((resolve, reject) => {
                const call = { url, init, resolve, reject, aborted: false };
                init.signal?.addEventListener('abort', () => {
                    call.aborted = true;
                    reject(new DOMException('aborted', 'AbortError'));
                });
                calls.push(call);
            });
        },
    };
    return { socle: { session, transport }, session, calls };
}

// Toutes les tâches en attente (promesses, lecture du corps) sont finies.
export const settle = async () => {
    for (let index = 0; index < 4; index++)
        await new Promise((done) => setImmediate(done));
};
export const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

// Modèles des lectures : « catalogue » (page usuelle ou liste) et les
// lectures d'entité (fiche, liste à paramètres, page désignée) ; `edit`
// retouche une copie du contrat d'entité.
function entityBackend(domain, edit = undefined) {
    const base = entityCommandContract(domain);
    if (!edit) return base;
    const contract = structuredClone(base.contract);
    edit(contract, domain);
    const document = bytesOf(contract);
    return {
        ...base,
        contract,
        document,
        sha256: createHash('sha256').update(document).digest('hex'),
    };
}
const compile = (backend, definition) =>
    compileListQueryV2ExecutionModel({
        definition,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
        profile: 'external',
    });
export function entityReads(domain, edit = undefined) {
    const backend = entityBackend(domain, edit);
    return Object.fromEntries(
        Object.entries(entityReadDefinitions(backend, domain)).map(
            ([role, definition]) => [role, compile(backend, definition)]
        )
    );
}
export const fileRead = (domain) => {
    const backend = entityBackend(domain);
    return compile(backend, entityFileDefinitions(backend, domain).retrieve);
};
export async function catalogue(t, domain) {
    const fixture = await createApplicationSessionFixture({ domain });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    return fixture.queryModel;
}
export const publicBrowse = (contract, domain) => {
    contract.operations.find(
        (operation) => operation.id === `${domain}-browse`
    ).access = { mode: 'public', security_scheme_ids: [], permissions: [] };
};

// Entrée valide d'une lecture, et l'adresse attendue : chemin du contrat,
// segments encodés, paramètres de requête fournis dans l'ordre du contrat.
// Texte admis par R0 et encodé (`site%201`).
const VALID = { uuid: UUID, string: 'site 1', integer: 7, boolean: true };
export function validInput(query) {
    const input = {};
    for (const parameter of query.transport.parameters)
        input[parameter.source_field] =
            parameter.in === 'query' && parameter.type.name === 'integer'
                ? 3
                : VALID[parameter.type.name];
    return query.port.input.kind === 'object' ? input : undefined;
}
export function expectedUrl(query, input) {
    let path = query.transport.path;
    const search = [];
    for (const parameter of query.transport.parameters) {
        if (input[parameter.source_field] === undefined) continue;
        const value = String(input[parameter.source_field]);
        if (parameter.in === 'path')
            path = path.replace(
                `{${parameter.name}}`,
                encodeURIComponent(value)
            );
        else
            search.push(
                `${encodeURIComponent(parameter.name)}=${encodeURIComponent(value)}`
            );
    }
    return `${BASE}/${path.replace(/^\//, '')}${search.length ? `?${search.join('&')}` : ''}`;
}
// Réponse valide sans aucune ligne, pour chaque forme de liste.
export function emptied(query, sample) {
    const { envelope, result } = query.transport;
    const clear = (data) => {
        if (Array.isArray(data)) return [];
        if (result.items_pointer !== undefined) {
            const copy = structuredClone(data);
            const tokens = result.items_pointer.slice(1).split('/');
            let node = copy;
            for (const token of tokens.slice(0, -1)) node = node[token];
            node[tokens.at(-1)] = [];
            return copy;
        }
        return { ...data, [result.items_field]: [] };
    };
    return envelope.kind === 'object'
        ? {
              ...sample,
              [envelope.data_field]: clear(sample[envelope.data_field]),
          }
        : clear(sample);
}

export async function readsOf(t, domain) {
    return { catalogue: await catalogue(t, domain), ...entityReads(domain) };
}

// Aide d'enregistrement : la page n'a pas de `document` sous Node ; un lien
// factice compte les clics.
export function fakeDocument(t) {
    const links = [];
    const previous = globalThis.document;
    globalThis.document = {
        createElement(tag) {
            assert.equal(tag, 'a');
            const link = {
                clicks: 0,
                click() {
                    this.clicks++;
                },
            };
            links.push(link);
            return link;
        },
    };
    t.after(() => {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    });
    return links;
}
export const fileResponse = (query, type = query.transport.media_type) =>
    new Response(new Blob(['%']), {
        status: query.transport.success_response_status,
        headers: {
            'Content-Type': type,
            'Content-Disposition':
                "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.bin",
        },
    });
