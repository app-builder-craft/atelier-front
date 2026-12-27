// Lot 2, étape C, commit 7 (conception v1 § 4.4 point 2 ; remise de l'étape
// C, L-7-2 à L-7-4) : rendu Angular d'une commande ÉTENDUE (paramètres de
// chemin et de requête, corps typé, succès sans corps). Les fonctions qui
// forment la requête sont PURES et rendues à part (`<id>.request.ts`) : elles
// s'éprouvent par leur comportement, hors d'Angular. L'entrée est validée par
// les décodeurs bornés du graphe (toute exception y vaut `invalid-input`).
import { isMultipart } from '../core/action-request-files.mjs';
import { PATH_PARAMETER_VALUE_SOURCE } from '../core/path-parameter-value.mjs';
import { pascalCase } from './shared.mjs';
import {
    actionGraphRequestTypeName,
    renderActionGraphDecoder,
    renderActionGraphModels,
    resultTypeName,
} from './action-request-typed-result-renderer.mjs';

const property = (name) => JSON.stringify(name);
const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

// Adresse : chaque segment `{nom}` du gabarit du contrat devient la valeur
// du champ lié, encodée par `encodeURIComponent` ; le reste est littéral.
function pathExpression(action) {
    const parameters = action.transport.parameters ?? [];
    const pieces = [];
    let last = 0;
    for (const match of action.transport.path.matchAll(PLACEHOLDER)) {
        const parameter = parameters.find(
            (entry) => entry.in === 'path' && entry.name === match[1]
        );
        if (!parameter) throw new Error('AR_GRAPH_RENDER_UNSUPPORTED');
        if (match.index > last)
            pieces.push(
                JSON.stringify(action.transport.path.slice(last, match.index))
            );
        pieces.push(
            `encodeURIComponent(String(input[${property(parameter.source_field)}]))`
        );
        last = match.index + match[0].length;
    }
    if (last < action.transport.path.length)
        pieces.push(JSON.stringify(action.transport.path.slice(last)));
    return pieces.length ? pieces.join(' + ') : "''";
}

// Un gabarit sans segment n'emploie pas l'entrée (même forme que la requête
// sans paramètre : `void input`).
const pathUsesInput = (action) =>
    (action.transport.parameters ?? []).some(
        (parameter) => parameter.in === 'path'
    );

// Lot 2, commit 9 (L-9-2) : corps multipart, un `FormData` natif. Un champ
// absent n'est pas envoyé ; un tableau donne une entrée par élément ; un
// fichier (`Blob`, `File`) garde son nom ; un primitif passe par `String`.
// Aucun en-tête `Content-Type` : le navigateur pose la frontière.
function multipartBody(action, base, inputName) {
    const lines = action.request_model.fields.map(
        (field) =>
            `    appendPart(form, ${property(field.name)}, input[${property(field.source_field)}]);`
    );
    return `
type Part = string | number | boolean | Blob;
function appendPart(form: FormData, name: string, value: Part | readonly Part[] | undefined): void {
    if (value === undefined) return;
    const parts: readonly Part[] = typeof value === 'object' && !(value instanceof Blob) ? value : [value];
    for (const part of parts) form.append(name, part instanceof Blob ? part : String(part));
}

// Corps multipart : un champ facultatif absent n'est pas envoyé.
export function build${base}Body(input: ${inputName}): FormData {
    const form = new FormData();
${lines.join('\n')}
    return form;
}
`;
}

export function renderCommandRequest(action) {
    const base = pascalCase(action.id);
    const inputName = `${base}Input`;
    const multipart = isMultipart(action);
    const requestName = actionGraphRequestTypeName(action);
    const query = (action.transport.parameters ?? []).filter(
        (parameter) => parameter.in === 'query'
    );
    const queryLines = query.map((parameter) =>
        parameter.required
            ? `    entries[${property(parameter.name)}] = String(input[${property(parameter.source_field)}]);`
            : `    if (input[${property(parameter.source_field)}] !== undefined) entries[${property(parameter.name)}] = String(input[${property(parameter.source_field)}]);`
    );
    const bodyLines = action.request_model.fields.map((field) =>
        field.required
            ? `        [${property(field.name)}]: input[${property(field.source_field)}],`
            : `        ...(input[${property(field.source_field)}] === undefined ? {} : { [${property(field.name)}]: input[${property(field.source_field)}] }),`
    );
    const optional = action.request_model.optional;
    const types = [inputName, ...(requestName ? [requestName] : [])];
    return `import type { ${types.join(', ')} } from './models';

// Chemin de la commande, segments liés encodés (gabarit du contrat).
export function build${base}Path(input: ${inputName}): string {
${pathUsesInput(action) ? '' : '    void input;\n'}    return ${pathExpression(action)};
}

// Paramètres de requête : un paramètre facultatif absent n'est pas envoyé.
export function build${base}Query(input: ${inputName}): Readonly<Record<string, string>> {
    const entries: Record<string, string> = Object.create(null);
${queryLines.length ? queryLines.join('\n') : '    void input;'}
    return Object.freeze(entries);
}
${multipart ? multipartBody(action, base, inputName) : ''}${
        requestName
            ? `
// Corps JSON : un champ facultatif absent n'est pas envoyé.
export function build${base}Body(input: ${inputName}): ${requestName}${optional ? ' | undefined' : ''} {
    ${optional ? 'const body =' : 'return'} {
${bodyLines.join('\n')}
    };${optional ? '\n    return Object.keys(body).length ? body : undefined;' : ''}
}
`
            : ''
    }`;
}

