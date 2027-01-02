import {
    responseLimitSource,
    responseStreamSource,
} from './response-limits-renderer.mjs';
import { SITE_VERSION } from './site-version-renderer.mjs';
import { SESSION_REFRESH_STREAM } from './session-refresh-stream.mjs';

export function renderSessionRefresh(binding) {
    return `import { operationMatches, declareOperation } from './operation-access';
import { projectSession, snapshot, pointer, SessionFailure, pendingStage, routePermitted, sessionMenu, canonicalPath, type TabSession } from './session.projection';
import type { SessionConfiguration, SessionEndpoint, SessionMenuItem, SessionStage } from './session.types';
import { readSignal, retryDelay, sessionRequest } from './session.signal';

const BINDING = ${JSON.stringify(binding)};
const refreshAccess = declareOperation({ ...BINDING, method: 'GET', operation_id: '', security_scheme_id: '' });
${binding.signalPath ? 'const signalAccess = declareOperation({ ...refreshAccess, path: BINDING.signalPath });' : ''}
${responseLimitSource()}
${responseStreamSource()}

export interface SessionChange {
    readonly removedPaths: readonly string[];
    readonly removedPermissions: readonly string[];
    readonly removedPageIds: readonly string[];
    readonly expired: boolean;
}

export function refreshedProjection(result: unknown, before: TabSession, config: SessionConfiguration, locale?: string): TabSession {
    const candidate = snapshot(result);
    if (pointer(candidate, config.projection.menu_pointer) === undefined) throw new SessionFailure('SESSION_RESULT');
    const state = projectSession(candidate, config, before.token, locale);
    return Object.freeze({
        ...state,
        acknowledged: new Set([...before.acknowledged].filter((id) => state.stages[id])),
    });
}

function sessionAllows(pageId: string, state: TabSession | null, config: SessionConfiguration): boolean {
    const route = config.routes.find((entry) => entry.page_id === pageId);
    if (!route) return false;
    if (route.access.mode === 'public') {
        const signIn = pageId === config.reconnect_page_id || !config.routes.some(
            (entry) => entry.access.mode === 'public' && entry.page_id !== config.reconnect_page_id);
        return !state || !signIn;
    }
    if (!state) return false;
    const stage = pendingStage(state, config);
    if (stage) return pageId === stage.page_id;
    if ('any_signed_in_user' in route.access && route.access.any_signed_in_user) return true;
    const sourceId = 'path_from_page_id' in route.access ? route.access.path_from_page_id : undefined;
    const source = sourceId === undefined ? route : config.routes.find((entry) => entry.page_id === sourceId);
    return source !== undefined && state.paths.includes(source.path) &&
        routePermitted(source, state.permissions) && routePermitted(route, state.permissions);
}

function firstMenuPath(items: readonly SessionMenuItem[], allowed: ReadonlySet<string>): string | null {
    for (const item of items) {
        if (item.path !== null && allowed.has(item.path)) return item.path;
        const path = firstMenuPath(item.children, allowed);
        if (path !== null) return path;
    }
    return null;
}

export function sessionNextPath(state: TabSession | null, config: SessionConfiguration): string {
    const stage = state ? pendingStage(state, config) : null;
    const nextId = !state ? config.reconnect_page_id : stage?.page_id ?? config.landing_page_id;
    const path = config.routes.find((route) => route.page_id === nextId)?.path ?? '/';
    if (!state || stage || sessionAllows(nextId, state, config)) return path;
    const open = config.routes.filter((route) => canonicalPath(route.path) !== null &&
        !config.stages.some((entry) => entry.page_id === route.page_id) && sessionAllows(route.page_id, state, config));
    const allowed = new Set(open.map((route) => route.path));
    // Le menu d'abord, puis l'ordre des chemins du service, puis une page ouverte à tous.
    return firstMenuPath(sessionMenu(state.menu, state.paths, state.permissions, config, true), allowed) ??
        state.paths.find((entry) => allowed.has(entry)) ??
        open.find((route) => route.access.mode !== 'public')?.path ?? path;
}

export function sessionDestination(pageId: string, state: TabSession | null, config: SessionConfiguration): string | null {
    if (sessionAllows(pageId, state, config)) return null;
    const path = sessionNextPath(state, config);
    // L'accueil sert de dernier écran si aucune page n'est permise.
    return config.routes.some((route) => route.page_id === pageId && route.path === path) ? null : path;
}

// Une relecture peut lever l'étape avant la réponse de sa validation : l'effet
// prévu s'applique quand même. Une étape ni en cours ni levée reste refusée.
export function completedStage(state: TabSession | null, stageId: string, config: SessionConfiguration): SessionStage | null {
    const pending = state ? pendingStage(state, config) : null;
    if (!state || pending?.id === stageId) return pending;
    return state.stages[stageId] === false ? config.stages.find((stage) => stage.id === stageId) ?? null : null;
}

export function sessionChange(before: TabSession, after: TabSession | null, config: SessionConfiguration): SessionChange {
    const paths = new Set(after?.paths);
    const permissions = new Set(after?.permissions);
    // Le dernier écran reste montré sans être permis. Il est calculé une fois par état.
    const shownBefore = sessionNextPath(before, config);
    const shownAfter = sessionNextPath(after, config);
    return Object.freeze({
        removedPaths: Object.freeze(before.paths.filter((path) => !paths.has(path))),
        removedPermissions: Object.freeze(before.permissions.filter((name) => !permissions.has(name))),
        removedPageIds: Object.freeze(config.routes.filter(({ page_id: id, path }) => {
            const allowedBefore = sessionAllows(id, before, config);
            const allowedAfter = sessionAllows(id, after, config);
            return (allowedBefore && !allowedAfter) ||
                (path === shownBefore && !allowedAfter && path !== shownAfter);
        }).map((route) => route.page_id)),
        expired: after === null,
    });
}

export class SessionChanges {
    private readonly listeners = new Set<(change: SessionChange) => void>();
    readonly subscribe = (listener: (change: SessionChange) => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    notify(change: SessionChange): void {
        if (!change.expired && !change.removedPaths.length && !change.removedPermissions.length && !change.removedPageIds.length) return;
        for (const listener of [...this.listeners]) {
            try { listener(change); } catch (error) { globalThis.reportError?.(error); }
        }
    }
}

interface RefreshSession {
    identity(): string | null;
    apply(identity: string, result: unknown): boolean;
    expire(identity: string): void;
}

function boundUrl(path: string, access: typeof refreshAccess, endpoints: readonly SessionEndpoint[]): string | undefined {
    const base = endpoints.find((entry) => entry.contract_id === BINDING.contract_id && entry.service_id === BINDING.service_id)?.base_url;
    if (!base) return;
    const url = base.replace(/\\/$/, '') + path;
    return operationMatches(access, url, 'GET', endpoints) ? url : undefined;
}

const POLL = BINDING.pollSeconds * 1000;
const REQUEST_LIMIT = 10000;
// Le service envoie toujours un signal à l'ouverture : seul un flux encore vivant
// après ce délai prouve qu'il tient.
const SIGNAL_STEADY = 10000;

export class SessionRefresh {
    private identity: string | null = null;
    private validator: string | undefined;
    private reading?: AbortController;
    private streaming?: AbortController;
    private pending = false;
    private active = false;
    private poll?: ReturnType<typeof setTimeout>;
    private retry?: ReturnType<typeof setTimeout>;
    private backoff = 0;
    private retryAt = 0;
    private disposed = false;
    private readonly url: string | undefined;
    private readonly signalUrl: string | undefined;
    private readonly fetcher: typeof fetch;

    constructor(private readonly view: Window, endpoints: readonly SessionEndpoint[], private readonly session: RefreshSession, private readonly limit = RESPONSE_BYTES_LIMIT, private readonly locale = 'fr') {
        this.fetcher = view.fetch.bind(view);
        this.url = boundUrl(BINDING.path, refreshAccess, endpoints);
        this.signalUrl = ${binding.signalPath ? 'boundUrl(BINDING.signalPath, signalAccess, endpoints)' : 'undefined'};
        view.document.addEventListener('visibilitychange', this.sync);
        view.addEventListener('online', this.online);
        view.addEventListener('offline', this.sync);
        view.addEventListener('pagehide', this.stop);
        view.addEventListener('pageshow', this.sync);
        this.sync();
    }

    readonly sync = (): void => {
        const identity = this.session.identity();
        if (identity !== this.identity) {
            this.stop();
            this.identity = identity;
            this.validator = undefined;
            this.backoff = 0;
            this.retryAt = 0;
        }
        const active = !this.disposed && this.url && identity &&
            this.view.document.visibilityState === 'visible' && this.view.navigator.onLine;
        if (!active) { this.stop(); return; }
        if (this.active) return;
        this.active = true;
        this.refresh();
        this.schedulePoll(Math.random() * POLL);
        this.connect();
    };

    private readonly online = (): void => {
        if (this.active) this.refresh();
        else this.sync();
    };

    private readonly stop = (): void => {
        this.active = false;
        this.pending = false;
        this.reading?.abort();
        this.streaming?.abort();
        this.streaming = undefined;
        clearTimeout(this.poll);
        clearTimeout(this.retry);
        this.retry = undefined;
    };

    dispose(): void {
        this.disposed = true;
        this.stop();
        this.view.document.removeEventListener('visibilitychange', this.sync);
        this.view.removeEventListener('online', this.online);
        this.view.removeEventListener('offline', this.sync);
        this.view.removeEventListener('pagehide', this.stop);
        this.view.removeEventListener('pageshow', this.sync);
    }

    private schedulePoll(delay: number): void {
        this.poll = setTimeout(() => {
            if (!this.active) return;
            this.refresh();
            this.schedulePoll(POLL);
        }, delay);
    }

    refresh(): void {
        if (!this.active || !this.url || !this.identity) return;
        if (this.reading) { this.pending = true; return; }
        const controller = new AbortController();
        this.reading = controller;
        void this.read(this.url, this.identity, controller).finally(() => {
            this.reading = undefined;
            if (this.pending) {
                this.pending = false;
                this.refresh();
            }
        });
    }

    private async read(url: string, identity: string, controller: AbortController): Promise<void> {
        const current = () => !controller.signal.aborted && this.session.identity() === identity;
        const deadline = setTimeout(() => controller.abort(), REQUEST_LIMIT);
        try {
            const headers: Record<string, string> = { Accept: 'application/json' };
            if (this.validator !== undefined) headers['If-None-Match'] = this.validator;
            const response = await sessionRequest(this.fetcher, url, identity, controller, headers, this.locale);
            if (!current()) return;
            if (response.status === 401) this.session.expire(identity);
            if (response.status !== 200 || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
                await response.body?.cancel();
                return;
            }
            const result = await readResponseJson(response, this.limit, controller);
            if (current() && this.session.apply(identity, result) && current()) {
                this.validator = response.headers.get('ETag') ?? undefined;
            }
        } catch {
            // Réseau, projection refusée ou délai : le prochain signal ou sondage reprend.
        } finally {
            clearTimeout(deadline);
            controller.abort();
        }
    }

    private connect(): void {
        if (!this.active || !this.signalUrl || !this.identity || this.streaming) return;
        const wait = this.retryAt - Date.now();
        if (wait > 0) {
            this.retry = setTimeout(() => this.connect(), Math.min(wait, 2147483647));
            return;
        }
        const controller = new AbortController();
        this.streaming = controller;
        void this.listen(this.signalUrl, this.identity, controller);
    }

    private async listen(url: string, identity: string, controller: AbortController): Promise<void> {
        let wait = 0;
        const deadline = setTimeout(() => controller.abort(), REQUEST_LIMIT);
        try {
            const response = await sessionRequest(this.fetcher, url, identity, controller, { Accept: 'text/event-stream' }, this.locale);
            clearTimeout(deadline);
            if (controller.signal.aborted || this.session.identity() !== identity) return;
            if (response.status === 401) {
                this.session.expire(identity);
                await response.body?.cancel();
                return;
            }
            wait = retryDelay(response);
            const opened = Date.now();
            if (response.status === 200) await readSignal(response, controller, () => this.refresh(), () => { if (Date.now() - opened >= SIGNAL_STEADY) this.backoff = 0; });
            else await response.body?.cancel();
        } catch {
            // Une coupure du flux reprend par une relecture.
        } finally {
            clearTimeout(deadline);
            controller.abort();
            if (this.streaming === controller) {
                this.streaming = undefined;
                this.refresh();
                const factor = 2 ** this.backoff;
                const minimum = Math.min(500 * factor, 15000);
                const maximum = Math.min(2500 * factor, 30000);
                this.backoff = Math.min(this.backoff + 1, 6);
                this.retryAt = Date.now() + Math.max(wait, minimum + Math.random() * (maximum - minimum));
                this.connect();
            }
        }
    }
}
`;
}

export function sessionRefreshFiles(binding) {
    return binding
        ? {
              'session.refresh.ts': renderSessionRefresh(binding),
              'session.signal.ts': SESSION_REFRESH_STREAM,
              'site-version.ts': SITE_VERSION,
          }
        : {};
}
