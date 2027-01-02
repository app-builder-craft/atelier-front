import { sessionRefreshFiles } from './session-refresh-renderer.mjs';
import { reactRefreshStore } from './session-refresh-store.mjs';
import {
    challengeFiles,
    challengeStore,
} from './session-challenge-renderer.mjs';
import { renderOperationAccess } from './session-operation-access.mjs';
import { renderSocleErrorTexts } from './socle-error-texts.mjs';
import {
    responseLimitSource,
    responseStreamSource,
} from './response-limits-renderer.mjs';
import { boundApplicationTexts } from '../core/application-texts.mjs';
import { sessionStoreConfiguration } from './session-revocation-renderer.mjs';
// Lot 2, étape D, commit 12 (conception v1 § 4.6, v3 V3.7 et V3.9 ligne 12 ;
// ADR-0086 de l'atelier 1 : hooks, contexte local, `useSyncExternalStore` pour un
// magasin externe, React Router déclaratif) : session React du socle, gardée
// dans l'onglet DÈS SA NAISSANCE (cadrage § 22). Même structure que la session
// Angular, contenu React natif ; mêmes fonctions PURES (`session.projection.ts`
// rendu par la MÊME source), même configuration rendue, même empreinte.
// Aucune abstraction commune aux deux piles : deux renderers frères, le même
// modèle en entrée.
import { readFile } from 'node:fs/promises';

import { sessionRenderConfiguration } from '../core/application-design-session.mjs';
import { configurationDigest } from '../core/page-session-reference.mjs';
import {
    renderSessionProjection,
    sessionEndpointToken,
    sessionServices,
    tabSessionKey,
} from './angular-application-session-renderer.mjs';
import { ownPages } from './session-own-pages-renderer.mjs';
import { sessionMain, sessionRoutes } from './react-session-coque.mjs';
import {
    renderReactConnectivitySpec,
    renderReactSessionGuardSpec,
    renderReactSessionNavigationSpec,
} from './react-session-specs.mjs';

// Erreurs natives du socle, sans framework, communes aux deux piles : relues
// dans `libs/shared/domain` de l'atelier.
export const REACT_SESSION_NATIVE_SOURCES = Object.freeze({
    'native-errors/domain-error.abstract.ts':
        'libs/shared/domain/src/lib/errors/domain-error.abstract.ts',
    'native-errors/http/invalid-payload.error.ts':
        'libs/shared/domain/src/lib/errors/http/invalid-payload.error.ts',
    'native-errors/http/server-response.error.ts':
        'libs/shared/domain/src/lib/errors/http/server-response.error.ts',
});

// Les MÊMES interfaces que la session Angular, sans jeton d'injection.
function sessionTypes(accessType = '', actions = false) {
    return `export interface SessionProducer {
    readonly page_id: string;
    readonly action_id: string;
    readonly response_status: number;
    readonly result_model_id: string;
}
export interface SessionStage {
    readonly id: string;
    readonly page_id: string;
    readonly predicate: { readonly pointer: string; readonly operator: 'is-null' | 'is-true' };
    readonly completion: {
        readonly producer: SessionProducer;
        readonly effect: 'acknowledge' | 'clear-and-reconnect';
        readonly result_condition?: { readonly pointer: string; readonly equals: boolean };
    };
}
export interface SessionRoute {
    readonly page_id: string;
    readonly path: string;
    readonly access: { readonly mode: 'public' | 'authenticated' | 'authorized'; readonly permissions: readonly string[]${accessType} };
}
export interface SessionConfiguration {
    readonly storage: 'tab';
    readonly producer: SessionProducer;
    readonly projection: {
        readonly token_pointer: string; readonly subject_pointer: string;
        readonly menu_pointer: string; readonly allowed_paths_pointer: string;
        readonly permissions_pointer?: string;
    };
    readonly stages: readonly SessionStage[];
    readonly landing_page_id: string;
    readonly reconnect_page_id: string;
    readonly logout_label: string;
    readonly menu: { readonly label_pointer: string; readonly path_pointer: string; readonly children_pointer?: string${actions ? '; readonly actions_pointer: string' : ''} };
    readonly routes: readonly SessionRoute[];
}
export interface SessionEndpoint {
    readonly contract_id: string;
    readonly service_id: string;
    readonly base_url: string;
}
export interface SessionMenuItem {
    readonly id: string;
    readonly label: string;
    readonly path: string | null;
    readonly children: readonly SessionMenuItem[];
}
// Ce que la page de connexion dit une fois : jamais gardé, jamais une donnée.
export type SessionNotice = '' | 'expired' | 'unconfirmed';
export interface ApplicationSessionPort {
    epoch(): number;
    connected(): boolean;${actions ? '\n    hasPermission(name: string): boolean;' : ''}
    establish(producer: SessionProducer, result: unknown, epoch: number): string;
    complete(stageId: string, producer: SessionProducer, result: unknown, epoch: number): string;
}
`;
}

