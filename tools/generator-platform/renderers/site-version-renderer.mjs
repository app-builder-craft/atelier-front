// Les points d'entrée hachés de la construction identifient le code actif.
export const SITE_VERSION = String.raw`
function versionSources(html: string, base: string): readonly string[] {
    const assets = [];
    for (const tag of html.matchAll(/<(?:script|link)\s+[^>]*>/gi)) {
        const type = /\b(?:type|rel)=["'](module|stylesheet)["']/i.exec(tag[0]);
        const path = /\b(?:src|href)=["']([^"']+)["']/i.exec(tag[0]);
        if (type && path) assets.push(new URL(path[1], base).href);
    }
    return assets.sort();
}

export class SiteVersion {
    private readonly installed: string;
    private readonly entry: string;
    private readonly base: string;
    private etag: string | null = null;
    private timer?: ReturnType<typeof setInterval>;
    private request?: AbortController;
    private disposed = false;

    constructor(private readonly view: Window, private readonly available: () => void) {
        const document = view.document;
        this.base = document.baseURI;
        this.installed = JSON.stringify(versionSources(
            Array.from(document.querySelectorAll('script[type="module"][src],link[rel="stylesheet"][href]'), (tag) => tag.outerHTML).join(''),
            this.base,
        ));
        // Cette adresse conserve la langue servie et passe hors du cache de sw.js.
        const entry = new URL(document.location.href);
        entry.search = '?site-version';
        entry.hash = '';
        this.entry = entry.href;
        if (this.installed === '[]') return;
        document.addEventListener('visibilitychange', this.sync);
        view.addEventListener('online', this.sync);
        view.addEventListener('pagehide', this.pause);
        view.addEventListener('pageshow', this.sync);
        this.sync();
    }

    private readonly sync = (): void => {
        if (this.disposed) return;
        if (this.view.document.visibilityState !== 'visible') { this.pause(); return; }
        if (this.timer === undefined) this.timer = setInterval(() => void this.check(), 30000);
        void this.check();
    };

    private readonly pause = (): void => {
        this.request?.abort();
        clearInterval(this.timer);
        this.timer = undefined;
    };

    dispose(): void {
        this.disposed = true;
        this.pause();
        this.view.document.removeEventListener('visibilitychange', this.sync);
        this.view.removeEventListener('online', this.sync);
        this.view.removeEventListener('pagehide', this.pause);
        this.view.removeEventListener('pageshow', this.sync);
    }

    private async check(): Promise<void> {
        if (this.request || this.disposed || !this.view.navigator.onLine) return;
        const controller = new AbortController();
        this.request = controller;
        const deadline = setTimeout(() => controller.abort(), 10000);
        try {
            const response = await this.view.fetch(this.entry, {
                cache: 'no-store', redirect: 'error', credentials: 'same-origin', signal: controller.signal,
            });
            if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/html')) {
                await response.body?.cancel();
                return;
            }
            const sources = versionSources(await response.text(), this.base);
            if (controller.signal.aborted || !sources.length) return;
            const etag = response.headers.get('ETag');
            const changed = JSON.stringify(sources) !== this.installed ||
                (this.etag !== null && etag !== null && etag !== this.etag);
            if (changed) {
                this.dispose();
                this.available();
            } else this.etag = etag;
        } catch {
            // Une indisponibilité du document sera retentée au prochain passage.
        } finally {
            clearTimeout(deadline);
            this.request = undefined;
        }
    }
}
`;
