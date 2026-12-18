import { angularSocleMessage } from './angular-external-texts.mjs';
// Lot 2, étape C, commit 9 (conception v1 § 4.4 point 5, § 12.7 ; remise de
// l'étape C, L-9-3) : rendu Angular d'une lecture de FICHIER au profil
// extérieur. Mêmes cinq fichiers qu'une lecture (modèles, décodeur, source,
// façade, index), donc même plan d'artefacts.
//
// - Source : `GET` au chemin du contrat (paramètres typés, règle R0),
//   `responseType: 'blob'`, réponse entière ; contexte HTTP de la session.
// - Décodeur : statut du contrat, corps `Blob`, essence du type de média
//   égale à celle du contrat ; nom tiré de `Content-Disposition` par la
//   règle unique de `core/content-disposition.mjs`, rendue telle quelle.
//   Sortie gelée `{ blob, fileName }`.
// - Façade : `save(entrée)` télécharge puis ENREGISTRE par l'aide du socle
//   (`saveDownloadedFile` : URL `blob:` et lien `download`, puis
//   révocation) ; l'interface ne touche pas la navigation. Même époque de
//   session qu'une lecture ; un nouvel appel remplace l'appel en cours, la
//   destruction l'annule ; un fichier d'un principal précédent n'est jamais
//   enregistré.
import { CONTENT_DISPOSITION_SOURCE } from '../core/content-disposition.mjs';
import { EXTERNAL_FILE_STATES } from '../core/list-query-controller.mjs';
import { renderRequestParams } from './angular-list-query-v2-renderer.mjs';
import {
    renderInputInterface,
    renderListQueryV2RequestPath,
} from './list-query-v2-renderer-shared.mjs';
import { pascalCase } from './shared.mjs';

const text = (value) => JSON.stringify(value);

function renderModels(query) {
    const base = pascalCase(query.id);
    const input =
        query.port.input.kind === 'object'
            ? `\n\n${renderInputInterface(query, 'angular')}`
            : '';
    return `// Fichier téléchargé : son contenu, et son nom tiré de Content-Disposition
// (\`null\` sans nom exploitable).
export interface ${base}File {
    readonly blob: Blob;
    readonly fileName: string | null;
}${input}
`;
}

function renderDecoder(query, sessionModule) {
    const base = pascalCase(query.id);
    const mediaType = query.transport.media_type.toLowerCase();
    return `import { InvalidPayloadError } from ${text(sessionModule)};

import type { ${base}File } from './models';

// Nom d'un fichier tiré de Content-Disposition (RFC 6266, RFC 8187) : règle
// unique de l'atelier, rendue telle quelle.
${CONTENT_DISPOSITION_SOURCE}

// Réponse entière d'un téléchargement (\`HttpResponse<Blob>\` en est une).
export interface ${base}Response {
    readonly status: number;
    readonly body: Blob | null;
    readonly headers: { get(name: string): string | null };
}

// Statut et type de média du contrat ; sortie gelée.
export function decode${base}Response(response: ${base}Response): ${base}File {
    const blob = response.body;
    if (response.status !== ${query.transport.success_response_status} || !(blob instanceof Blob))
        throw new InvalidPayloadError('$', 'file');
    const mediaType = (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (mediaType !== ${text(mediaType)}) throw new InvalidPayloadError('$', ${text(mediaType)});
    return Object.freeze({ blob, fileName: dispositionFileName(response.headers.get('Content-Disposition') ?? '') });
}
`;
}