// Magasin de session SANS framework : construit UNE fois par document, au
// module de la coque, avant le premier rendu du routeur (V3.7.3) ; la reprise
// de l'onglet est SYNCHRONE dans son constructeur. État gelé `{ epoch,
// session }`, lu par `useSyncExternalStore`. Même logique, même ordre de
// contrôles que le magasin Angular.
function sessionStore(config, appName, challenge, refresh, localized) {
    const live = refresh ? reactRefreshStore() : undefined;
    const own = ownPages(config);
    return `${live ? live.imports + '\n' : ''}${challenge ? "import { createSignIn } from './session.challenge';\n" : ''}import type { ApplicationSessionPort, SessionConfiguration, SessionEndpoint, SessionMenuItem, SessionNotice, SessionProducer, SessionStage } from './session.types';
import { pendingStage, pointer, projectSession, snapshot, sessionMenu, ${live ? '' : 'routePermitted, '}restoreTabSession, serializeTabSession, staleTabSessionKeys,
    SessionFailure, TAB_SESSION_MAX_CHARS, type TabSession } from './session.projection';

${localized ? "import { LOCALE } from '../i18n/messages';" : "const LOCALE = 'fr';"}
import { operationMatches, type OperationAccess } from './operation-access';
export const SESSION_CONFIGURATION: SessionConfiguration = ${JSON.stringify(sessionStoreConfiguration(config))};
// Empreinte de la configuration rendue (V3.7.10) : une session gardée sous
// une autre configuration (étapes, pointeurs, protocole) est effacée.
export const SESSION_CONFIGURATION_SHA256 = ${JSON.stringify(configurationDigest(challenge ? { ...config, challenge } : config))};
const SESSION_APP = ${JSON.stringify(appName)};
function sameProducer(left: SessionProducer, right: SessionProducer): boolean {
    return left.page_id === right.page_id && left.action_id === right.action_id &&
        left.response_status === right.response_status && left.result_model_id === right.result_model_id;
}
// Stockage de session de l'onglet, ou rien : indisponible (SecurityError quand
// la persistance est bloquée), la session vit en mémoire pour ce document.
function tabStorage(view: Window | null): Storage | null {
    try { return view?.sessionStorage ?? null; } catch { return null; }
}
export interface ApplicationSessionOptions {
    // Clé de la session de l'onglet, fournie par la COQUE (seule porteuse du
    // préfixe du produit) ; \`null\` : session en mémoire pour ce document.
    readonly storageKey: string | null;
    readonly endpoints?: readonly SessionEndpoint[];
    // Fenêtre du document ; absente, celle du navigateur.
    readonly view?: Window | null;${live ? '\n    readonly responseBytesLimit?: number;' : ''}
}
export interface SessionSnapshot {
    readonly epoch: number;
    readonly session: TabSession | null;
    readonly notice: SessionNotice;${live ? '\n    readonly change: SessionChange | null;\n    readonly updateAvailable: boolean;' : ''}
}
export class ApplicationSession implements ApplicationSessionPort {
    readonly locale = LOCALE;
    readonly endpoints: readonly SessionEndpoint[];
    private readonly key: string | null;
    private readonly view: Window | null;
    private readonly storage: Storage | null;
    private readonly listeners = new Set<() => void>();
    private current: SessionSnapshot;${live?.fields ?? ''}
    // Reprise SYNCHRONE, avant la première décision de route.
    constructor(options: ApplicationSessionOptions) {
        this.key = options.storageKey;
        this.endpoints = Object.freeze([...(options.endpoints ?? [])]);
        this.view = options.view === undefined ? (typeof window === 'undefined' ? null : window) : options.view;
        this.storage = this.key === null ? null : tabStorage(this.view);
        this.current = Object.freeze({ epoch: 0, session: this.restore(), notice: ''${live ? ', change: null, updateAvailable: false' : ''} });${live ? '\n        if (this.current.session) this.persist(this.current.session);' : ''}${live?.start ?? ''}
    }
    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    readonly getSnapshot = (): SessionSnapshot => this.current;
    private publish(session: TabSession | null, notice: SessionNotice = ''${live ? ', change: SessionChange | null = null' : ''}): void {
        this.current = Object.freeze({ ${live ? '...this.current, ' : ''}epoch: this.current.epoch + 1, session, notice${live ? ', change' : ''} });
${
    live
        ? `        this.refresh?.sync();
        this.emit();
    }
    private emit(): void {
`
        : ''
}        for (const listener of [...this.listeners]) listener();
    }
    epoch(): number { return this.current.epoch; }
    // IDENTITÉ de la session, son jeton ; l'époque change aussi à chaque étape acquittée.
    identity(): string | null { return this.current.session?.token ?? null; }
    connected(): boolean { return this.current.session !== null; }
    stage(): SessionStage | null {
        const session = this.current.session;
        return session ? pendingStage(session, SESSION_CONFIGURATION) : null;
    }
    menu(): readonly SessionMenuItem[] {
        const state = this.current.session;
        return !state || this.stage()${live ? ' || state.locale !== this.locale' : ''} ? Object.freeze([]) : sessionMenu(state.menu, state.paths, state.permissions, SESSION_CONFIGURATION);
    }
${
    config.menu.actions_pointer
        ? `    hasPermission(name: string): boolean {
        return !this.stage() && this.current.session?.permissions.includes(name) === true;
    }
`
        : ''
}    private restore(): TabSession | null {
        const storage = this.storage;
        const key = this.key;
        if (!storage || key === null) return null;
        try {
            for (const stale of staleTabSessionKeys(Array.from({ length: storage.length }, (_, index) => storage.key(index)), key, SESSION_APP))
                storage.removeItem(stale);
            // Copie de l'onglet ouvreur (norme HTML) : effacée, jamais reprise.
            if (this.view?.opener !== null) {
                storage.removeItem(key);
                return null;
            }
            const raw = storage.getItem(key);
            if (raw === null) return null;
            try {
                return restoreTabSession(raw, SESSION_APP, SESSION_CONFIGURATION_SHA256, SESSION_CONFIGURATION);
            } catch {
                storage.removeItem(key);
                return null;
            }
        } catch {
            return null;
        }
    }
    private persist(session: TabSession): void {
        const storage = this.storage;
        if (!storage || this.key === null) return;
        try {
            const value = serializeTabSession(session, SESSION_APP, SESSION_CONFIGURATION_SHA256);
            if (value.length > TAB_SESSION_MAX_CHARS) storage.removeItem(this.key);
            else storage.setItem(this.key, value);
        } catch {
            this.forget();
        }
    }
    private forget(): void {
        try {
            if (this.storage && this.key !== null) this.storage.removeItem(this.key);
        } catch {
            // Stockage indisponible : rien n'est gardé.
        }
    }
    path(pageId: string): string {
        const route = SESSION_CONFIGURATION.routes.find((entry) => entry.page_id === pageId);
        if (!route) throw new SessionFailure('SESSION_RESULT');
        return route.path;
    }
    nextPath(): string { ${live ? 'return sessionNextPath(this.current.session, SESSION_CONFIGURATION);' : 'return this.path(!this.connected() ? SESSION_CONFIGURATION.reconnect_page_id : this.stage()?.page_id ?? SESSION_CONFIGURATION.landing_page_id);'} }
${live?.methods ?? ''}    ${challenge ? challengeStore : ''}establish(producer: SessionProducer, result: unknown, epoch: number): string {
        if (epoch !== this.epoch()) throw new SessionFailure('SESSION_CHANGED');
        if (!sameProducer(producer, SESSION_CONFIGURATION.producer)) throw new SessionFailure('SESSION_RESULT');
        const session = projectSession(snapshot(result), SESSION_CONFIGURATION${live ? ', undefined, this.locale' : ''});
        this.publish(session);
        this.persist(session);
        return this.nextPath();
    }
    complete(stageId: string, producer: SessionProducer, result: unknown, epoch: number): string {
        if (epoch !== this.epoch()) throw new SessionFailure('SESSION_CHANGED');
        const state = this.current.session;
        const stage = ${live ? 'completedStage(state, stageId, SESSION_CONFIGURATION)' : 'this.stage()'};
        if (!state || !stage || stage.id !== stageId || !sameProducer(producer, stage.completion.producer)) throw new SessionFailure('SESSION_RESULT');
        const condition = stage.completion.result_condition;
        if (condition && pointer(snapshot(result), condition.pointer) !== condition.equals) throw new SessionFailure('SESSION_RESULT');
        if (stage.completion.effect === 'clear-and-reconnect') this.clear(epoch);
        else ${live ? 'if (state.stages[stageId]) ' : ''}{
            const next: TabSession = Object.freeze({ ...state, acknowledged: new Set<string>([...state.acknowledged, stageId]) });
            this.publish(next);
            this.persist(next);
        }
        return this.nextPath();
    }
    // Déconnexion, 401, effet clear-and-reconnect : la clé de l'onglet est
    // effacée, PUIS l'état.
    clear(epoch = this.epoch(), notice: SessionNotice = ''): boolean {
        if (epoch !== this.epoch()) return false;
        const wasConnected = this.connected();
        this.forget();
        this.publish(null, wasConnected ? notice : '');
        return wasConnected;
    }
    destination(pageId: string): string | null {
${
    live
        ? '        return sessionDestination(pageId, this.current.session, SESSION_CONFIGURATION);'
        : `        const route = SESSION_CONFIGURATION.routes.find((entry) => entry.page_id === pageId);
        if (!route) return this.nextPath();
        if (route.access.mode === 'public') return this.connected()${own.signInOnly} ? this.nextPath() : null;
        if (!this.connected()) return this.nextPath();
        const stage = this.stage();
        if (stage) return pageId === stage.page_id ? null : this.path(stage.page_id);
        if (pageId === SESSION_CONFIGURATION.landing_page_id${own.opened}) return null;
        const state = this.current.session;
        ${own.check}return state && state.paths.includes(route.path) && routePermitted(route, state.permissions) ? null : this.nextPath();`
}
    }
    // Frontière du Bearer (décision T-C2, ADR 0108) : la MÊME règle que
    // l'intercepteur Angular. \`null\` : la requête n'est pas protégée.
    authorize(url: string, method: string,operation?:OperationAccess): string | null {
        if (!operationMatches(operation,url,method,this.endpoints)) return null;
        const token = this.current.session?.token;
        if (!token) throw new SessionFailure('SESSION_REQUIRED');
        return 'Bearer ' + token;
    }
}
`;
}

