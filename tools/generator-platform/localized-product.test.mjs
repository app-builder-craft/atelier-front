import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { ESLint } from 'eslint';
import { SOURCE_GENRES } from './core/application-sources.mjs';
import { checkTextsDesign } from './core/application-texts.mjs';
import {
    externalDesign,
    fixtureParent,
} from './test-support/external-application-fixture.mjs';
import { nativeProduct } from './test-support/native-product.mjs';
import { updateProduct } from './test-support/application-update-fixture.mjs';
import { main } from '../update-app.mjs';
import { appOutputPath } from './proof-support/output-paths.mjs';
import { renderReactMessages } from './renderers/react-messages-renderer.mjs';
import { renderNginxTemplate } from './renderers/external-relay-renderer.mjs';
import { localizeRelay } from './renderers/angular-external-delivery.mjs';

test('la conception extérieure déclare le catalogue dans les sources', () => {
    const design = externalDesign({});
    checkTextsDesign(design, 'external');
    const refs = SOURCE_GENRES.filter((g) => g.genre === 'texts').flatMap((g) =>
        g.closure(design)
    );
    assert.ok(refs.includes(design.texts.catalog_uri));
});

test('les lecteurs Angular et React suivent le répertoire de langue', () => {
    for (const [profile, path] of [
        ['angular-pwa', 'browser/de'],
        ['react-spa', 'de'],
    ])
        assert.equal(
            appOutputPath('root', 'demo', profile, 'de'),
            'root/dist/apps/demo/' + path
        );
});

test('TypeScript refuse une traduction React incomplète', async (t) => {
    const temp = await fixtureParent(t);
    const files = renderReactMessages({
        source_locale: 'fr',
        target_locales: ['en'],
        messages: { 'demo.title': { source: 'Titre', translations: {} } },
    });
    for (const name of ['messages.types.0.ts', 'messages.en.0.ts'])
        await writeFile(resolve(temp, name), files[name]);
    const name = resolve(temp, 'messages.en.0.ts');
    const program = ts.createProgram([name], {
        noEmit: true,
        types: [],
        skipLibCheck: true,
    });
    const errors = program
        .getSemanticDiagnostics()
        .filter((d) => d.file?.fileName === name);
    assert.deepEqual(
        errors.map((d) => d.code),
        [1360]
    );
    assert.match(
        ts.flattenDiagnosticMessageText(errors[0].messageText, ' '),
        /demo.title/
    );
});

test('le cache du relais applique la première règle au worker localisé', () => {
    const key = 'default.conf.template',
        files = { [key]: renderNginxTemplate([], 'ns') };
    localizeRelay(files, { source_locale: 'fr', target_locales: ['en'] }, 'ns');
    const rules = [...files[key].matchAll(/^\s*"~(\*?)([^"]+)" "([^"]+)";/gm)];
    const matches = rules
        .filter(([, flags, source]) =>
            new RegExp(source, flags ? 'i' : '').test('/en/sw.js')
        )
        .map((r) => r[3]);
    assert.equal(
        matches.find((s) => s.includes('immutable') || s === 'no-cache'),
        'no-cache',
        'ordre cache worker'
    );
});

test('les cibles Angular et les préférences de session restent liées au bundle', async (t) => {
    const { root, files } = await nativeProduct(t, 'angular-pwa');
    for (const [path, app] of [
        ['libs/app-socle', 'app'],
        ['apps/other', 'other'],
    ]) {
        const target = JSON.parse(files[path + '/project.json']).targets.test;
        assert.equal(target.executor, '@angular/build:unit-test');
        assert.equal(target.options.buildTarget, app + ':bundle:development');
    }
    const name = resolve(root, 'apps/app/tsconfig.app.json');

    const config = ts.readConfigFile(name, ts.sys.readFile).config;
    const parsed = ts.parseJsonConfigFileContent(
        config,
        ts.sys,
        resolve(root, 'apps/app')
    );
    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const file = program.getSourceFile(
        resolve(root, 'apps/app/src/app/app.ts')
    );
    assert.ok(file);
    const failures = program
        .getSemanticDiagnostics(file)
        .filter((d) =>
            ts
                .flattenDiagnosticMessageText(d.messageText, ' ')
                .includes('setPreference')
        );
    assert.deepEqual(
        failures.map((d) => d.code),
        []
    );

    for (const id of ['aria', 'limite', 'hreflang', 'amorce', 'v6']) {
        const ui = id === 'aria' ? 'libs/app-socle' : 'libs/app-interface';
        const lint = new ESLint({
            cwd: resolve(root, ui),
            overrideConfigFile: resolve(root, ui, 'eslint.config.mjs'),
        });
        let code,
            filename = 'src/probe.html';
        if (id === 'aria') code = '<button aria-controls="panel"></button>';
        if (id === 'limite') code = '<p>{{ caption }}</p>';
        if (id === 'hreflang') {
            const source =
                files['libs/app-interface/src/cadre/cadre.component.html'];
            const attr = source.match(
                /(?:\[attr\.hreflang\]|hreflang)="[^"]*"/
            )?.[0];
            assert.ok(attr);
            code = '<a ' + attr + '></a>';
        }
        if (id === 'amorce') {
            const key = Object.keys(files).find(
                (k) => k.startsWith(ui + '/') && k.endsWith('page.component.ts')
            );
            code = files[key];
            filename = key.slice(ui.length + 1);
        }
        if (id === 'v6') {
            code = "import '@angular/compiler';";
            filename = 'src/probe.ts';
            // Les règles typées de l'interface lisent le projet sur disque.
            await writeFile(resolve(root, ui, filename), code, { flag: 'wx' });
        }
        const [report] = await lint.lintText(code, {
            filePath: resolve(root, ui, filename),
        });
        assert.ok(report);
        const messages = report.messages.filter(
            (m) =>
                m.ruleId === 'no-restricted-syntax' ||
                m.ruleId === '@angular-eslint/template/i18n' ||
                m.ruleId === 'no-restricted-imports'
        );
        assert.ok(
            !report.messages.some((m) => m.fatal || m.ruleId === null),
            JSON.stringify(report.messages)
        );
        if (id === 'v6')
            assert.ok(
                messages.some((m) => m.ruleId === 'no-restricted-imports'),
                id
            );
        else
            assert.deepEqual(
                messages.map((m) => m.message),
                [],
                id
            );
    }
});

test('update-app refuse les titres manquants et périmés avant écriture', async (t) => {
    const { fixture: f } = await updateProduct(t);

    const design = JSON.parse(await readFile(resolve(f.root, f.designPath)));
    const path = resolve(f.root, design.texts.catalog_uri);
    const cat = JSON.parse(await readFile(path)),
        key = 'socle.document.title';
    const locale = cat.target_locales[0];

    for (const [rule, reason] of [
        ['K4', 'absent'],
        ['K7', 'périmé'],
    ]) {
        const copy = structuredClone(cat);
        const translations = copy.messages[key].translations;
        if (reason === 'absent') delete translations[locale];
        else translations[locale].based_on += ' périmé';
        await writeFile(path, JSON.stringify(copy));
        await assert.rejects(
            () => main(['--target-root', f.root, '--dry-run']),
            (error) => error.message.includes(rule + ' ' + key + ' ' + locale)
        );
    }
});