function renderSource(query, binding) {
    const base = pascalCase(query.id);
    const inputName = `${base}Input`;
    const hasInput = query.port.input.kind === 'object';
    const hasPath = query.transport.parameters.some(
        (parameter) => parameter.in === 'path'
    );
    const hasQuery = query.transport.parameters.some(
        (parameter) => parameter.in === 'query'
    );
    const requestHelpers = hasPath
        ? hasQuery
            ? `${renderListQueryV2RequestPath(query, inputName, true)}\n\n${renderRequestParams(query, inputName, false)}`
            : renderListQueryV2RequestPath(query, inputName, true)
        : hasQuery
          ? renderRequestParams(query, inputName)
          : '';
    const http = [
        'HttpClient',
        'HttpContext',
        'HttpErrorResponse',
        ...(hasQuery ? ['HttpParams'] : []),
    ].join(', ');
    const host = [
        ...(hasInput ? ['InvalidPayloadError'] : []),
        'SKIP_AUTH',
        binding.token,
    ].join(', ');
    const path = hasPath ? 'requestPath(input)' : text(query.transport.path);
    return `import { ${http} } from '@angular/common/http';
import { Injector, Service, inject } from '@angular/core';
${binding.access ?? ''}import { ${host} } from ${text(binding.module)};
import { defer, map, throwError, type Observable } from 'rxjs';

import { decode${base}Response } from './${query.id}.decoder';
import type { ${[`${base}File`, ...(hasInput ? [inputName] : [])].join(', ')} } from './models';

function joinUrl(baseUrl: string, path: string): string {
    return [baseUrl.replace(/\\/$/, ''), path.replace(/^\\//, '')].join('/');
}
${requestHelpers ? `\n${requestHelpers}\n` : ''}
@Service({ autoProvided: false })
export class ${base}Source {
    private readonly http = inject(HttpClient);
    private readonly injector = inject(Injector);

    download(${hasInput ? `input: ${inputName}` : ''}): Observable<${base}File> {
        return defer(() => {
            let baseUrl: string;
            try { baseUrl = this.injector.get(${binding.token}); }
            catch { return throwError(() => new HttpErrorResponse({ status: 0, statusText: 'Service address unavailable' })); }
            const context = new HttpContext().set(SKIP_AUTH, ${query.request_policy.authentication.mode === 'omit'})${binding.access ? '.set(OPERATION_ACCESS,operationAccess)' : ''};
            return this.http
                .get(joinUrl(baseUrl, ${path}), { context, ${hasQuery ? 'params: requestParams(input), ' : ''}headers: { Accept: ${text(query.transport.media_type.toLowerCase())} }, observe: 'response', responseType: 'blob' })
                .pipe(map(decode${base}Response));
        });
    }
}
`;
}

function renderFacade(query, binding) {
    const base = pascalCase(query.id);
    const input = query.port.input.kind === 'object';
    const protectedQuery = query.request_policy.authentication.mode === 'host';
    return `/// <reference types="@angular/localize" />
import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import type { Subscription } from 'rxjs';
import { APPLICATION_SESSION } from ${text(binding.module)};
import { ${base}Source } from './${query.id}.source';
import type { ${base}File${input ? `, ${base}Input` : ''} } from './models';

class SessionQueryFailure extends Error {
    readonly code = 'QUERY_FAILURE';
    constructor(readonly statusCode: number, readonly epoch: number) { super(${angularSocleMessage('socle.error.read')}); this.name = 'SessionQueryFailure'; }
}
export type ${base}State = ${EXTERNAL_FILE_STATES.map((state) => `'${state}'`).join(' | ')};
interface ${base}Status { readonly epoch: number; readonly state: ${base}State; readonly failure: SessionQueryFailure | undefined }

// Aide d'enregistrement du socle : le contenu, retypé en octets, sous une URL
// \`blob:\` de l'origine ; un lien \`download\` porte le nom ; l'URL est révoquée
// après l'enregistrement. Aucune navigation, aucune autre origine.
export function saveDownloadedFile(file: ${base}File, fallbackName: string): void {
    const url = URL.createObjectURL(new Blob([file.blob], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = file.fileName ?? fallbackName;
    link.rel = 'noopener';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 40_000);
}

@Service({ autoProvided: false })
export class ${base}Facade {
    private readonly source = inject(${base}Source);
    private readonly session = inject(APPLICATION_SESSION);
    private pending: Subscription | undefined;
    private readonly status = signal<${base}Status | undefined>(undefined);
    readonly state = computed<${base}State>(() => {
        const status = this.status();
        return ${protectedQuery ? '!this.session.connected() || ' : ''}status === undefined || status.epoch !== this.session.epoch() ? 'idle' : status.state;
    });
    readonly error = computed(() => {
        const status = this.status();
        return status?.epoch === this.session.epoch() ? status.failure : undefined;
    });
    constructor() { inject(DestroyRef).onDestroy(() => this.pending?.unsubscribe()); }
    // Télécharge puis enregistre ; un nouvel appel remplace l'appel en cours.
    save(${input ? `input: ${base}Input` : ''}): void {
        this.pending?.unsubscribe();
        this.pending = undefined;
        const epoch = this.session.epoch();
${protectedQuery ? '        if (!this.session.connected()) { this.status.set(undefined); return; }\n' : ''}        this.status.set({ epoch, state: 'loading', failure: undefined });
        this.pending = this.source.download(${input ? 'input' : ''}).subscribe({
            next: (file) => {
                if (epoch !== this.session.epoch()) { this.status.set({ epoch, state: 'error', failure: new SessionQueryFailure(0, epoch) }); return; }
                saveDownloadedFile(file, ${text(query.id)});
                this.status.set({ epoch, state: 'success', failure: undefined });
            },
            error: (error: unknown) => {
                this.status.set({ epoch, state: 'error', failure: new SessionQueryFailure(error instanceof HttpErrorResponse && Number.isInteger(error.status) && error.status >= 0 && error.status <= 599 ? error.status : 0, epoch) });
            },
        });
    }
}
`;
}

