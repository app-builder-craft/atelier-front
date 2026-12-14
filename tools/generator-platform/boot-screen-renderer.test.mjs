import assert from 'node:assert/strict';
import test from 'node:test';
import { wireBootScreen } from './renderers/boot-screen-renderer.mjs';
import { renderedColorErrors } from './core/css-color-guard.mjs';

test('le démarrage reste dans la racine et utilise une feuille externe dédiée', () => {
    const root = 'apps/demo';
    const files = {
        'src/index.html': '<app-root></app-root>',
        'public/logo.svg': '<svg />',
    };
    const options = { styles: ['theme.css', 'src/styles.scss'] };
    const colors = wireBootScreen(
        files,
        'angular-pwa',
        { targets: { bundle: { options } } },
        root
    );
    assert.match(
        files['src/index.html'],
        /<app-root><div class="socle-boot" aria-hidden="true">/
    );
    assert.match(files['src/index.html'], /src="logo.svg"/);
    assert.doesNotMatch(files['src/index.html'], /<style|<script| style=/);
    const css = options.styles[1];
    assert.equal(css, 'apps/demo/src/boot-screen.css');
    assert.match(
        files['src/boot-screen.css'],
        /prefers-reduced-motion: reduce/
    );
    assert.doesNotMatch(
        files['src/boot-screen.css'],
        /(?:^|[}\n])\s*(?:html|body)\s*\{/
    );
    assert.deepEqual(
        renderedColorErrors({ [css]: files['src/boot-screen.css'] }, colors),
        []
    );
});