// Transport du socle, SEUL point de passage des requêtes de ses clients
// (équivalent de l'intercepteur Angular) : une opération publique
// (\`skipAuth\`) part sans jeton, sans cache, sans redirection ni identifiants ;
// une opération protégée porte le Bearer sous les mêmes options ; une réponse
// arrivée après un changement de SESSION est refusée (SESSION_CHANGED) ; un
// 401 efface la session qui a envoyé la requête (la garde de route,
// re-rendue, renvoie à la reconnexion). La comparaison porte sur l'IDENTITÉ
// de la session (son jeton), jamais sur l'époque, qui change aussi quand une
// étape de la MÊME session est acquittée (revue B de l'étape D, B-3) : un 401
// arrivé après l'acquittement efface la session ; celui d'une session
// précédente (reconnexion) n'efface pas la nouvelle. Toute autre requête
// part telle quelle.
function sessionTransport(refresh) {
    return `import { SessionFailure } from './session.projection';
import type { ApplicationSession } from './session.store';
import { serviceRequest } from './operation-access';

${responseLimitSource()}
${responseStreamSource()}
export type SocleFetch = (input: string, init: RequestInit) => Promise<Response>;
export interface SocleRequestInit extends Omit<RequestInit, 'headers' | 'cache' | 'redirect' | 'credentials'> {
    readonly headers?: Readonly<Record<string, string>>;
    // Opération PUBLIQUE du contrat : jamais de jeton.
    readonly skipAuth?: boolean;
    readonly operation?: import('./operation-access').OperationAccess;
}
export class SessionTransport {
    private readonly session: ApplicationSession;
    private readonly fetcher: SocleFetch;
    private readonly limit:number;
    constructor(session: ApplicationSession, fetcher: SocleFetch = (input, init) => fetch(input, init),limit?:number) {
        this.limit=responseLimit(limit);
        this.session = session;
        this.fetcher = fetcher;
    }
    async requestJson(url: string, init: SocleRequestInit = {}): Promise<{response: Response; payload: unknown}> {
        const controller = new AbortController();
        const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
        const response = await this.request(url, { ...init, signal });
        const identity = this.session.identity();
        let payload: unknown;
        try {
            payload = await readResponseJson(response, this.limit, controller);
        } catch (error) {
            if (this.session.identity() !== identity) throw new SessionFailure('SESSION_CHANGED');
            if (!(error instanceof SyntaxError)) throw error;
        }
        if (this.session.identity() !== identity) throw new SessionFailure('SESSION_CHANGED');
        return { response, payload };
    }
    async request(url: string, init: SocleRequestInit = {}): Promise<Response> {
        const { skipAuth = false, headers: supplied = {}, operation, ...rest } = init;
        const service = serviceRequest(url, this.session.endpoints);
        const headers = { ...supplied };
        if (service) {
            for (const name of Object.keys(headers)) if (name.toLowerCase() === 'accept-language') delete headers[name];
            headers['Accept-Language'] = this.session.locale;
        }
        if (skipAuth) return this.fetcher(url, { ...rest, headers: { ...headers }, cache: 'no-store', redirect: 'error', credentials: 'omit' });
        const authorization = this.session.authorize(url, rest.method ?? 'GET',operation);
        if (authorization === null) return this.fetcher(url, { ...rest, headers, ...(service ? { redirect: 'error' } : {}) });
        const identity = this.session.identity();
        let response: Response;
        try {
            response = await this.fetcher(url, { ...rest, headers: { ...headers, Authorization: authorization }, cache: 'no-store', redirect: 'error', credentials: 'omit' });
        } catch (error) {
            if (this.session.identity() !== identity) throw new SessionFailure('SESSION_CHANGED');
            throw error;
        }
        if (this.session.identity() !== identity) throw new SessionFailure('SESSION_CHANGED');
${
    refresh
        ? `        if (response.status === 401 && identity !== null) this.session.expire(identity);
        if (response.status === 403) this.session.refreshAccess();`
        : "        if (response.status === 401) this.session.clear(this.session.epoch(), 'expired');"
}
        return response;
    }
}
`;
}

