import assert from 'node:assert/strict';
import test from 'node:test';
import { wireReactHeader } from './renderers/react-shell-header.mjs';

test('React conserve le chemin et limite le choix de langue aux états d’authentification', () => {
    const files = {
        'src/app/app.tsx': '<header></header>',
        'src/styles.scss': '',
    };
    wireReactHeader(
        files,
        'demo',
        { source_locale: 'fr', target_locales: ['en'] },
        true
    );
    assert.match(
        files['src/app/app.tsx'],
        /!connected \|\| session.stage\(\) !== null/
    );
    assert.match(
        files['src/app/app.tsx'],
        /location.pathname \+ location.search \+ location.hash/
    );
    assert.match(
        files['src/app/shell-controls.tsx'],
        /from '@socle-coque\/demo'/
    );
    assert.doesNotMatch(
        files['src/app/shell-controls.tsx'],
        /(?:local|session)Storage/
    );
});
