import assert from 'node:assert/strict';
import test from 'node:test';
import { renderProductShell } from './core/application-workspace.mjs';
import {
    shellFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';

test('l’amorce Angular extérieure est un gabarit voisin scellé comme amorce', async (t) => {
    const fixture = await shellFixture(t);
    const rendered = await renderProductShell({
        ...fixture.shell,
        productRoot: fixture.root,
        toolsRoot: TOOLS_ROOT,
        prefix: fixture.plan.manifest.identity.prefix,
    });
    const entries = Object.entries(rendered.seeds);
    assert.ok(
        entries.some(
            ([file, text]) =>
                file.endsWith('page.component.ts') &&
                text.includes("templateUrl: './page.component.html'")
        )
    );
    assert.ok(
        entries.some(
            ([file, text]) =>
                file.endsWith('page.component.html') &&
                text.includes('@@socle.page.pending')
        )
    );
    assert.doesNotMatch(
        Object.keys(rendered.files).join('\n'),
        /page\.component\.html/
    );
});
