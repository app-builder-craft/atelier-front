import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixtureParent } from './test-support/external-application-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { angularExternalDelivery } from './renderers/angular-external-delivery.mjs';
import { renderProductShell } from './core/application-workspace.mjs';
import {
    shellFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import {
    insertDocumentTitle,
    documentTitleSupport,
} from './renderers/product-document-title.mjs';

test('les cibles Angular extérieures séparent bundle, localisation et titre', async (t) => {
    const fixture = await shellFixture(t);
    const app = fixture.shell.appName;
    const rendered = await renderProductShell({
        ...fixture.shell,
        productRoot: fixture.root,
        toolsRoot: TOOLS_ROOT,
        prefix: fixture.plan.manifest.identity.prefix,
    });
    const project = JSON.parse(rendered.files[`apps/${app}/project.json`]);
    assert.equal(project.targets.bundle.executor, '@angular/build:application');
    assert.equal(
        project.targets.bundle.options.i18nMissingTranslation,
        'error'
    );
    assert.deepEqual(
        project.targets.bundle.configurations.development.localize,
        ['fr']
    );
    const build = project.targets.build;
    assert.equal(
        build.configurations.development.command,
        build.options.command + ' --locale ' + project.i18n.sourceLocale
    );
    assert.doesNotMatch(build.options.command, /--locale/);
    assert.equal(project.targets.build.cache, false);
    assert.equal(project.targets.build.options.forwardAllArgs, false);
    assert.ok(project.targets.build.dependsOn.includes('bundle'));
    assert.match(project.targets.build.options.command, /document-title\.mjs/);
    const lintConfig =
        rendered.files[`libs/${app}-interface/eslint.config.mjs`];
    assert.match(lintConfig, /noInlineConfig: true/);
    assert.match(lintConfig, /TEXT_RULES\.angularInterface/);
    assert.equal(
        project.targets.test.options.buildTarget,
        app + ':bundle:development'
    );
    const ui = JSON.parse(rendered.files[`libs/${app}-interface/project.json`]);
    const socle = JSON.parse(rendered.files[`libs/${app}-socle/project.json`]);
    assert.ok(
        ui.targets.lint.dependsOn.some(
            ({ target, projects }) =>
                target === 'check-messages' && projects.includes(app + '-socle')
        ),
        'K9B_INTERFACE_LINT'
    );
    assert.match(
        socle.targets['check-messages'].options.command,
        /check-messages\.mjs/
    );

    assert.match(
        project.targets['extract-i18n'].options.buildTarget,
        /:bundle$/
    );
    assert.match(
        rendered.files[`apps/${app}/src/index.html`],
        /<title><\/title>/
    );
    assert.ok(
        project.i18n.locales.en.translation.endsWith('/messages.en.json')
    );
    assert.ok(
        Object.hasOwn(
            rendered.files,
            `libs/${app}-socle/src/i18n/document-title.json`
        )
    );
});
test('le support de titre refuse un emplacement imprévu et échappe le titre', async () => {
    const emitted = await import(
        'data:text/javascript,' + encodeURIComponent(documentTitleSupport())
    );
    const source = '<title></title>';
    const titles = { fr: '<script>&' };
    const actual = emitted.insertDocumentTitle(source, titles, 'fr');
    assert.equal(actual, insertDocumentTitle(source, titles, 'fr'));
    assert.match(actual, /^<title>(?:&#\d+;)+<\/title>$/);
    assert.equal(emitted.insertDocumentTitle(actual, titles, 'fr'), actual);
    assert.throws(
        () => emitted.insertDocumentTitle('<title>x</title>', titles, 'fr'),
        /DOCUMENT_TITLE_UNEXPECTED/
    );
    assert.throws(
        () => emitted.insertDocumentTitle(source, titles, 'en'),
        /DOCUMENT_TITLE_LOCALE_MISSING/
    );
});

test('la livraison localisée isole le worker et expose chaque langue au relais', () => {
    const relay = 'default.conf.template';
    const files = {
        'src/index.html': '<title>Source</title>',
        'src/main.ts': "const SERVICE_WORKER_URL = '/sw.js';",
        'public/sw.js': workerSource(false),
        [relay]: String.raw`map $uri $cache {
    default "no-cache";
    "~*\.js$" "public, immutable";
}
server {
    add_header Cache-Control $cache;
    location / {
        try_files $uri /index.html;
    }
}`,
    };
    angularExternalDelivery(
        files,
        { source_locale: 'fr', target_locales: ['en', 'de'] },
        'ns',
        false
    );
    assert.match(
        files['src/main.ts'],
        /new URL\('sw\.js', document\.baseURI\)/
    );
    assert.match(
        files['public/sw.js'],
        /const CACHE = 'cache' \+ self\.registration\.scope/
    );
    assert.match(
        files[relay],
        /location \/de\/ \{ try_files \$uri \/de\/index\.html;/
    );
    assert.ok(
        files[relay].includes(
            'location ~ ^/(fr|en|de)$ { return 302 /$1/$is_args$args; }'
        )
    );
    assert.ok(
        files[relay].includes(
            'location / { return 302 /$ns_locale$request_uri; }'
        )
    );
    assert.match(files[relay], /add_header Vary \$ns_vary_language always;/);
    assert.match(
        files[relay],
        /sw\\\.js[^\n]*"no-cache";[\s\S]*"public, immutable";/
    );
});

function workerSource(session) {
    const paths = "['/', '/index.html', '/manifest.webmanifest', '/icon.svg']";
    return (
        "const CACHE = 'cache';\n" +
        (session
            ? `const STATIC = ${paths};`
            : `const SHELL = ${paths};\ncaches.match('/index.html');`)
    );
}

test('livraison Angular : chaque motif absent ou dupliqué arrête la génération', () => {
    const main = "const SERVICE_WORKER_URL = '/sw.js';";
    for (const session of [false, true]) {
        const files = {
            'src/index.html': '<title>Source</title>',
            'src/main.ts': main,
            'public/sw.js': workerSource(session),
        };
        const deliver = (inputs) =>
            angularExternalDelivery(
                inputs,
                { source_locale: 'fr', target_locales: ['en'] },
                'ns',
                session
            );
        const correct = { ...files };
        deliver(correct);
        assert.equal(
            correct['public/sw.js'].split("'./index.html'").length - 1,
            session ? 1 : 2
        );
        for (const [file, pattern] of [
            ['src/main.ts', main],
            ['public/sw.js', "const CACHE = 'cache';"],
            ...[
                "'/'",
                "'/index.html'",
                "'/manifest.webmanifest'",
                "'/icon.svg'",
            ].map((value) => ['public/sw.js', value]),
        ]) {
            for (const replacement of ['', pattern + pattern]) {
                const mutant = files[file].replace(pattern, replacement);
                assert.notEqual(mutant, files[file]);
                assert.throws(
                    () => deliver({ ...files, [file]: mutant }),
                    /ANGULAR_DELIVERY_REPLACEMENT/
                );
            }
        }
        if (session) {
            // Conserver les URL pour que seule l’attente du motif STATIC soit testée.
            for (const replacement of [
                'const AUTRE',
                'const STATIC = [1]; const STATIC',
            ]) {
                const mutant = workerSource(true).replace(
                    'const STATIC',
                    replacement
                );
                assert.throws(
                    () => deliver({ ...files, 'public/sw.js': mutant }),
                    /ANGULAR_DELIVERY_REPLACEMENT .*STATIC.*attendu=1 reçu=[02]/
                );
            }
        }
        assert.throws(
            () => deliver({ ...files, 'public/sw.js': undefined }),
            /ANGULAR_DELIVERY_REPLACEMENT/
        );
    }
});

test('le titre de développement ne lit que la langue source, la production exige toutes les langues', async (t) => {
    const cwd = await fixtureParent(t);
    const dist = 'dist/apps/demo/browser';
    const data = 'libs/demo-socle/src/i18n';
    await mkdir(join(cwd, data), { recursive: true });
    await mkdir(join(cwd, dist, 'fr'), { recursive: true });
    const path = join(cwd, dist, 'fr', 'index.html');
    await writeFile(path, '<title></title>');
    await writeFile(join(cwd, dist, 'fr', 'manifest.webmanifest'), '{}');
    await writeFile(
        join(cwd, data, 'document-title.json'),
        JSON.stringify({ fr: 'A', en: 'B' })
    );
    await writeFile(join(cwd, 'document-title.mjs'), documentTitleSupport());
    const run = (...args) =>
        execFileSync(
            process.execPath,
            ['document-title.mjs', '--app', 'demo', '--dist', dist, ...args],
            { cwd, stdio: 'pipe' }
        );
    run('--locale', 'fr');
    assert.equal(await readFile(path, 'utf8'), '<title>&#65;</title>');
    assert.throws(() => run(), /ENOENT.*en.*index.html/);
    assert.throws(
        () => run('--locale', 'de'),
        /DOCUMENT_TITLE_LOCALE_MISSING de/
    );
});
