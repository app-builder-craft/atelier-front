export function browserSmoke() {
    return `import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const [buildPath, browserPath, fixturePath] = process.argv.slice(2);
assert.ok(buildPath && browserPath && fixturePath, 'Arguments de preuve requis');
const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const root = resolve(buildPath);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const base = /<base href="([/][^"]*)"/.exec(await readFile(resolve(root, 'index.html'), 'utf8'))?.[1] ?? '/';
const server = createServer(async (request, response) => {
    try {
        const requested = new URL(request.url ?? '/', 'http://localhost').pathname;
        if (!requested.startsWith(base)) { response.writeHead(404); response.end(); return; }
        const path = resolve(root, '.' + '/' + requested.slice(base.length));
        assert.ok(path === root || path.startsWith(root + '/'));
        let bytes;
        let extension = extname(path);
        try { bytes = await readFile(path); }
        catch { bytes = await readFile(resolve(root, 'index.html')); extension = '.html'; }
        response.writeHead(200, { 'content-type': types[extension] ?? 'application/octet-stream' });
        response.end(bytes);
    } catch { response.writeHead(400); response.end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
assert.ok(address && typeof address === 'object');
const origin = 'http://127.0.0.1:' + address.port;
let browser;
try {
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const context = await browser.newContext({ serviceWorkers: 'block' });
    // This oracle covers routing/guards, not offline behaviour. Simulate a
    // browser without service-worker support so it cannot mask a fresh build.
    await context.addInitScript(() => {
        Reflect.deleteProperty(globalThis.Navigator.prototype, 'serviceWorker');
    });
    const external = [];
    await context.route('**/*', (route) => {
        if (new URL(route.request().url()).origin !== origin) {
            external.push(true);
            return route.abort();
        }
        return route.continue();
    });
    const page = await context.newPage();
    await page.goto(origin + base.slice(0, -1) + fixture.publicPath);
    await page.getByRole('heading', { name: fixture.publicTitle, exact: true }).waitFor();
    assert.equal(await page.title(), fixture.title);
    await page.goto(origin + base.slice(0, -1) + fixture.protectedPath);
    // Here the fixture has no API or polling. Wait for lazy route chunks
    // and rendering before the negative assertion; a guard-removal mutant
    // must not pass merely because its component is still downloading.
    await page.waitForLoadState('networkidle');
    assert.equal(await page.getByRole('heading', { name: fixture.protectedTitle, exact: true }).count(), 0, 'La garde doit refuser');
    await page.goto(origin + base.slice(0, -1) + fixture.publicPath);
    await page.getByRole('heading', { name: fixture.publicTitle, exact: true }).waitFor();
    assert.deepEqual(external, [], 'Requête extérieure interdite');
    process.stdout.write('Navigateur : titre, route publique et garde vérifiés.\\n');
} finally {
    if (browser) await browser.close();
    await new Promise((done, reject) => server.close((error) => error ? reject(error) : done()));
}
`;
}
