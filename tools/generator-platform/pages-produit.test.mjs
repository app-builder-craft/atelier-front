import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { planExternalApplicationShell } from './core/application-workspace.mjs';
import { playArguments } from './pages-support/product.mjs';
import { FAULTS_COMMAND, renderPagesApp } from './renderers/pages-produit.mjs';
import { openJourney } from './proof-support/session-browser-journey.mjs';
import {
    fixtureParent,
    shellFixture,
} from './test-support/external-application-fixture.mjs';

test('test:pages accepte un fichier, un filtre et le mode visible', () => {
    for (const args of [
        ['--grep', 'FAQ'],
        ['-g', 'FAQ'],
        ['--grep=FAQ'],
        ['libs/atlas-interface/src/essais/faq.e2e.ts'],
        ['--headed'],
        ['faq.e2e.ts', '--grep', 'FAQ', '--headed'],
    ])
        assert.equal(playArguments(args), 'partial');
    assert.equal(playArguments([]), 'full');
    assert.equal(playArguments(['--list']), 'list');
    for (const args of [
        ['--config', 'autre.ts'],
        ['--reporter=line'],
        ['--grep'],
        ['--list', '--headed'],
    ])
        assert.throws(() => playArguments(args), /OPTION_PAGES_INTERDITE/);
});

test('le socle livre un contrôle visuel sans accès supplémentaire à la page', () => {
    const files = renderPagesApp({
        appName: 'atlas',
        design: {},
        experience: {},
        prefix: 'at',
        profile: 'angular-pwa',
    });
    assert.match(
        files['libs/atlas-socle/testing/index.ts'],
        /verifierVisuel: \(\) => Promise<void>/
    );
});

for (const profile of ['angular-pwa', 'react-spa'])
    test(`${profile} : Playwright et les cas du cadre appartiennent au produit`, async (t) => {
        const fixture = await shellFixture(t, profile);
        const pkg = JSON.parse(
            await readFile(join(fixture.root, 'package.json'), 'utf8')
        );
        assert.equal(
            pkg.scripts['test:pages'],
            'node .atelier/support/pages/run.mjs'
        );
        assert.equal(pkg.scripts['test:fautes'], FAULTS_COMMAND);
        const script = FAULTS_COMMAND.slice('node '.length);
        assert.ok(
            fixture.plan.manifest.files.some(({ path }) => path === script)
        );
        const agents = await readFile(join(fixture.root, 'AGENTS.md'), 'utf8');
        const [, guide] = agents.split('## Fautes surprises\n');
        assert.match(guide, /bun run test:fautes/);
        const lines = guide.split('\n## ', 1)[0].trimEnd().split('\n');
        assert.ok(lines.length + 1 <= 40, String(lines.length + 1));
        assert.equal(pkg.devDependencies['axe-core'], '4.14.1');
        const config = await readFile(
            join(fixture.root, 'playwright.config.ts'),
            'utf8'
        );
        assert.match(config, /defineConfig/);
        assert.match(config, /forbidOnly: true/);
        const types = JSON.parse(
            await readFile(join(fixture.root, 'tsconfig.e2e.json'), 'utf8')
        );
        assert.ok(
            types.include.includes('libs/*-interface/src/essais/**/*.ts')
        );
        const plan = await planExternalApplicationShell(fixture.shell);
        const product = `libs/${plan.app_name}-socle/testing/`;
        assert.ok(plan.files[product + 'cadre.pw.ts']);
        assert.ok(plan.files[product + 'cadre.json']);
        assert.match(
            plan.files[product + 'index.ts'],
            /preparerDeconnexion: \(\) => void/
        );
        const support = join(fixture.root, SIGNATURE_FILES.support, 'pages');
        assert.match(
            await readFile(join(support, 'frame.mjs'), 'utf8'),
            /export async function playCase/
        );
    });

test('la navigation du cadre sert son document dans le seul cadre principal', async (t) => {
    const build = await fixtureParent(t);
    await mkdir(join(build, 'fr'));
    await writeFile(
        join(build, 'fr/index.html'),
        '<title>Page fictive</title>'
    );
    const locators = { or: () => locators, getByRole: () => locators };
    const frame = { url: () => 'about:blank' };
    const ignored = () => undefined;
    const page = {
        mainFrame: () => frame,
        url: frame.url,
        getByRole: () => locators,
        locator: () => locators,
        on: ignored,
        exposeFunction: ignored,
        addInitScript: ignored,
        setViewportSize: ignored,
    };
    let intercept;
    const context = {
        async newPage() {
            return page;
        },
        on: ignored,
        routeWebSocket: ignored,
        async route(_pattern, handler) {
            intercept = handler;
        },
    };
    const browser = {
        async newContext() {
            return context;
        },
    };
    await openJourney(browser, {
        subject: {
            build,
            locale: 'fr',
            languages: [{ code: 'fr' }],
            pages: [],
            text: (id) => id,
            titleOf: () => 'Page fictive',
        },
        service: {},
    });
    let served;
    await intercept({
        request: () => ({
            url: () => 'https://fixture.example/fr/',
            frame: () => frame,
            resourceType: () => 'document',
        }),
        async fulfill(response) {
            served = response.body.toString();
        },
        abort: ignored,
    });
    assert.equal(served, '<title>Page fictive</title>');
    let refused = false;
    await intercept({
        request: () => ({
            url: () => 'https://autre.example/fr/',
            frame: () => frame,
            resourceType: () => 'document',
        }),
        async fulfill() {
            assert.fail('Une origine étrangère a reçu le document');
        },
        abort: () => {
            refused = true;
        },
    });
    assert.ok(refused, 'ORIGINE_ETRANGERE_ADMISE');
});
