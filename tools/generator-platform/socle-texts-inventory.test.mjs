import assert from 'node:assert/strict';
import test from 'node:test';
import { SOCLE_MESSAGES } from './core/socle-messages.mjs';
import { renderProductShell } from './core/application-workspace.mjs';
import {
    shellFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`les identifiants employés par la coque ${profile} appartiennent au catalogue`, async (t) => {
        const fixture = await shellFixture(t, profile);
        const app = fixture.shell.appName;
        const rendered = await renderProductShell({
            ...fixture.shell,
            productRoot: fixture.root,
            toolsRoot: TOOLS_ROOT,
            prefix: fixture.plan.manifest.identity.prefix,
        });
        const ids = new Set();
        for (const [path, content] of Object.entries(rendered.files)) {
            if (!path.startsWith(`apps/${app}/src/`)) continue;
            for (const [, id] of content.matchAll(/@@(socle\.[\w.-]+)/g))
                ids.add(id);
            for (const [, id] of content.matchAll(
                /m\[['"](socle\.[\w.-]+)['"]\]/g
            ))
                ids.add(id);
        }
        assert.ok(ids.has('socle.color-scheme.label'));
        for (const id of ids) assert.ok(Object.hasOwn(SOCLE_MESSAGES, id), id);
    });
}
