import { withOperationAccess } from './session-operation-access.mjs';
// Lot 2, étape D, commit 12 (conception v1 § 4.6 ; ADR-0086 de l'atelier 1) : rendu
// REACT d'une lecture list-query v2 au profil EXTÉRIEUR, frère du rendu
// Angular (`angular-external-list-query.mjs`). Même modèle en entrée, mêmes
// cinq fichiers, mêmes rôles ; contenu React natif.
//
// - Modèles et décodeur : les renderers NEUTRES, tels quels (décodeur projeté
//   sur les champs lus ; erreurs natives tirées du module de session).
// - Source : `fetch` par le transport du socle (seul point de passage des
//   requêtes) ; une lecture PUBLIQUE part avec `skipAuth` ; l'adresse du
//   service est résolue à l'appel (absente : échec de statut 0, aucune
//   requête) ; chemin typé et règle R0 (`renderTypedRequestPath`), paramètres
//   de requête jugés par les mêmes lignes que l'Angular.
// - Façade : magasin lu par `useSyncExternalStore`. Même sémantique que la
//   ressource Angular : dernier appel gagnant (`AbortController`), époque de
//   session (une valeur d'un principal précédent est écartée, un changement
//   de session relance la lecture chargée), un échec EFFACE les lignes, une
//   lecture protégée vaut `idle` hors connexion et n'émet aucune requête,
//   données gelées, instantané identique tant que rien ne change.
import { EXTERNAL_QUERY_STATES } from '../core/list-query-external-profile.mjs';
import { isFileResult } from '../core/list-query-file.mjs';
import {
    assertListQueryV2RendererModel,
    renderListQueryV2Decoder,
    renderListQueryV2Models,
} from './list-query-v2-renderer-shared.mjs';
import { renderReactExternalFileRead } from './react-external-file-read.mjs';
import {
    JOIN_URL,
    QUERY_FAILURE_CLASS,
    REACT_JSON_ACCEPT,
    STORE_MEMBERS,
    facadeHook,
    renderRequestHelpers,
    requestUrlExpression,
    responseErrorClass,
    statusOfError,
} from './react-external-read-shared.mjs';
import { pascalCase } from './shared.mjs';

// Même motif que le schéma des liaisons d'hôte de session (rendu Angular).
const SESSION_MODULE =
    /^(?:[@A-Za-z0-9][@A-Za-z0-9._/-]*|(?:\.\/|(?:\.\.\/){1,8})[A-Za-z0-9][A-Za-z0-9._/-]*)$/;

const text = (value) => JSON.stringify(value);

function fail(message) {
    throw new Error(`react external list-query renderer: ${message}`);
}

function renderSource(query, binding) {
    const base = pascalCase(query.id);
    const readName = pascalCase(query.read_model.id);
    const isPage = query.transport.result.kind === 'page';
    const outputName =
        query.transport.result.kind === 'object'
            ? readName
            : isPage
              ? `${base}Page`
              : `readonly ${readName}[]`;
    const hasInput = query.port.input.kind === 'object';
    const inputName = `${base}Input`;
    const modelImports = [
        ...(hasInput ? [inputName] : []),
        isPage ? outputName : readName,
    ]
        .sort()
        .join(', ');
    const host = [
        ...(hasInput ? ['InvalidPayloadError'] : []),
        'type Socle',
        binding.token,
    ].join(', ');
    const helpers = renderRequestHelpers(query, inputName);
    return `${binding.access ?? ''}import { ${host} } from ${text(binding.module)};

import { decode${base}Response } from './${query.id}.decoder';
import type { ${modelImports} } from './models';

${JOIN_URL}
${helpers ? `\n${helpers}\n` : ''}
${responseErrorClass(base)}

export class ${base}Source {
    constructor(private readonly socle: Socle) {}

    // X4-sécurité-3 G3 : l'adresse du service est résolue à l'appel ; absente,
    // le résolveur lève (SESSION_ENDPOINT) : échec de statut 0, sans requête.
    async readAll(${hasInput ? `input: ${inputName}, ` : ''}signal?: AbortSignal): Promise<${outputName}> {
        const baseUrl = ${binding.token}(this.socle.session.endpoints);
        const {response,payload} = await this.socle.transport.requestJson(${requestUrlExpression(query)}, { method: 'GET', headers: { Accept: ${text(REACT_JSON_ACCEPT)} }, ${binding.access ? 'operation:operationAccess,' : ''}skipAuth: ${query.request_policy.authentication.mode === 'omit'}, signal });
        if (!response.ok) throw new ${base}ResponseError(response.status);
        // Comme HttpClient : un corps vide vaut \`null\` (le décodeur le
        // refuse) ; un corps qui n'est pas du JSON est un échec de statut.
        if(payload===undefined) throw new ${base}ResponseError(response.status);
        return decode${base}Response(payload);
    }
}
`;
}

