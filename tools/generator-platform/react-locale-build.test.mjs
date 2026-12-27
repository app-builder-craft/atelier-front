import { adaptReactLocales } from './renderers/react-locale-build.mjs';
import assert from 'node:assert/strict';
import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { nativeProduct, nxTarget } from './test-support/native-product.mjs';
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
    assert.equal(
        project.targets['bundle-en'].options.command,
        'vite build --config vite.config.mts'
    );
    // Le verrou de construction de Vite est partagé par cache.
    assert.ok(
        rendered.files[root + 'vite.config.mts'].includes(
            `cacheDir: '../../node_modules/.vite/apps/${app}/' + locale`
        ),
        'un cache Vite par application et par langue'
    );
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

// La cible agrégée doit échouer même quand le plugin Nx ne peut plus
// inférer la configuration. Sans --config, Vite accepte ses valeurs par défaut.
test('le build React localisé refuse vite.config.mts absent et repart après restauration', async (t) => {
    const { root } = await nativeProduct(t, 'react-spa');
    const config = join(root, 'apps/app/vite.config.mts');
    const displaced = join(root, 'displaced-vite-config');
    const build = () => nxTarget(root, 'app', 'build:production');
    const healthy = async () => {
        const result = await build();
        assert.equal(result.code, 0, result.output);
        for (const locale of ['fr', 'en']) {
            const html = await readFile(
                join(root, 'dist/apps/app', locale, 'index.html'),
                'utf8'
            );
            assert.match(
                html,
                /<meta\b[^>]*http-equiv="Content-Security-Policy"/i
            );
            assert.ok(html.includes(`<html lang="${locale}"`), locale);
        }
    };
    await healthy();
    await rename(config, displaced);
    let missing;
    try {
        missing = await build();
    } finally {
        await rename(displaced, config);
    }
    await healthy();
    assert.equal(missing.code, 1, missing.output);
    assert.match(
        missing.output,
        /failed to load config from [^\r\n]*vite\.config\.mts/
    );
});

test('les trois langues du catalogue déterminent les dépendances Vite', () => {
    const files = {
        'index.html': '<html lang="fr"><title></title><base href="/" />',
        'vite.config.mts':
            "export default defineConfig(() => ({ plugins: [react()], cacheDir: '../../node_modules/.vite/apps/app', outDir: '../../dist/apps/app',",
        'src/main.tsx': '<BrowserRouter>',
    };
    const project = { targets: { build: { options: {} } } };
    adaptReactLocales(files, project, 'app', {
        source_locale: 'fr',
        target_locales: ['en', 'de'],
        messages: {},
    });
    assert.deepEqual(project.targets.build.dependsOn, [
        'bundle-fr',
        'bundle-en',
        'bundle-de',
    ]);
    assert.equal(project.targets['bundle-de'].options.env.VITE_LOCALE, 'de');
});
