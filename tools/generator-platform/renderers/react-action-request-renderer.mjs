import { withOperationAccess } from './session-operation-access.mjs';
// Lot 2, étape D, commit 12 (conception v1 § 4.6 et § 12.14 ligne 8) : rendu
// React d'une commande extérieure, frère du rendu Angular
// (`angular-action-request-v2-renderer.mjs`, `angular-action-request-command-
// renderer.mjs`). Même modèle d'exécution 1.1 en entrée, mêmes fichiers, mêmes
// rôles. Les pièces NEUTRES (modèles, décodeurs du graphe, validation de
// l'entrée avec R0 et les entiers sûrs, construction de l'adresse, de la
// requête et du corps) sont rendues par les MÊMES fonctions que l'Angular ;
// seules la source (le transport du socle) et la façade (un magasin lu par
// `useSyncExternalStore`) sont propres à React. Le modèle 1.0 (mode interne)
// n'a pas de rendu React : refus nommé.
import { isMultipart } from '../core/action-request-files.mjs';
import { pascalCase } from './shared.mjs';
import { facadeDiagnostic } from './action-request-failure-renderer.mjs';
import {
    actionGraphRequestTypeName,
    isExtendedCommand,
    renderActionGraphDecoder,
    renderActionGraphModels,
    resultTypeName,
} from './action-request-typed-result-renderer.mjs';
import {
    renderCommandRequest,
    renderCommandValidation,
} from './angular-action-request-command-renderer.mjs';
import {
    assertActionRequestV2RendererModel,
    exactKeys,
    renderActionRequestV2Validation,
} from './action-request-v2-renderer-shared.mjs';

function fail(message) {
    throw new Error(`react action-request v2 renderer: ${message}`);
}

const property = (name) => JSON.stringify(name);

// Source React d'une commande, des deux formes (ancienne : corps des textes
// requis, adresse littérale ; étendue : adresse, requête et corps construits
// par les fonctions PURES de `<id>.request.ts`). Même ordre que la source
// Angular extérieure (`deferServiceAddress`) : la base du service est résolue
// À L'APPEL (absente : `transport`, sans requête), puis l'entrée est validée
// (refusée : `invalid-input`, sans requête). Le transport du socle pose seul
// le Bearer d'une opération protégée ; une opération PUBLIQUE part avec
// `skipAuth` (politique de requête du modèle, comme `SKIP_AUTH` en Angular).
// Échec réseau : `transport` ; changement de session pendant l'appel
// (`SessionFailure`) : `invalid-response`, comme l'intercepteur Angular.
function reactSource(action, binding) {
    const base = pascalCase(action.id);
    const inputName = `${base}Input`;
    const resultName = resultTypeName(action);
    const extended = isExtendedCommand(action);
    const hasBody = action.request_model.id !== null;
    const multipart = extended && isMultipart(action);
    const hasQuery =
        extended &&
        (action.transport.parameters ?? []).some(
            (parameter) => parameter.in === 'query'
        );
    const requestName = actionGraphRequestTypeName(action);
    const builders = [
        `build${base}Path`,
        ...(hasQuery ? [`build${base}Query`] : []),
        ...(hasBody ? [`build${base}Body`] : []),
    ];
    const types = [
        inputName,
        resultName,
        ...(!extended && requestName !== null ? [requestName] : []),
    ];
    const none = action.port.input.kind === 'none';
    const path = extended
        ? `build${base}Path(validated)`
        : JSON.stringify(action.transport.path);
    const optional = action.request_model.optional;
    const legacyBody = optional
        ? `\n        const body = build${base}Body(validated);`
        : !extended && hasBody
          ? `
        const body: ${requestName} = {
${action.request_model.fields.map((field) => `            [${property(field.name)}]: validated[${property(field.source_field)}],`).join('\n')}
        };`
          : '';
    const bodyExpression = !hasBody
        ? ''
        : extended
          ? multipart
              ? `build${base}Body(validated)`
              : `JSON.stringify(build${base}Body(validated))`
          : 'JSON.stringify(body)';
    const headers = optional
        ? "(body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' })"
        : `{ Accept: 'application/json'${hasBody && !multipart ? ", 'Content-Type': 'application/json'" : ''} }`;
    const query = hasQuery
        ? `
        const query = new URLSearchParams(Object.entries(build${base}Query(validated))).toString();`
        : '';
    const url = `[baseUrl.replace(/\\/$/, ''), ${path}.replace(/^\\//, '')].join('/')${hasQuery ? " + (query ? '?' + query : '')" : ''}`;
    const unused = !extended && !hasBody ? '\n        void validated;' : '';
    return `${binding.access ?? ''}import { SessionFailure, ${binding.token}, type Socle } from '${binding.module}';
import type { ${types.join(', ')} } from './models';
import { ActionRequestFailure, diagnostic, decode${base}Response, decode${base}Failure } from './${action.id}.decoder';
${extended ? `import { ${builders.join(', ')} } from './${action.id}.request';\n` : ''}import { validate${inputName} } from './validation';

// Politique de requête du modèle : une opération publique part sans jeton.
const SKIP_AUTH = ${action.request_policy.authentication.mode === 'omit'};



export class ${base}Source {
    constructor(private readonly socle: Socle) {}

    async submit(input: ${inputName}${none ? ' = {}' : ''}, signal?: AbortSignal): Promise<${resultName}> {
        let baseUrl: string;
        try { baseUrl = ${binding.token}(this.socle.session.endpoints); }
        catch { throw new ActionRequestFailure(diagnostic('transport', 0)); }
        let validated: ${inputName};
        try { validated = validate${inputName}(input); }
        catch { throw new ActionRequestFailure(diagnostic('invalid-input', 0)); }${unused}${legacyBody}${query}
        const url = ${url};
        let response: Response;
        let payload: unknown;
        try {
            ({response,payload} = await this.socle.transport.requestJson(url, {
                method: ${JSON.stringify(action.transport.method)},
                headers: ${headers},
${optional ? '                ...(body === undefined ? {} : { body: JSON.stringify(body) }),\n' : hasBody ? `                body: ${bodyExpression},\n` : ''}                signal,
                ${binding.access ? 'operation:operationAccess,' : ''}skipAuth: SKIP_AUTH,
            }));
        } catch (error) {
            throw new ActionRequestFailure(error instanceof SessionFailure ? diagnostic('invalid-response', 0) : decode${base}Failure(0, null));
        }
        if (!response.ok) throw new ActionRequestFailure(decode${base}Failure(response.status, payload));
        if (response.status !== ${action.transport.success_response_status} || payload === undefined) throw new ActionRequestFailure(diagnostic('invalid-response', response.status));
        return decode${base}Response(payload);
    }
}
`;
}

