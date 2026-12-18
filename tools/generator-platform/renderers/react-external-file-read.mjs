// Lot 2, étape D, commit 12 : rendu REACT d'une lecture de FICHIER au profil
// extérieur, frère de `angular-external-file-read.mjs`. Mêmes cinq fichiers.
//
// - Modèles et décodeur : ceux du rendu Angular, NEUTRES (TypeScript sans
//   framework : statut et type de média du contrat, nom tiré de
//   Content-Disposition par la règle unique), repris tels quels.
// - Source : `GET` par le transport du socle, `Accept` au type de média du
//   contrat, réponse entière (`Response` de `fetch`) ; lecture publique :
//   `skipAuth`.
// - Façade : `save(entrée)` télécharge puis ENREGISTRE par l'aide du socle
//   (`saveDownloadedFile`, même source que l'Angular : URL `blob:`, lien
//   `download`, révocation à 40 s). Même époque de session : un fichier d'un
//   principal précédent n'est jamais enregistré ; un nouvel appel remplace
//   l'appel en cours ; le démontage l'annule.
import { EXTERNAL_FILE_STATES } from '../core/list-query-controller.mjs';
import { renderAngularExternalFileRead } from './angular-external-file-read.mjs';
import {
    JOIN_URL,
    QUERY_FAILURE_CLASS,
    STORE_MEMBERS,
    facadeHook,
    renderRequestHelpers,
    requestUrlExpression,
    responseErrorClass,
    statusOfError,
} from './react-external-read-shared.mjs';
import { pascalCase } from './shared.mjs';

const text = (value) => JSON.stringify(value);

function renderSource(query, binding) {
    const base = pascalCase(query.id);
    const inputName = `${base}Input`;
    const hasInput = query.port.input.kind === 'object';
    const host = [
        ...(hasInput ? ['InvalidPayloadError'] : []),
        'type Socle',
        binding.token,
    ].join(', ');
    const helpers = renderRequestHelpers(query, inputName);
    return `${binding.access ?? ''}import { ${host} } from ${text(binding.module)};

import { decode${base}Response } from './${query.id}.decoder';
import type { ${[`${base}File`, ...(hasInput ? [inputName] : [])].join(', ')} } from './models';

${JOIN_URL}
${helpers ? `\n${helpers}\n` : ''}
${responseErrorClass(base)}

export class ${base}Source {
    constructor(private readonly socle: Socle) {}

    // Adresse résolue à l'appel ; absente, le résolveur lève : échec de
    // statut 0, sans requête.
    async download(${hasInput ? `input: ${inputName}, ` : ''}signal?: AbortSignal): Promise<${base}File> {
        const baseUrl = ${binding.token}(this.socle.session.endpoints);
        const response = await this.socle.transport.request(${requestUrlExpression(query)}, { method: 'GET', headers: { Accept: ${text(query.transport.media_type.toLowerCase())} }, ${binding.access ? 'operation:operationAccess,' : ''}skipAuth: ${query.request_policy.authentication.mode === 'omit'}, signal });
        if (!response.ok) throw new ${base}ResponseError(response.status);
        return decode${base}Response({ status: response.status, body: await response.blob(), headers: response.headers });
    }
}
`;
}

// Aide d'enregistrement du socle : MÊME texte que la façade Angular (un test
// compare les deux rendus).
export const saveHelper = (
    base
) => `// Aide d'enregistrement du socle : le contenu, retypé en octets, sous une URL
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
}`;