function sessionContext(refresh) {
    return `import { createContext, useContext, ${refresh ? 'useMemo, ' : ''}useSyncExternalStore, type ReactNode } from 'react';
import { ApplicationConnectivity } from './connectivity';
import { SessionFailure } from './session.projection';
import { ApplicationSession, type ApplicationSessionOptions, type SessionSnapshot } from './session.store';
import { SessionTransport, type SocleFetch } from './session.transport';

export interface Socle {
    readonly session: ApplicationSession;
    readonly transport: SessionTransport;
    readonly connectivity: ApplicationConnectivity;
}
export interface SocleOptions extends ApplicationSessionOptions {
    readonly fetch?: SocleFetch;
    readonly responseBytesLimit?:number;
}
// Le socle d'un document : sa session (reprise de l'onglet, synchrone), son
// transport et sa connectivité. Créé UNE fois, au module de la coque.
export function createSocle(options: SocleOptions): Socle {
    const session = new ApplicationSession(options);
    const view = options.view === undefined ? (typeof window === 'undefined' ? null : window) : options.view;
    return Object.freeze({ session, transport: new SessionTransport(session, options.fetch,options.responseBytesLimit), connectivity: new ApplicationConnectivity(view) });
}
const SocleContext = createContext<Socle | null>(null);
export function SocleProvider({ socle, children }: { readonly socle: Socle; readonly children: ReactNode }) {
${
    refresh
        ? `    const projection = useSyncExternalStore(socle.session.subscribe, () => socle.session.getSnapshot().session);
    const value = useMemo(() => projection ? { ...socle } : socle, [socle, projection]);
    return <SocleContext value={value}>{children}</SocleContext>;`
        : '    return <SocleContext value={socle}>{children}</SocleContext>;'
}
}
export function useSocle(): Socle {
    const socle = useContext(SocleContext);
    if (!socle) throw new SessionFailure('SESSION_REQUIRED');
    return socle;
}
// Session publique de l'appli (état, menu, déconnexion) : jamais le
// transport, que seuls les clients du socle emploient.
export function useApplicationSession(): ApplicationSession {
    return useSocle().session;
}
// État de la session (époque, session gelée), relu à chaque changement.
export function useSessionSnapshot(): SessionSnapshot {
    const { session } = useSocle();
    return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
}
`;
}

