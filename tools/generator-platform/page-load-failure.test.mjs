import assert from 'node:assert/strict';
import test from 'node:test';
import { wirePageLoadFailure } from './renderers/page-load-failure.mjs';

// Le comportement est prouvé dans un navigateur réel (cas S14 de
// check-session-browser.mjs) ; ici, le câblage de chaque pile.
const SHELLS = {
    'angular-pwa': [
        'src/app/app.ts',
        "@Component({ template: '<router-outlet />' })\nexport class App {}\n",
    ],
    'react-spa': [
        'src/app/app.tsx',
        'export function App() { return <AppRoutes />; }\n',
    ],
};

function wired(profile, source) {
    const [path, shell] = SHELLS[profile];
    const files = { [path]: source ?? shell, 'src/styles.scss': '' };
    wirePageLoadFailure(files, 'demo', profile);
    return { app: files[path], files };
}

test('Angular : message au-dessus de la page, titre d’écran sans page, bouton vers la page demandée', () => {
    const { app, files } = wired('angular-pwa');
    assert.match(app, /readonly failure = pageFailure\(\);/);
    assert.match(
        app,
        /@if \(failure\.url\(\); as url\) \{ <div class="page-failure" role="alert">@if \(outlet\.isActivated\) \{ <p i18n="[^"]+@@socle\.page\.failed">[^<]+<\/p> \} @else \{ <h1 i18n="[^"]+@@socle\.page\.failed">[^<]+<\/h1> \}<button type="button" \(click\)="failure\.reload\(url\)" i18n="[^"]+@@socle\.page\.retry">[^<]+<\/button><\/div> \}<router-outlet #outlet="outlet" \/>/
    );
    const failure = files['src/app/page-failure.ts'];
    assert.match(failure, /event instanceof NavigationError \? event\.url/);
    assert.match(
        failure,
        /location\.go\(target\);\s+document\.location\.reload\(\);/
    );
});

test('React : la frontière d’erreur entoure les routes, le bouton recharge la page', () => {
    const { app, files } = wired('react-spa');
    assert.match(app, /<PageFailure><AppRoutes \/><\/PageFailure>/);
    const failure = files['src/app/page-failure.tsx'];
    assert.match(failure, /getDerivedStateFromError/);
    assert.match(failure, /<div className="page-failure" role="alert"><h1>/);
    assert.match(failure, /onClick=\{\(\) => window\.location\.reload\(\)\}/);
    assert.match(failure, /from '@socle-coque\/demo'/);
    for (const id of ['socle.page.failed', 'socle.page.retry'])
        assert.ok(failure.includes(`m['${id}']()`), id);
});

test('bouton de la taille de ceux de l’en-tête, dans les deux piles', () => {
    for (const profile of Object.keys(SHELLS))
        assert.match(
            wired(profile).files['src/styles.scss'],
            /\.page-failure button \{ min-block-size: 44px;/,
            profile
        );
});

test('coque sans point d’ancrage : refus, jamais une page sans message', () => {
    for (const profile of Object.keys(SHELLS))
        assert.throws(() => wired(profile, 'export class App {}\n'), profile);
});