function renderFacade(query, binding) {
    const base = pascalCase(query.id);
    const input = query.port.input.kind === 'object';
    const protectedQuery = query.request_policy.authentication.mode === 'host';
    return `import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSocle, type ApplicationSession, type Socle } from ${text(binding.module)};
import { ${base}ResponseError, ${base}Source } from './${query.id}.source';
import type { ${base}File${input ? `, ${base}Input` : ''} } from './models';

${QUERY_FAILURE_CLASS}
export type ${base}State = ${EXTERNAL_FILE_STATES.map((state) => `'${state}'`).join(' | ')};
export interface ${base}Snapshot {
    readonly state: ${base}State;
    readonly error: SessionQueryFailure | undefined;
}
interface ${base}Status { readonly epoch: number; readonly state: ${base}State; readonly failure: SessionQueryFailure | undefined }

${saveHelper(base)}

${statusOfError(base)}

export class ${base}Facade {
    private readonly source: ${base}Source;
    private readonly session: ApplicationSession;
    private pending: AbortController | undefined;
    private status: ${base}Status | undefined;
    private cache: { readonly version: number; readonly epoch: number; readonly snapshot: ${base}Snapshot } | undefined;
${STORE_MEMBERS}
    constructor(socle: Socle) {
        this.source = new ${base}Source(socle);
        this.session = socle.session;
    }
    // Instantané gelé, le MÊME tant que ni la façade ni l'époque ne changent.
    // Un état d'une autre session vaut \`idle\` (la déconnexion change
    // toujours l'époque).
    readonly getSnapshot = (): ${base}Snapshot => {
        const epoch = this.session.epoch();
        const cache = this.cache;
        if (cache !== undefined && cache.version === this.version && cache.epoch === epoch) return cache.snapshot;
        const status = this.status;
        const current = status !== undefined && status.epoch === epoch ? status : undefined;
        const snapshot: ${base}Snapshot = Object.freeze({ state: current?.state ?? 'idle', error: current?.failure });
        this.cache = { version: this.version, epoch, snapshot };
        return snapshot;
    };
    private readonly onSession = (): void => this.notify();
    // Télécharge puis enregistre ; un nouvel appel remplace l'appel en cours.
    save(${input ? `input: ${base}Input` : ''}): void {
        this.pending?.abort();
        this.pending = undefined;
        const epoch = this.session.epoch();
${protectedQuery ? '        if (!this.session.connected()) {\n            this.status = undefined;\n            this.changed();\n            return;\n        }\n' : ''}        const controller = new AbortController();
        this.pending = controller;
        this.status = { epoch, state: 'loading', failure: undefined };
        this.changed();
        void this.source.download(${input ? 'input, ' : ''}controller.signal).then(
            (file) => {
                if (this.pending !== controller) return;
                this.pending = undefined;
                if (epoch !== this.session.epoch()) {
                    this.status = { epoch, state: 'error', failure: new SessionQueryFailure(0, epoch) };
                } else {
                    saveDownloadedFile(file, ${text(query.id)});
                    this.status = { epoch, state: 'success', failure: undefined };
                }
                this.changed();
            },
            (error: unknown) => {
                if (this.pending !== controller) return;
                this.pending = undefined;
                this.status = { epoch, state: 'error', failure: new SessionQueryFailure(statusOf(error), epoch) };
                this.changed();
            }
        );
    }
    // Démontage : l'appel en cours est annulé ; la façade reste utilisable.
    dispose(): void {
        const pending = this.pending;
        if (pending === undefined) return;
        pending.abort();
        this.pending = undefined;
        this.status = undefined;
        this.changed();
    }
}

${facadeHook(base)}
`;
}

// Les cinq fichiers d'une lecture de fichier (modèle déjà validé).
export function renderReactExternalFileRead(query, binding) {
    const neutral = renderAngularExternalFileRead(query, binding);
    return {
        'src/models.ts': neutral['src/models.ts'],
        [`src/${query.id}.decoder.ts`]: neutral[`src/${query.id}.decoder.ts`],
        [`src/${query.id}.source.ts`]: renderSource(query, binding),
        [`src/${query.id}.facade.ts`]: renderFacade(query, binding),
        'src/index.ts': `export * from './models';\nexport * from './${query.id}.decoder';\nexport * from './${query.id}.source';\nexport * from './${query.id}.facade';\n`,
    };
}