// Connectivité du document (G1) : valeur initiale lue dans
// \`navigator.onLine\`, suivie par les événements \`online\` et \`offline\` ;
// hors navigateur, la valeur reste vraie. La composition l'expose ; la page ne
// lit que la composition.
function connectivity() {
    return `import { useSyncExternalStore } from 'react';

export class ApplicationConnectivity {
    private state = true;
    private readonly listeners = new Set<() => void>();
    private readonly view: Window | null;
    private readonly up = (): void => this.set(true);
    private readonly down = (): void => this.set(false);
    constructor(view: Window | null) {
        this.view = view;
        if (!view) return;
        this.state = view.navigator.onLine !== false;
        view.addEventListener('online', this.up);
        view.addEventListener('offline', this.down);
    }
    // Fin du document (ou d'un test) : les écouteurs de la fenêtre sont retirés.
    dispose(): void {
        this.view?.removeEventListener('online', this.up);
        this.view?.removeEventListener('offline', this.down);
    }
    private set(value: boolean): void {
        if (value === this.state) return;
        this.state = value;
        for (const listener of [...this.listeners]) listener();
    }
    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    readonly online = (): boolean => this.state;
}
// \`connectivity\` : celle du socle (\`useSocle().connectivity\`).
export function useOnline(connectivity: ApplicationConnectivity): boolean {
    return useSyncExternalStore(connectivity.subscribe, connectivity.online, connectivity.online);
}
`;
}

