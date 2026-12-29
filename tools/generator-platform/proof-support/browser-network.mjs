import { readFile, realpath } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';

export const ORIGIN = 'https://fixture.example';
export const cutConnection = (route) => route.abort('internetdisconnected');
const MIME = {
    '.css': 'text/css',
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.webmanifest': 'application/manifest+json',
    '.woff2': 'font/woff2',
};

function initiatingFrame(request, pages) {
    try {
        const frame = request.frame();
        return [...pages].some((page) => frame === page.mainFrame())
            ? frame.url()
            : undefined;
    } catch {
        return undefined;
    }
}

async function staticFile(subject, document, pathname) {
    const [, lang, ...rest] = pathname.split('/');
    const localized = subject.languages.some(({ code }) => code === lang);
    const root = resolve(subject.build, localized ? lang : subject.locale);
    const raw = (localized ? rest : [lang, ...rest]).join('/');
    const path = document ? 'index.html' : decodeURIComponent(raw);
    const file = resolve(root, path);
    const child = relative(root, file);
    if (
        !child ||
        child === '..' ||
        child.startsWith('..' + sep) ||
        path.includes('\\')
    )
        throw new Error('RESSOURCE_HORS_CONSTRUCTION');
    if ((await realpath(file)) !== file)
        throw new Error('RESSOURCE_HORS_CONSTRUCTION');
    return {
        body: await readFile(file),
        contentType: MIME[extname(file)] ?? 'application/octet-stream',
        headers: document ? subject.headers : undefined,
    };
}

export async function intercept(context, { page, subject, blame, api }) {
    const pages = new Set([page]);
    let openedDuringCreation;
    const origins = new WeakMap();
    context.on('request', (request) =>
        origins.set(request, initiatingFrame(request, pages))
    );
    context.on('page', (opened) => {
        if (pages.has(opened)) return;
        if (openedDuringCreation) return openedDuringCreation.push(opened);
        rejectTab(opened);
    });
    function rejectTab(opened) {
        blame('popup', 'fenêtre imprévue');
        void opened.close().catch(() => undefined);
    }
    await context.routeWebSocket('**/*', (socket) => {
        blame('websocket', 'connexion imprévue');
        void socket.close();
    });
    await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== ORIGIN) {
            blame('foreign', request.resourceType() + ' ' + url.host);
            return route.abort();
        }
        if (url.pathname.startsWith('/api/'))
            return api(route, request, url, origins.get(request));
        const document = request.resourceType() === 'document';
        if (document && initiatingFrame(request, pages) === undefined)
            return route.abort();
        let file;
        try {
            file = await staticFile(subject, document, url.pathname);
        } catch (error) {
            blame(
                'resource',
                error.code === 'ENOENT'
                    ? 'fichier absent'
                    : 'fichier hors construction'
            );
            return route.abort();
        }
        return route.fulfill(file);
    });
    return {
        async newTab() {
            openedDuringCreation = [];
            try {
                const tab = await context.newPage();
                pages.add(tab);
                return tab;
            } finally {
                for (const opened of openedDuringCreation)
                    if (!pages.has(opened)) rejectTab(opened);
                openedDuringCreation = undefined;
            }
        },
    };
}
