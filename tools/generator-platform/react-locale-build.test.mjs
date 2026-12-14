import assert from 'node:assert/strict';
import test from 'node:test';
import { renderProductShell } from './core/application-workspace.mjs';
import {
    shellFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';

test('une cible Vite par langue reçoit la langue sans changer le mode de build', async (t) => {
    const fixture = await shellFixture(t, 'react-spa');
    const app = fixture.shell.appName;
    const rendered = await renderProductShell({
        ...fixture.shell,
        productRoot: fixture.root,
        toolsRoot: TOOLS_ROOT,
        prefix: fixture.plan.manifest.identity.prefix,
    });
    const root = `apps/${app}/`;
    const project = JSON.parse(rendered.files[root + 'project.json']);
    assert.equal(project.targets['bundle-fr'].options.env.VITE_LOCALE, 'fr');
    assert.equal(project.targets['bundle-en'].options.env.VITE_LOCALE, 'en');
    assert.equal(project.targets['bundle-en'].options.command, 'vite build');
    assert.match(
        rendered.files[root + 'vite.config.mts'],
        /transformIndexHtml/
    );
    assert.match(
        rendered.files[root + 'vite.config.mts'],
        /plugins:\s*\[\s*documentTitle,/
    );
    assert.match(
        rendered.files[root + 'src/app/app.routes.tsx'],
        /<RouteTitle\s+value=/
    );
    assert.match(
        rendered.files[root + 'src/main.tsx'],
        /basename=\{[^}]*LOCALE/
    );
    assert.match(rendered.files[root + 'index.html'], /lang="%VITE_LOCALE%"/);
});