// Les cinq fichiers d'une lecture de fichier (modèle déjà validé).
export function renderAngularExternalFileRead(query, binding) {
    return {
        'src/models.ts': renderModels(query),
        [`src/${query.id}.decoder.ts`]: renderDecoder(query, binding.module),
        [`src/${query.id}.source.ts`]: renderSource(query, binding),
        [`src/${query.id}.facade.ts`]: renderFacade(query, binding),
        'src/index.ts': `export * from './models';\nexport * from './${query.id}.decoder';\nexport * from './${query.id}.source';\nexport * from './${query.id}.facade';\n`,
    };
}

// Conformité au contrat, publiée à côté de la lecture : le type de média et
// le statut du contrat sont admis, le nom est tiré de Content-Disposition ;
// un autre type de média ou un autre statut est refusé.
export function renderFileConformanceSpec(query) {
    const base = pascalCase(query.id);
    const mediaType = query.transport.media_type.toLowerCase();
    const status = query.transport.success_response_status;
    return `// Généré par l'atelier (lot 2, commit 9) : conformité de la lecture de
// fichier ${query.id} au contrat backend. Ne pas modifier : régénérer.
import { describe, expect, it } from 'vitest';

import { decode${base}Response } from './${query.id}.decoder';

const headers = (values: Readonly<Record<string, string>>) => ({ get: (name: string): string | null => values[name] ?? null });
const blob = new Blob(['%'], { type: ${text(mediaType)} });

describe('conformité du contrat : ${query.id}', () => {
    it('le type de média et le statut du contrat sont admis ; le nom vient de Content-Disposition', () => {
        const file = decode${base}Response({ status: ${status}, body: blob, headers: headers({ 'Content-Type': ${text(`${mediaType}; charset=binary`)}, 'Content-Disposition': "attachment; filename=\\"fallback.bin\\"; filename*=UTF-8''r%C3%A9sum%C3%A9.bin" }) });
        expect(file.blob).toBe(blob);
        expect(file.fileName).toBe('résumé.bin');
        expect(Object.isFrozen(file)).toBe(true);
        expect(decode${base}Response({ status: ${status}, body: blob, headers: headers({ 'Content-Type': ${text(mediaType.toUpperCase())} }) }).fileName).toBeNull();
    });

    it('un autre type de média, un autre statut ou un corps absent est refusé', () => {
        expect(() => decode${base}Response({ status: ${status}, body: blob, headers: headers({ 'Content-Type': 'application/json' }) })).toThrow();
        expect(() => decode${base}Response({ status: ${status}, body: blob, headers: headers({}) })).toThrow();
        expect(() => decode${base}Response({ status: ${status === 299 ? 298 : status + 1}, body: blob, headers: headers({ 'Content-Type': ${text(mediaType)} }) })).toThrow();
        expect(() => decode${base}Response({ status: ${status}, body: null, headers: headers({ 'Content-Type': ${text(mediaType)} }) })).toThrow();
    });
});
`;
}