// Façade React : un magasin par commande, lu par `useSyncExternalStore`.
// Même contrat d'état que la façade Angular (`state`, `result`, `error`) :
// une soumission pendant une autre est refusée (`ActionRequestPendingError`,
// état inchangé) ; `reset` (et `dispose`, au démontage) change de
// génération et annule l'appel en cours : sa réponse, même arrivée, est
// écartée (`invalid-response`). La façade reste utilisable après
// `dispose` (StrictMode monte, démonte, remonte).
function reactFacade(action, binding) {
    const base = pascalCase(action.id);
    const result = resultTypeName(action);
    const error = facadeDiagnostic(action);
    const none = action.port.input.kind === 'none';
    return `import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSocle, type Socle } from '${binding.module}';
import { ${base}Source } from './${action.id}.source';
import { ActionRequestFailure, diagnostic${error.decoderImport} } from './${action.id}.decoder';
import type { ${base}Input, ${result}${error.modelImport} } from './models';

export type ${base}State = ${action.controller.states.map((state) => JSON.stringify(state)).join(' | ')};
export interface ${base}Snapshot {
    readonly state: ${base}State;
    readonly result: ${result} | undefined;
    readonly error: ${error.type} | undefined;
}
export class ActionRequestPendingError extends Error {
    readonly code = 'ACTION_REQUEST_PENDING';
    readonly statusCode = 409;
    constructor() { super('Une requête est déjà en cours.'); this.name = 'ActionRequestPendingError'; }
}
const IDLE: ${base}Snapshot = Object.freeze<${base}Snapshot>({ state: 'idle', result: undefined, error: undefined });

export class ${base}Facade {
    private readonly source: ${base}Source;
    private readonly listeners = new Set<() => void>();
    private generation = 0;
    private controller: AbortController | null = null;
    private current: ${base}Snapshot = IDLE;

    constructor(socle: Socle) {
        this.source = new ${base}Source(socle);
    }

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    readonly getSnapshot = (): ${base}Snapshot => this.current;

    private publish(next: ${base}Snapshot): void {
        this.current = Object.freeze(next);
        for (const listener of [...this.listeners]) listener();
    }

    reset(): void {
        this.generation++;
        this.controller?.abort();
        this.controller = null;
        this.publish(IDLE);
    }

    dispose(): void {
        this.reset();
    }

    submit(input: ${base}Input${none ? ' = {}' : ''}): Promise<${result}> {
        if (this.current.state === 'submitting') return Promise.reject(new ActionRequestPendingError());
        const generation = this.generation;
        const controller = new AbortController();
        this.controller = controller;
        this.publish({ state: 'submitting', result: undefined, error: undefined });
        return this.source.submit(input, controller.signal).then(
            (result) => {
                if (generation !== this.generation) throw new ActionRequestFailure(diagnostic('invalid-response', 0));
                this.controller = null;
                this.publish({ state: 'success', result, error: undefined });
                return result;
            },
            (error: unknown) => {
                if (generation !== this.generation) throw new ActionRequestFailure(diagnostic('invalid-response', 0));
                this.controller = null;
                const failure = error instanceof ActionRequestFailure ? error : new ActionRequestFailure(diagnostic('invalid-response', 0));
                this.publish({ state: 'error', result: undefined, error: failure.diagnostic });
                throw failure;
            }
        );
    }
}

// Façade d'un composant : créée une fois avec le socle du contexte, relue à
// chaque changement, son appel en cours annulé au démontage.
export function use${base}Facade(): ${base}Facade {
    const socle = useSocle();
    const [facade] = useState(() => new ${base}Facade(socle));
    useSyncExternalStore(facade.subscribe, facade.getSnapshot, facade.getSnapshot);
    useEffect(() => () => facade.dispose(), [facade]);
    return facade;
}
`;
}