function commandSource(action, binding, { deferServiceAddress = false } = {}) {
    const base = pascalCase(action.id);
    const inputName = `${base}Input`;
    const resultName = resultTypeName(action);
    const hasBody = action.request_model.id !== null;
    const hasQuery = (action.transport.parameters ?? []).some(
        (parameter) => parameter.in === 'query'
    );
    const core = deferServiceAddress
        ? 'Injector, Service, inject'
        : 'Service, inject';
    const address = deferServiceAddress
        ? 'private readonly injector = inject(Injector);'
        : `private readonly baseUrl = inject(${binding.token});`;
    const resolveAddress = deferServiceAddress
        ? `
            let baseUrl: string;
            try { baseUrl = this.injector.get(${binding.token}); }
            catch { return throwError(() => new ActionRequestFailure(diagnostic('transport', 0))); }`
        : '';
    const addressExpression = deferServiceAddress ? 'baseUrl' : 'this.baseUrl';
    const builders = [
        `build${base}Path`,
        ...(hasQuery ? [`build${base}Query`] : []),
        ...(hasBody ? [`build${base}Body`] : []),
    ];
    const none = action.port.input.kind === 'none';
    return `${binding.access ?? ''}import { HttpClient, HttpErrorResponse${hasQuery ? ', HttpParams' : ''} } from '@angular/common/http';
import { ${core} } from '@angular/core';
import { createActionRequestContext, ${binding.token}, type ActionRequestRequestPolicy } from '${binding.module}';
import { catchError, defer, map, throwError, type Observable } from 'rxjs';
import type { ${inputName}, ${resultName} } from './models';
import { ActionRequestFailure, diagnostic, decode${base}Response, decode${base}Failure } from './${action.id}.decoder';
import { ${builders.join(', ')} } from './${action.id}.request';
import { validate${inputName} } from './validation';

const REQUEST_POLICY: ActionRequestRequestPolicy = ${JSON.stringify({ authentication: { mode: action.request_policy.authentication.mode } })};
@Service({ autoProvided: false })
export class ${base}Source {
    private readonly http = inject(HttpClient);
    ${address}
    execute(input: ${inputName}${none ? ' = {}' : ''}): Observable<${resultName}> {
        return defer(() => {${resolveAddress}
            let validated: ${inputName};
            try { validated = validate${inputName}(input); }
            catch { return throwError(() => new ActionRequestFailure(diagnostic('invalid-input', 0))); }
            const url = [${addressExpression}.replace(/\\/$/, ''), build${base}Path(validated).replace(/^\\//, '')].join('/');
            return this.http.request<unknown>(${JSON.stringify(action.transport.method)}, url, {
${hasBody ? `                body: build${base}Body(validated),\n` : ''}${hasQuery ? `                params: new HttpParams({ fromObject: build${base}Query(validated) }),\n` : ''}                context: createActionRequestContext(REQUEST_POLICY)${binding.access ? '.set(OPERATION_ACCESS,operationAccess)' : ''},
                headers: { Accept: 'application/json'${hasBody && !isMultipart(action) && !action.request_model.optional ? ", 'Content-Type': 'application/json'" : ''} },
                observe: 'response',
            }).pipe(map((response) => {
                if (response.status !== ${action.transport.success_response_status}) throw new ActionRequestFailure(diagnostic('invalid-response', response.status));
                return decode${base}Response(response.body);
            }));
        }).pipe(catchError((error: unknown) => {
            const failure = error instanceof ActionRequestFailure ? error : new ActionRequestFailure(
                error instanceof HttpErrorResponse ? decode${base}Failure(error.status, error.error) : diagnostic('invalid-response', 0)
            );
            return throwError(() => failure);
        }));
    }
}
`;
}

