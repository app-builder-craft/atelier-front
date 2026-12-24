import assert from 'node:assert/strict';
import test from 'node:test';
import {
    PAGE_FAILURE_STYLES,
    pageFailureFiles,
} from './renderers/page-load-failure.mjs';

// Le comportement est prouvé dans un navigateur réel (cas S14 de
// check-session-browser.mjs) ; la place du message dans la coque, par
// application-frame.test.mjs ; ici, le mécanisme de chaque pile.
test('Angular : la page demandée, jusqu’à la navigation suivante, et son adresse rendue avant de recharger', () => {
    const files = pageFailureFiles('angular-pwa');
    assert.deepEqual(Object.keys(files), ['src/app/page-failure.ts']);
    const failure = files['src/app/page-failure.ts'];
    assert.match(failure, /event instanceof NavigationError \? event\.url/);
    assert.match(
        failure,
        /location\.go\(target\);\s+document\.location\.reload\(\);/
    );
});

test('React : la frontière d’erreur est rendue à chaque navigation, le bouton recharge la page', () => {
    const files = pageFailureFiles('react-spa', '@socle-coque/demo');
    assert.deepEqual(Object.keys(files), ['src/app/page-failure.tsx']);
    const failure = files['src/app/page-failure.tsx'];
    assert.match(failure, /getDerivedStateFromError/);
    assert.match(failure, /<div className="page-failure" role="alert"><h1>/);
    assert.match(failure, /onClick=\{\(\) => window\.location\.reload\(\)\}/);
    assert.match(failure, /from '@socle-coque\/demo'/);
    for (const id of ['socle.page.failed', 'socle.page.retry'])
        assert.ok(failure.includes(`m['${id}']()`), id);
});

test('boutons des écrans d’échec : cible de 44 px, dans les deux piles', () => {
    assert.match(
        PAGE_FAILURE_STYLES,
        /\.page-failure button \{ min-block-size: 44px;/
    );
});
