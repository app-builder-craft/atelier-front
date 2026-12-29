import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { planExternalApplicationShell } from './core/application-workspace.mjs';
import { openJourney } from './proof-support/session-browser-journey.mjs';
import {
    fixtureParent,
    shellFixture,
} from './test-support/external-application-fixture.mjs';

for (const profile of ['angular-pwa', 'react-spa'])
    test(`${profile} : Playwright et les cas du cadre appartiennent au produit`, async (t) => {
        const fixture = await shellFixture(t, profile);
        const pkg = JSON.parse(
            await readFile(join(fixture.root, 'package.json'), 'utf8')
        );
        assert.equal(pkg.scripts['test:pages'], 'playwright test');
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