function sessionGuard() {
    return `import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useSessionSnapshot, useSocle } from './session.context';

// Garde de route de la session : la page déclarée, ou la destination que la
// session impose (reconnexion, étape en cours, accueil), sans la rendre.
export function SessionGuard({ pageId, children }: { readonly pageId: string; readonly children: ReactNode }) {
    const { session } = useSocle();
    useSessionSnapshot();
    const destination = session.destination(pageId);
    return destination === null ? children : <Navigate replace to={destination} />;
}
`;
}

// Résolveur de la base d'un service, par service de la session, nommé comme
// le jeton Angular (\`sessionEndpointToken\`), mêmes règles de validation. Le
// filtre compare \`contract_id\` et \`service_id\` à des LITTÉRAUX dans
// l'initialiseur exporté : c'est la forme que lit \`shellServiceBinding\`
// (\`core/external-action-request.mjs\`) avant toute publication.
function serviceEndpoints(config) {
    const services = sessionServices(config);
    return `import { SessionFailure } from './session.projection';
import type { SessionEndpoint } from './session.types';

function serviceBase(bound: readonly SessionEndpoint[]): string {
    if (bound.length !== 1) throw new SessionFailure('SESSION_ENDPOINT');
    const raw = bound[0].base_url;
    if (typeof raw !== 'string' || raw !== raw.trim() || /\\s|[%\\\\]/.test(raw) || /(?:^|\\/)\\.\\.?(?:\\/|$)/.test(raw)) throw new SessionFailure('SESSION_ENDPOINT');
    let url: URL;
    try { url = new URL(raw); } catch { throw new SessionFailure('SESSION_ENDPOINT'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new SessionFailure('SESSION_ENDPOINT');
    return url.href.replace(/\\/$/, '');
}
${[...services]
    .map(
        ([
            serviceId,
            contractId,
        ]) => `export const ${sessionEndpointToken(serviceId)} = (endpoints: readonly SessionEndpoint[]): string =>
    serviceBase(endpoints.filter((endpoint) => endpoint.contract_id === ${JSON.stringify(contractId)} && endpoint.service_id === ${JSON.stringify(serviceId)}));`
    )
    .join('\n')}
`;
}