// Validation de l'entrée : décodeurs bornés du graphe, puis (décision T-C2,
// ADR 0108) la règle R0 sur `String(valeur)` de chaque paramètre de chemin,
// rendue depuis core/path-parameter-value.mjs. Une valeur refusée est
// `invalid-input`, sans requête : jamais `..` vers la base, ni une valeur vide
// vers la collection. Sans paramètre de chemin, la forme du commit 7 reste.
// Un paramètre de chemin ENTIER est en plus un entier SÛR (correction A-3,
// B-1) : au-delà de 2^53 - 1, `String` rend une autre valeur, ou `1e+21`.
// Étape D, reprise D-0 (ADR 0108) : la même règle vaut pour un paramètre de
// REQUÊTE entier ; facultatif et absent, il n'est pas jugé.
const safeIntegerLine = (parameter) => {
    const value = `validated[${property(parameter.source_field)}]`;
    const absent =
        parameter.in === 'query' && !parameter.required
            ? `${value} !== undefined && `
            : '';
    return `    if (${absent}!Number.isSafeInteger(${value})) throw new ActionRequestFailure(diagnostic('invalid-input', 0));\n`;
};
const integerParameters = (parameters, location) =>
    parameters.filter(
        (parameter) =>
            parameter.in === location && parameter.type?.name === 'integer'
    );

// Étape D, commit 12 : exportée, le rendu React de la commande étendue
// l'emploie telle quelle (TypeScript sans framework).
export function renderCommandValidation(action) {
    const inputName = `${pascalCase(action.id)}Input`;
    const parameters = action.transport.parameters ?? [];
    const path = parameters.filter((parameter) => parameter.in === 'path');
    const integers = integerParameters(parameters, 'path')
        .map(safeIntegerLine)
        .join('');
    const queryIntegers = integerParameters(parameters, 'query')
        .map(safeIntegerLine)
        .join('');
    if (!path.length && queryIntegers)
        return `import type { ${inputName} } from './models';
import { ActionRequestFailure, diagnostic, newBudget } from './response-runtime';
import { decodeModel${inputName} } from './response.${action.id}-input.decoder';

// Entrée validée par les décodeurs bornés du graphe : types, nuls,
// facultatifs, énumérations, contraintes du contrat ; clé inconnue refusée.
// Un entier de requête est ensuite un entier sûr.
export function validate${inputName}(input: unknown): ${inputName} {
    const validated = decodeModel${inputName}(input, newBudget());
${queryIntegers}    return validated;
}
`;
    if (!path.length)
        return `import type { ${inputName} } from './models';
import { newBudget } from './response-runtime';
import { decodeModel${inputName} } from './response.${action.id}-input.decoder';

// Entrée validée par les décodeurs bornés du graphe : types, nuls,
// facultatifs, énumérations, contraintes du contrat ; clé inconnue refusée.
export function validate${inputName}(input: unknown): ${inputName} {
    return decodeModel${inputName}(input, newBudget());
}
`;
    return `import type { ${inputName} } from './models';
import { ActionRequestFailure, diagnostic, newBudget } from './response-runtime';
import { decodeModel${inputName} } from './response.${action.id}-input.decoder';

// Règle R0 d'une valeur de paramètre de chemin (décision T-C2, ADR 0108).
${PATH_PARAMETER_VALUE_SOURCE}

// Entrée validée par les décodeurs bornés du graphe : types, nuls,
// facultatifs, énumérations, contraintes du contrat ; clé inconnue refusée.
// Chaque paramètre de chemin passe ensuite la règle R0${integers ? ' ; un entier de chemin est un entier sûr' : ''}${queryIntegers ? ' ; un entier de requête est un entier sûr' : ''}.
export function validate${inputName}(input: unknown): ${inputName} {
    const validated = decodeModel${inputName}(input, newBudget());
${integers}${queryIntegers}    for (const value of [${path.map((parameter) => `validated[${property(parameter.source_field)}]`).join(', ')}])
        if (!pathParameterValueAdmitted(String(value))) throw new ActionRequestFailure(diagnostic('invalid-input', 0));
    return validated;
}
`;
}

// `renderFacade` : la façade commune du rendu Angular (même contrat d'état).
export function renderAngularCommandAction(
    action,
    binding,
    options,
    renderFacade
) {
    const files = {
        ...renderActionGraphModels(action),
        ...renderActionGraphDecoder(action),
        'src/validation.ts': renderCommandValidation(action),
        [`src/${action.id}.request.ts`]: renderCommandRequest(action),
        [`src/${action.id}.source.ts`]: commandSource(action, binding, options),
        [`src/${action.id}.facade.ts`]: renderFacade(action),
        'src/index.ts': `export * from './models';\nexport * from './validation';\nexport * from './${action.id}.decoder';\nexport * from './${action.id}.request';\nexport * from './${action.id}.source';\nexport * from './${action.id}.facade';\n`,
    };
    return { files, actionId: action.id };
}