// Liaisons d'hôte : la même forme fermée que l'Angular (`services` → `module`,
// `token`), ici le module de session du socle React et le résolveur de base
// du service (nommé comme le jeton Angular).
function validateInput(model, hostBindings, options) {
    if (model?.schema_version !== '1.1.0')
        fail(
            'REACT_ACTION_REQUEST_VERSION: execution 1.0 has no React renderer'
        );
    const action = assertActionRequestV2RendererModel(model, 'React', options);
    if (!exactKeys(hostBindings, ['services']))
        fail('host bindings must use the closed services shape');
    if (
        !hostBindings.services ||
        typeof hostBindings.services !== 'object' ||
        Array.isArray(hostBindings.services)
    )
        fail('host bindings services must be an object');
    const binding = hostBindings.services[action.transport.service_id];
    if (!binding || !exactKeys(binding, ['module', 'token']))
        fail(`missing closed host binding for ${action.transport.service_id}`);
    if (!exactKeys(hostBindings.services, [action.transport.service_id]))
        fail(`host bindings must declare only ${action.transport.service_id}`);
    if (
        !/^(?:[@A-Za-z0-9][@A-Za-z0-9._/-]*|(?:\.\/|(?:\.\.\/){1,8})[A-Za-z0-9][A-Za-z0-9._/-]*)$/.test(
            binding.module
        ) ||
        !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(binding.token)
    )
        fail(`unsafe host binding for ${action.transport.service_id}`);
    return { action, binding };
}

// Forme ancienne : validation des textes requis du modèle 1.1 (même texte que
// l'Angular) ; forme étendue : validation par les décodeurs bornés du graphe,
// R0 et les entiers sûrs (`renderCommandValidation`).
const LEGACY_VALIDATION_ERROR = `class InvalidPayloadError extends Error {
    readonly code = 'INVALID_PAYLOAD';
    constructor(path: string, expected: string) {
        super('La requête ne peut pas être traitée.');
        this.name = 'InvalidPayloadError';
        void path; void expected;
    }
}`;

// `options` : ceux de l'Angular (`deferServiceAddress` n'a pas d'effet ici :
// la base est TOUJOURS résolue à l'appel, la forme extérieure).
export function renderReactActionRequestV2(model, hostBindings, options = {}) {
    const { action: validated, binding } = validateInput(
        model,
        hostBindings,
        options
    );
    const action = options.clientFailureBodies
        ? { ...validated, clientFailureBodies: true }
        : validated;
    const extended = isExtendedCommand(action);
    const files = {
        ...renderActionGraphModels(action),
        ...renderActionGraphDecoder(action),
        'src/validation.ts': extended
            ? renderCommandValidation(action)
            : renderActionRequestV2Validation(action, LEGACY_VALIDATION_ERROR, {
                  enforceBackendConstraints: true,
              }),
        ...(extended
            ? { [`src/${action.id}.request.ts`]: renderCommandRequest(action) }
            : {}),
        [`src/${action.id}.source.ts`]: reactSource(
            action,
            withOperationAccess(binding, model.backend_contract, action, false)
        ),
        [`src/${action.id}.facade.ts`]: reactFacade(action, binding),
        'src/index.ts': `export * from './models';\nexport * from './validation';\nexport * from './${action.id}.decoder';\n${extended ? `export * from './${action.id}.request';\n` : ''}export * from './${action.id}.source';\nexport * from './${action.id}.facade';\n`,
    };
    return { files, actionId: action.id };
}
