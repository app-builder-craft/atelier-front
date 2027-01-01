const bindingImport =
    "import { SessionChanges, SessionRefresh, completedStage, refreshedProjection, sessionChange, sessionDestination, sessionNextPath, type SessionChange } from './session.refresh';";
const viewImport = "import { SiteVersion } from './site-version';";
const languageChange = `    canReload(): boolean {
        try { return this.key !== null && this.storage?.getItem(this.key) != null; }
        catch { return false; }
    }`;

export function angularRefreshStore() {
    return {
        imports: `${bindingImport}
${viewImport}
import { DestroyRef } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, Router } from '@angular/router';`,
        fields: `
    private readonly router = inject(Router);
    private readonly destroy = inject(DestroyRef);
    private readonly changes = new SessionChanges();
    private readonly changed = signal<SessionChange | null>(null);
    private readonly deployed = signal(false);
    private readonly refresh: SessionRefresh | undefined;
    readonly change = this.changed.asReadonly();
    readonly updateAvailable = this.deployed.asReadonly();
    readonly beforeSessionChange = this.changes.subscribe;
`,
        start: `
        this.refresh = this.view?.fetch ? new SessionRefresh(this.view, this.endpoints, {
            identity: this.identity,
            apply: (identity, result) => this.applyRefresh(identity, result),
            expire: (identity) => this.expire(identity),
        }, inject(RESPONSE_LIMIT), this.locale) : undefined;
        const version = this.view?.fetch ? new SiteVersion(this.view, () => this.deployed.set(true)) : undefined;
        const navigation = this.router.events.subscribe((event) => {
            if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError)
                queueMicrotask(() => this.checkRoute());
        });
        this.destroy.onDestroy(() => { navigation.unsubscribe(); this.refresh?.dispose(); version?.dispose(); });
`,
        methods: `
    private checkRoute(): void {
        if (this.router.currentNavigation() || this.change() === null) return;
        const page: unknown = this.router.routerState.snapshot.root.firstChild?.data['page_id'];
        if (typeof page !== 'string') return;
        const path = this.destination(page);
        if (path !== null && path !== this.router.url) void this.router.navigateByUrl(path, { replaceUrl: true });
    }
${languageChange}
    refreshAccess(): void { this.refresh?.refresh(); }
    expire(identity: string): void {
        const before = this.state();
        if (!before || before.token !== identity) return;
        const change = sessionChange(before, null, SESSION_CONFIGURATION);
        this.changes.notify(change);
        if (this.identity() !== identity) return;
        this.clear(this.epoch(), 'expired');
        this.changed.set(change);
        this.checkRoute();
    }
    private applyRefresh(identity: string, result: unknown): boolean {
        const before = this.state();
        if (!before || before.token !== identity) return false;
        const next = refreshedProjection(result, before, SESSION_CONFIGURATION, this.locale);
        if (serializeTabSession(before, SESSION_APP, SESSION_CONFIGURATION_SHA256) === serializeTabSession(next, SESSION_APP, SESSION_CONFIGURATION_SHA256)) return true;
        const change = sessionChange(before, next, SESSION_CONFIGURATION);
        this.changes.notify(change);
        if (this.state() !== before) return false;
        this.changed.set(change);
        this.persist(next);
        this.state.set(next);
        this.checkRoute();
        return true;
    }
`,
    };
}

export function reactRefreshStore() {
    return {
        imports: `${bindingImport}
${viewImport}`,
        fields: `
    private readonly changes = new SessionChanges();
    private readonly refresh: SessionRefresh | undefined;
    readonly beforeSessionChange = this.changes.subscribe;
`,
        start: `
        this.refresh = this.view?.fetch ? new SessionRefresh(this.view, this.endpoints, {
            identity: () => this.identity(),
            apply: (identity, result) => this.applyRefresh(identity, result),
            expire: (identity) => this.expire(identity),
        }, options.responseBytesLimit, this.locale) : undefined;
        if (this.view?.fetch) new SiteVersion(this.view, () => {
            this.current = Object.freeze({ ...this.current, updateAvailable: true });
            this.emit();
        });
`,
        methods: `
${languageChange}
    refreshAccess(): void { this.refresh?.refresh(); }
    expire(identity: string): void {
        const before = this.current.session;
        if (!before || before.token !== identity) return;
        const change = sessionChange(before, null, SESSION_CONFIGURATION);
        this.changes.notify(change);
        if (this.identity() !== identity) return;
        this.forget();
        this.publish(null, 'expired', change);
    }
    private applyRefresh(identity: string, result: unknown): boolean {
        const before = this.current.session;
        if (!before || before.token !== identity) return false;
        const next = refreshedProjection(result, before, SESSION_CONFIGURATION, this.locale);
        if (serializeTabSession(before, SESSION_APP, SESSION_CONFIGURATION_SHA256) === serializeTabSession(next, SESSION_APP, SESSION_CONFIGURATION_SHA256)) return true;
        const change = sessionChange(before, next, SESSION_CONFIGURATION);
        this.changes.notify(change);
        if (this.current.session !== before) return false;
        this.persist(next);
        this.current = Object.freeze({ ...this.current, session: next, change });
        this.emit();
        return true;
    }
`,
    };
}