// Façade d'une lecture (liste, page, page désignée, fiche).
export function renderReactQueryFacade(query, binding) {
    const base = pascalCase(query.id);
    const input = query.port.input.kind === 'object';
    const kind = query.transport.result.kind;
    const record = kind === 'object';
    const paged = kind === 'page';
    const row = pascalCase(query.read_model.id);
    const output = record ? row : paged ? `${base}Page` : `readonly ${row}[]`;
    const protectedQuery = query.request_policy.authentication.mode === 'host';
    const types = [
        paged ? `${base}Page` : row,
        ...(input ? [`${base}Input`] : []),
    ]
        .sort()
        .join(', ');
    const rowType = paged ? `${base}Page['items'][number]` : row;
    const snapshotFields = record
        ? `    readonly record: ${row} | undefined;`
        : `    readonly items: readonly ${rowType}[];
    readonly pagination: ${paged ? `Pick<${base}Page, 'currentPage' | 'lastPage' | 'pageSize' | 'totalItems'> | undefined` : 'undefined'};`;
    const view = record
        ? `        const record = value ?? retained;
        const state: ${base}State = ${protectedQuery ? "!this.session.connected() ? 'idle' : " : ''}this.status === 'resolved' ? record === undefined ? 'empty' : 'success' : this.status;
        return Object.freeze({ state, record, error, value });`
        : paged
          ? `        const page = value ?? retained;
        const items = page?.items ?? NO_ROWS;
        // Pagination sans les lignes, construite puis gelée (X5 C4, F-d).
        const pagination = page === undefined ? undefined : Object.freeze({ currentPage: page.currentPage, lastPage: page.lastPage, pageSize: page.pageSize, totalItems: page.totalItems });
        const state: ${base}State = ${protectedQuery ? "!this.session.connected() ? 'idle' : " : ''}this.status === 'resolved' ? items.length ? 'success' : 'empty' : this.status;
        return Object.freeze({ state, items, pagination, error, value });`
          : `        const items = value ?? retained ?? NO_ROWS;
        const state: ${base}State = ${protectedQuery ? "!this.session.connected() ? 'idle' : " : ''}this.status === 'resolved' ? items.length ? 'success' : 'empty' : this.status;
        return Object.freeze({ state, items, pagination: undefined, error, value });`;
    return `import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSocle, type ApplicationSession, type Socle } from ${text(binding.module)};
import { ${base}ResponseError, ${base}Source } from './${query.id}.source';
import type { ${types} } from './models';

${QUERY_FAILURE_CLASS}
export type ${base}State = ${EXTERNAL_QUERY_STATES.map((state) => `'${state}'`).join(' | ')};
export interface ${base}Snapshot {
    readonly state: ${base}State;
${snapshotFields}
    readonly error: SessionQueryFailure | undefined;
    readonly value: ${output} | undefined;
}
type Status = 'idle' | 'loading' | 'reloading' | 'resolved' | 'error';
interface Resolved { readonly epoch: number; readonly value: ${output} }
${
    record
        ? ''
        : `// Repli vide partagé et gelé (X5 C4, F-d) : jamais un tableau neuf mutable.
const NO_ROWS: readonly ${rowType}[] = Object.freeze([]);
`
}
${statusOfError(base)}

export class ${base}Facade {
    private readonly source: ${base}Source;
    private readonly session: ApplicationSession;
    // Lecture chargée : son entrée (relancée à chaque changement de session).
    private params: ${input ? `{ readonly input: ${base}Input }` : 'true'} | undefined;
    private status: Status = 'idle';
    private current: Resolved | undefined;
    private lastResolved: Resolved | undefined;
    private failure: SessionQueryFailure | undefined;
    private pending: AbortController | undefined;
    private cache: { readonly version: number; readonly epoch: number; readonly snapshot: ${base}Snapshot } | undefined;
${STORE_MEMBERS}
    constructor(socle: Socle) {
        this.source = new ${base}Source(socle);
        this.session = socle.session;
    }
    // Instantané gelé, le MÊME tant que ni la façade ni l'époque ne changent.
    readonly getSnapshot = (): ${base}Snapshot => {
        const epoch = this.session.epoch();
        const cache = this.cache;
        if (cache !== undefined && cache.version === this.version && cache.epoch === epoch) return cache.snapshot;
        const snapshot = this.view(epoch);
        this.cache = { version: this.version, epoch, snapshot };
        return snapshot;
    };
    private view(epoch: number): ${base}Snapshot {
        // Valeur de la session COURANTE seulement ; la dernière valeur résolue
        // reste montrée pendant un chargement, jamais après un échec.
        const current = this.current;
        const last = this.lastResolved;
        const failure = this.failure;
        const value = current !== undefined && current.epoch === epoch ? current.value : undefined;
        const retained = last !== undefined && last.epoch === epoch ? last.value : undefined;
        const error = failure !== undefined && failure.epoch === epoch ? failure : undefined;
${view}
    }
    // Un changement de session relance la lecture chargée (paramètres liés à
    // l'époque, comme la ressource Angular).
    private readonly onSession = (): void => {
        if (this.params === undefined) this.notify();
        else this.run('loading');
    };
    load(${input ? `input: ${base}Input` : ''}): void {
        this.params = ${input ? '{ input }' : 'true'};
        this.run('loading');
    }
    reload(): void {
        if (this.params !== undefined) this.run('reloading');
    }
    // Démontage : l'appel en cours est annulé ; la façade reste utilisable.
    dispose(): void {
        const pending = this.pending;
        if (pending === undefined) return;
        pending.abort();
        this.pending = undefined;
        this.status = this.current === undefined ? 'idle' : 'resolved';
        this.changed();
    }
    private run(kind: 'loading' | 'reloading'): void {
        this.pending?.abort();
        this.pending = undefined;
        const params = this.params;
        if (params === undefined${protectedQuery ? ' || !this.session.connected()' : ''}) {
            this.status = 'idle';
            this.current = undefined;
            this.failure = undefined;
            this.changed();
            return;
        }
        const epoch = this.session.epoch();
        const controller = new AbortController();
        this.pending = controller;
        this.status = kind;
        if (kind === 'loading') this.current = undefined;
        this.failure = undefined;
        this.changed();
        void this.source.readAll(${input ? 'params.input, ' : ''}controller.signal).then(
            (value) => {
                if (this.pending !== controller) return;
                this.pending = undefined;
                if (epoch !== this.session.epoch()) {
                    this.fail(new SessionQueryFailure(0, epoch));
                    return;
                }
                const resolved: Resolved = Object.freeze({ epoch, value });
                this.current = resolved;
                this.lastResolved = resolved;
                this.status = 'resolved';
                this.changed();
            },
            (error: unknown) => {
                if (this.pending !== controller) return;
                this.pending = undefined;
                this.fail(new SessionQueryFailure(statusOf(error), epoch));
            }
        );
    }
    // D-X5-6 : en échec, rien n'est retenu ; les lignes sont effacées.
    private fail(failure: SessionQueryFailure): void {
        this.current = undefined;
        this.lastResolved = undefined;
        this.failure = failure;
        this.status = 'error';
        this.changed();
    }
}

${facadeHook(base)}
`;
}

export function renderReactExternalListQuery(model, binding) {
    const query = assertListQueryV2RendererModel(model, 'react', {
        page: true,
        queryParameters: true,
        external: true,
    });
    if (
        !SESSION_MODULE.test(binding?.module ?? '') ||
        !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(binding?.token ?? '')
    ) {
        fail(`unsafe host binding for ${query.transport.service_id}`);
    }
    // Lecture de fichier : mêmes cinq fichiers.
    binding = withOperationAccess(
        binding,
        model.backend_contract,
        query,
        false
    );
    if (isFileResult(query.transport.result))
        return {
            files: renderReactExternalFileRead(query, binding),
            queryId: query.id,
        };
    const files = {
        'src/models.ts': renderListQueryV2Models(query, 'react'),
        [`src/${query.id}.decoder.ts`]: renderListQueryV2Decoder(
            query,
            'react',
            binding.module
        ),
        [`src/${query.id}.source.ts`]: renderSource(query, binding),
        [`src/${query.id}.facade.ts`]: renderReactQueryFacade(query, binding),
        'src/index.ts': `export * from './models';\nexport * from './${query.id}.decoder';\nexport * from './${query.id}.source';\nexport * from './${query.id}.facade';\n`,
    };
    return { files, queryId: query.id };
}
