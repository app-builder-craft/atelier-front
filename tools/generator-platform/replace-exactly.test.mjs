import assert from 'node:assert/strict';
import test from 'node:test';
import { localizeRelay } from './renderers/angular-external-delivery.mjs';
import { renderNginxTemplate } from './renderers/external-relay-renderer.mjs';
import { wireAngularHeader } from './renderers/angular-shell-header.mjs';
import { wireReactHeader } from './renderers/react-shell-header.mjs';
import { externalAngularSeed } from './renderers/angular-external-texts.mjs';
import { wireBootScreen } from './renderers/boot-screen-renderer.mjs';
const catalog = { source_locale: 'fr', target_locales: ['en'] };
const relay = renderNginxTemplate([], 'ns');
for (const [name, anchor, apply] of [
    [
        'relais',
        'map $uri',
        (value) =>
            localizeRelay(
                {
                    'default.conf.template': relay.replace(
                        'map $uri',
                        () => value
                    ),
                },
                catalog,
                'ns'
            ),
    ],
    [
        'en-tête Angular',
        '</header>',
        (value) =>
            wireAngularHeader(
                {
                    'src/app/app.ts':
                        value +
                        'export class App { private readonly router nav.is-open {',
                },
                'app',
                catalog,
                true
            ),
    ],
    [
        'en-tête React',
        '</header>',
        (value) =>
            wireReactHeader({ 'src/app/app.tsx': value }, 'app', catalog, true),
    ],
    [
        'amorce Angular',
        '@@page_0123456789abcdef.pending',
        (value) => externalAngularSeed('    template: `' + value + '`,'),
    ],
    [
        'démarrage React',
        "import './styles.scss';",
        (value) =>
            wireBootScreen(
                {
                    'index.html': '<div id="root"></div>',
                    'src/main.tsx': value,
                },
                'react-spa',
                {},
                'apps/app'
            ),
    ],
]) {
    test(name + ' refuse une ancre absente ou répétée', () => {
        apply(anchor);
        for (const count of [0, 2])
            assert.throws(
                () => apply(anchor.repeat(count)),
                new RegExp('REPLACEMENT .*attendu=1 reçu=' + count, 's')
            );
    });
}