async function renderReactSessionSupport(accessType, actions) {
    const files = { 'session.types.ts': sessionTypes(accessType, actions) };
    for (const [target, source] of Object.entries(REACT_SESSION_NATIVE_SOURCES))
        files[target] = await readFile(
            new URL('../../../' + source, import.meta.url),
            'utf8'
        );
    return files;
}

// Session React d'une appli EXTÉRIEURE (`layout` : spécifieurs du socle, de
// l'entrée de la coque et de la carte des pages). Le mode interne n'a pas de
// session React : refus nommé. `routePattern` : motif des chemins de route
// (P-A4, spec de navigation). Rend les fichiers de la coque, chemins relatifs
// à elle ; la session vit sous `src/app/session/` (la disposition la range
// dans le socle).
export async function renderReactApplicationSession({
    challenge,
    design,
    experience,
    refresh,
    prefix,
    appName,
    layout,
    routePattern,
}) {
    if (typeof appName !== 'string' || !appName)
        throw new Error('APP_SESSION_APP_NAME');
    if (!layout) throw new Error('APP_SESSION_REACT_EXTERNAL_ONLY');
    const config = sessionRenderConfiguration(design, experience);
    const actions = config.menu.actions_pointer !== undefined;
    const key = JSON.stringify(tabSessionKey(prefix, appName));
    const own = ownPages(config);
    const session = {
        ...(await renderReactSessionSupport(own.accessType, actions)),
        'session.projection.ts': renderSessionProjection(
            false,
            own.public,
            !challenge,
            actions,
            refresh
        ),
        'operation-access.ts': renderOperationAccess(false),
        ...sessionRefreshFiles(refresh),
        'session.store.ts': sessionStore(
            config,
            appName,
            challenge,
            refresh,
            Boolean(boundApplicationTexts(design))
        ),
        'session.transport.ts': sessionTransport(refresh),
        'session.context.tsx': sessionContext(refresh),
        'session.guard.tsx': sessionGuard(),
        'session.guard.spec.tsx': renderReactSessionGuardSpec(),
        'connectivity.ts': connectivity(),
        'connectivity.spec.ts': renderReactConnectivitySpec(),
        'session.navigation.spec.ts': renderReactSessionNavigationSpec(
            routePattern,
            challenge ? appName : undefined,
            design,
            experience
        ),
        'service-endpoints.ts': serviceEndpoints(config),
        'index.ts': `export * from './session.types';
export * from './native-errors/http/invalid-payload.error';
export * from './native-errors/http/server-response.error';
export * from './session.projection';
export * from './session.store';
export * from './session.transport';
export * from './session.context';
export * from './session.guard';
export * from './service-endpoints';
export * from './connectivity';
`,
    };
    const sources = boundApplicationTexts(design)
        ? renderSocleErrorTexts(
              session,
              ['socle.error.session'],
              '../i18n/messages'
          )
        : session;
    return {
        ...Object.fromEntries(
            Object.entries(sources).map(([path, content]) => [
                'src/app/session/' + path,
                content,
            ])
        ),
        ...challengeFiles(config, challenge, layout, false),
        'src/app/app.routes.tsx': sessionRoutes(
            config,
            layout,
            Boolean(boundApplicationTexts(design))
        ),
        'src/main.tsx': sessionMain(key, layout),
    };
}
