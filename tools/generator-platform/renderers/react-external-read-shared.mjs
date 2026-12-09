// Lot 2, étape D, commit 12 : pièces COMMUNES aux lectures React du socle
// (liste, page, fiche, fichier) : requête (mêmes lignes de validation que
// l'Angular), erreur HTTP de la source, échec de la façade, magasin lu par
// `useSyncExternalStore` et hook. Un seul module, importé par les deux
// renderers de lecture React.
import {
    listQueryV2QueryParameterValidationLines,
    renderListQueryV2RequestPath,
} from './list-query-v2-renderer-shared.mjs';

const text = (value) => JSON.stringify(value);

// Accept de HttpClient d'Angular pour une lecture JSON : même en-tête.
export const REACT_JSON_ACCEPT = 'application/json, text/plain, */*';

// Paramètres de requête : mêmes lignes de validation que l'Angular, puis une
// chaîne `?nom=valeur&…` encodée par `encodeURIComponent` ; un paramètre
// facultatif absent n'est pas envoyé. `withInvalidInput` : faux quand le
// chemin typé déclare déjà `invalidInput`.
export function renderRequestQuery(query, inputName, withInvalidInput = true) {
    const parameters = query.transport.parameters
        .filter((binding) => binding.in === 'query')
        .map((binding, index) => {
            const variable = `parameter${index}`;
            const lines = [
                ...listQueryV2QueryParameterValidationLines(binding, index),
                `entries.push([${text(binding.name)}, String(${variable})]);`,
            ];
            if (binding.required)
                return `    const ${variable} = input[${text(binding.source_field)}];
    if (${variable} === undefined) invalidInput(${text(`$.${binding.source_field}`)}, 'required');
${lines.map((line) => `    ${line}`).join('\n')}`;
            return `    const ${variable} = input[${text(binding.source_field)}];
    if (${variable} !== undefined) {
${lines.map((line) => `        ${line}`).join('\n')}
    }`;
        })
        .join('\n');
    return `${
        withInvalidInput
            ? `function invalidInput(path: string, expected: string): never {
    throw new InvalidPayloadError(path, expected);
}

`
            : ''
    }function requestQuery(input: ${inputName}): string {
    const entries: [string, string][] = [];
${parameters}
    return entries.length ? '?' + entries.map(([name, value]) => encodeURIComponent(name) + '=' + encodeURIComponent(value)).join('&') : '';
}`;
}

// Fonctions de requête d'une lecture : chemin typé (R0), puis paramètres de
// requête ; une seule fonction `invalidInput`.
export function renderRequestHelpers(query, inputName) {
    const hasPath = query.transport.parameters.some(
        (parameter) => parameter.in === 'path'
    );
    const hasQuery = query.transport.parameters.some(
        (parameter) => parameter.in === 'query'
    );
    if (hasPath && hasQuery)
        return `${renderListQueryV2RequestPath(query, inputName, true)}\n\n${renderRequestQuery(query, inputName, false)}`;
    if (hasPath) return renderListQueryV2RequestPath(query, inputName, true);
    if (hasQuery) return renderRequestQuery(query, inputName);
    return '';
}

// Adresse d'une lecture : base du service, chemin (typé ou fixe), requête.
export function requestUrlExpression(query) {
    const hasPath = query.transport.parameters.some(
        (parameter) => parameter.in === 'path'
    );
    const hasQuery = query.transport.parameters.some(
        (parameter) => parameter.in === 'query'
    );
    return `joinUrl(baseUrl, ${hasPath ? 'requestPath(input)' : text(query.transport.path)})${hasQuery ? ' + requestQuery(input)' : ''}`;
}

export const JOIN_URL = `function joinUrl(baseUrl: string, path: string): string {
    return [baseUrl.replace(/\\/$/, ''), path.replace(/^\\//, '')].join('/');
}`;

// Échec HTTP d'une lecture : son statut, que la façade porte.
export const responseErrorClass = (
    base
) => `export class ${base}ResponseError extends Error {
    constructor(readonly status: number) { super('HTTP ' + status); this.name = '${base}ResponseError'; }
}`;

// Échec d'une lecture, porté par la façade (même forme que l'Angular).
export const QUERY_FAILURE_CLASS = `export class SessionQueryFailure extends Error {
    readonly code = 'QUERY_FAILURE';
    constructor(readonly statusCode: number, readonly epoch: number) { super('La lecture ne peut pas être effectuée.'); this.name = 'SessionQueryFailure'; }
}`;

// Statut d'un échec : celui de la réponse HTTP, sinon 0.
export const statusOfError = (
    base
) => `function statusOf(error: unknown): number {
    return error instanceof ${base}ResponseError && Number.isInteger(error.status) && error.status >= 0 && error.status <= 599 ? error.status : 0;
}`;

// Abonnement paresseux à la session (premier abonné, dernier désabonné) et
// instantané mis en cache sur (version, époque), commun aux façades.
export const STORE_MEMBERS = `    private readonly listeners = new Set<() => void>();
    private detach: (() => void) | undefined;
    private version = 0;
    readonly subscribe = (listener: () => void): (() => void) => {
        if (this.listeners.size === 0) this.detach = this.session.subscribe(this.onSession);
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
            if (this.listeners.size === 0) { this.detach?.(); this.detach = undefined; }
        };
    };
    private notify(): void { for (const listener of [...this.listeners]) listener(); }
    private changed(): void { this.version++; this.notify(); }`;

// Hook d'une façade : une façade par composant, lue par
// `useSyncExternalStore` ; le démontage annule l'appel en cours sans rendre la
// façade inutilisable (StrictMode monte, démonte, remonte).
export const facadeHook = (
    base
) => `export function use${base}Facade(): ${base}Facade {
    const socle = useSocle();
    const [facade] = useState(() => new ${base}Facade(socle));
    useSyncExternalStore(facade.subscribe, facade.getSnapshot, facade.getSnapshot);
    useEffect(() => () => facade.dispose(), [facade]);
    return facade;
}`;
