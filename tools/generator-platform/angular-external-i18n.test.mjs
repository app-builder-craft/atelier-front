import assert from 'node:assert/strict';
import test from 'node:test';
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
    assert.equal(project.targets.build.cache, false);
    assert.equal(project.targets.build.options.forwardAllArgs, false);
    assert.ok(project.targets.build.dependsOn.includes('bundle'));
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
