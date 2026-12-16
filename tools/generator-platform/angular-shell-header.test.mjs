import assert from 'node:assert/strict';
import test from 'node:test';
import { wireAngularHeader } from './renderers/angular-shell-header.mjs';

test('Angular limite les langues aux états d’authentification', () => {
    const path = 'src/app/app.ts';
    const files = {
        [path]: `@Component({
    template: '<header></header>',
    styles: [\`nav.is-open { display: block; }\`],
})
export class App { private readonly router = router; }`,
    };
    wireAngularHeader(
        files,
        'demo',
        { source_locale: 'fr', target_locales: ['en'] },
        true
    );
    assert.match(
        files[path],
        /!session.connected\(\) \|\| session.stage\(\) !== null/
    );
    assert.match(files[path], /router.url/);
    assert.match(
        files[path],
        /nav\.language-links \{[^}]*display: flex;[^}]*\}\s*nav\.is-open \{ display: block; \}/
    );
    assert.match(files[path], /from '@socle-coque\/demo'/);
    assert.doesNotMatch(files[path], /(?:local|session)Storage/);
});
