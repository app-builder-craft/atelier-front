import { adaptAngularExternalTexts } from './renderers/angular-external-texts.mjs';
import { SOCLE_MESSAGES } from './core/socle-messages.mjs';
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

test('la traduction noscript reste du texte HTML', () => {
    const files = {
        'src/index.html': '<html lang="fr"><noscript>FR</noscript>',
        'src/main.ts': "'" + SOCLE_MESSAGES['socle.boot.failed'].source + "'",
        'src/app/app.routes.ts': '',
    };
    adaptAngularExternalTexts(
        files,
        {},
        {
            catalog: {
                source_locale: 'fr',
                target_locales: ['en'],
                messages: {
                    'socle.noscript': {
                        translations: { en: { message: `A & < > " '` } },
                    },
                },
            },
        },
        []
    );
    assert.ok(
        files['src/index.html'].includes(
            '<p lang="en">A &#38; &#60; &#62; &#34; &#39;</p>'
        )
    );
});
