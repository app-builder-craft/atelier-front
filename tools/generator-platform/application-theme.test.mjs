import { checkTextsDesign } from './core/application-texts.mjs';
import { resolveDesignDigests } from './core/application-sources.mjs';
import ts from 'typescript';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import {
    renderApplicationForUpdate,
    renderWorkspaceFiles,
} from './core/application-update.mjs';
import { isInterfaceFreePath } from './core/application-ownership.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkThemeDesign } from './core/application-theme.mjs';
import {
    EXTERNAL_DESIGN_VERSIONS,
    ROUTE_PARAMETER_DESIGN_VERSIONS,
    SESSION_DESIGN_VERSIONS,
} from './core/application-design-versions.mjs';
import { renderAngularPwaShell } from './renderers/angular-pwa-shell-renderer.mjs';
import { renderReactSpaShell } from './renderers/react-spa-shell-renderer.mjs';
import { renderProductShell } from './core/application-workspace.mjs';
import {
    hash,
    shellFixture,
    snapshotTree,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';

test('E1 vérifie la version, le mode et les fonctionnalités dérivées', async () => {
    await assert.rejects(
        resolveDesignDigests(
            { schema_version: '1.3.0', backend_contracts: [{ sha256: 'x' }] },
            { mode: 'external' }
        ),
        /EXTERNAL_DESIGN_VERSION 1.3.0/
    );

    assert.throws(
        () =>
            checkThemeDesign(
                {
                    schema_version: '1.3.0',
                    backend_contracts: [{ sha256: 'x' }],
                },
                'external'
            ),
        /EXTERNAL_DESIGN_VERSION 1.3.0/
    );
    assert.throws(
        () => checkThemeDesign({ schema_version: '1.4.0' }, 'external'),
        /THEME_MISSING/
    );
    assert.throws(
        () =>
            checkThemeDesign(
                { schema_version: '1.4.0', theme: { resolver_uri: 'x' } },
                'internal'
            ),
        /INTERNAL_DESIGN_THEME x/
    );
    assert.throws(
        () =>
            checkTextsDesign(
                { schema_version: '1.4.0', texts: {} },
                'internal'
            ),
        /TEXTS_UNSUPPORTED/
    );
    assert.doesNotThrow(() =>
        checkThemeDesign({ schema_version: '1.2.0' }, 'internal')
    );
    assert.ok(EXTERNAL_DESIGN_VERSIONS.has('1.4.0'));
    assert.ok(SESSION_DESIGN_VERSIONS.has('1.4.0'));
    assert.ok(ROUTE_PARAMETER_DESIGN_VERSIONS.has('1.4.0'));
});

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><!--';
const logo = (size) => svg + 'x'.repeat(size - svg.length - 9) + '--></svg>';

function dryRun(fixture) {
    const { shell } = fixture;
    return spawnSync(
        process.execPath,
        [
            join(TOOLS_ROOT, 'tools/create-app.mjs'),
            '--target-root',
            fixture.root,
            '--design',
            shell.designPath,
            '--experience',
            shell.experienceId,
            '--app',
            shell.appName,
            '--profile',
            shell.profile,
            '--dry-run',
        ],
        { cwd: TOOLS_ROOT, encoding: 'utf8' }
    );
}

test('create-app dry-run contrôle le plafond logo et l’opacité avant toute écriture', async (t) => {
    const fixture = await shellFixture(t);
    const design = fixture.input.design;
    const path = dirname(design.theme.resolver_uri);
    const logoPath = join(path, 'logo.svg');
    design.theme.logo = { light_uri: logoPath };
    await writeFile(
        join(fixture.root, fixture.shell.designPath),
        JSON.stringify(design)
    );
    await writeFile(join(fixture.root, logoPath), logo(32769));
    let before = await snapshotTree(fixture.root, []);
    let result = dryRun(fixture);
    assert.equal(result.status, 1, result.stderr + result.stdout);
    assert.match(result.stderr, /THEME_LOGO_TOO_LARGE/);
    assert.deepEqual(await snapshotTree(fixture.root, []), before);
    await writeFile(join(fixture.root, logoPath), logo(32768));
    before = await snapshotTree(fixture.root, []);
    result = dryRun(fixture);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.deepEqual(await snapshotTree(fixture.root, []), before);
    const basePath = join(fixture.root, path, 'base.tokens.json');
    const tokens = JSON.parse(await readFile(basePath, 'utf8'));
    tokens.elevation.level1.$value[0].color.alpha = 1;
    await writeFile(basePath, JSON.stringify(tokens));
    before = await snapshotTree(fixture.root, []);
    result = dryRun(fixture);
    assert.equal(result.status, 1, result.stderr + result.stdout);
    assert.match(result.stderr, /THEME_SHADOW_OPAQUE/);
    assert.deepEqual(await snapshotTree(fixture.root, []), before);
});

// R-8a, D18. Chemins attendus indépendants des noms du générateur.
function checkOwned(files, inventory, path) {
    assert.ok(Object.hasOwn(files, path) && files[path].length > 0, path);
    const matches = inventory.filter((entry) => entry.path === path);
    assert.equal(matches.length, 1, path);
    assert.equal(matches[0].sha256, hash(files[path]), path);
}

function checkLayout(app, render) {
    const ui = 'libs/' + app + '-interface/';
    const src = ui + 'src/';
    const { files, seeds, pages, manifest } = render;
    const inventory = manifest.generated_files;
    const index = src + 'index.ts';
    assert.ok(isInterfaceFreePath(app, index), index);
    for (const path of [
        ...Object.keys(files),
        ...inventory.map((entry) => entry.path),
    ]) {
        if (path.startsWith(src) || isInterfaceFreePath(app, path))
            assert.ok(path === index, 'R-8a possédé en zone libre ' + path);
    }
    checkOwned(files, inventory, index);
    checkOwned(files, inventory, 'libs/' + app + '-socle/src/journal.ts');
    for (const name of [
        'stylelint.config.mjs',
        'stylelint.compiled.config.mjs',
        'eslint.advice.config.mjs',
        'stylelint.advice.config.mjs',
        'lint-advice.mjs',
    ])
        checkOwned(files, inventory, ui + name);

    assert.ok(Object.keys(seeds).length > 0);
    for (const path of Object.keys(seeds)) {
        assert.ok(isInterfaceFreePath(app, path), path);
        assert.ok(
            path.startsWith(src + 'cadre/') ||
                pages.some(({ id }) =>
                    path.startsWith(src + 'pages/' + id + '/')
                ),
            path
        );
        assert.doesNotMatch(path, /(?:^|[./])config\.[^/]+$/i, path);
        assert.ok(!Object.hasOwn(files, path), path);
        assert.ok(!inventory.some((entry) => entry.path === path), path);
    }
}

test('coques extérieures Angular et React : sources scellées, API de lecture et mêmes couleurs', async (t) => {
    const fixture = await shellFixture(t);
    const options = {
        ...fixture.shell,
        productRoot: fixture.root,
        toolsRoot: TOOLS_ROOT,
        prefix: fixture.plan.manifest.identity.prefix,
    };
    const app = fixture.shell.appName;
    const base = `libs/${app}-socle/src/`;
    const angular = await renderProductShell(options);
    const react = await renderProductShell({
        ...options,
        profile: 'react-spa',
    });
    assert.equal(
        angular.files[base + 'theme/theme.css'],
        react.files[base + 'theme/theme.css']
    );
    assert.equal(
        angular.files[base + 'theme/theme.ts'],
        react.files[base + 'theme/theme.ts']
    );
    assert.match(
        react.files[base + 'index.ts'],
        /^import '.\/theme\/theme\.css'/
    );
    assert.equal(react.files[base + 'theme/theme.css.d.ts'], 'export {};\n');
    for (const shell of [angular, react]) {
        // La préférence ne se change que par le moteur du cadre (ADR 0118).
        for (const entry of ['index.ts', 'coque.ts'])
            assert.doesNotMatch(
                shell.files[base + entry],
                /setPreference|setSpacing/
            );
        assert.equal(
            shell.inputs.filter((input) => input.genre === 'theme').length,
            4
        );
    }
    // Programme TypeScript réel, entrée de référence du socle sur disque ;
    // le tsconfig de l’interface ne résout pas l’alias de la coque.
    const sourceRoot = join(fixture.root, 'frontiere-ts');
    const entry = join(sourceRoot, base + 'index.ts');
    for (const [path, text] of Object.entries(react.files)) {
        if (!path.startsWith(base) || !path.endsWith('.ts')) continue;
        const output = join(sourceRoot, path);
        await mkdir(dirname(output), { recursive: true });
        await writeFile(output, text);
    }
    const probe = join(sourceRoot, 'probe.ts');
    await writeFile(
        probe,
        `import { setPreference } from '@socle/${app}';\nimport { setPreference as forbidden } from '@socle-coque/${app}';\nvoid [setPreference, forbidden];\n`
    );
    const program = ts.createProgram([probe], {
        noEmit: true,
        skipLibCheck: true,
        noUncheckedSideEffectImports: true,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        module: ts.ModuleKind.ESNext,
        paths: { ['@socle/' + app]: [entry] },
    });
    const entryDiagnostics = program.getSemanticDiagnostics(
        program.getSourceFile(entry)
    );
    assert.ok(
        !entryDiagnostics.some(({ code }) => code === 2882),
        'TS2882 : ./theme/theme.css'
    );
    const diagnostics = program.getSemanticDiagnostics(
        program.getSourceFile(probe)
    );
    const message = (error) =>
        ts.flattenDiagnosticMessageText(error.messageText, '\n');
    assert.ok(
        diagnostics.some(
            (error) =>
                error.code === 2305 && message(error).includes('setPreference')
        ),
        diagnostics.map(message).join('\n')
    );
    assert.ok(
        diagnostics.some(
            (error) =>
                error.code === 2307 &&
                message(error).includes('@socle-coque/' + app)
        ),
        diagnostics.map(message).join('\n')
    );
    const project = JSON.parse(angular.files[`apps/${app}/project.json`]);
    assert.ok(project.targets.build.dependsOn.includes('bundle'));
    assert.equal(
        project.targets.bundle.options.styles[0],
        base + 'theme/theme.css'
    );
    assert.doesNotMatch(
        angular.files[`apps/${app}/public/manifest.webmanifest`],
        /background_color|theme_color/
    );
    assert.match(
        angular.files[`apps/${app}/src/index.html`],
        /name="color-scheme"/
    );
    // Le support appartient à l’espace commun des deux piles.
    const plan = fixture.plan;
    const workspace = await renderWorkspaceFiles(plan);
    for (const name of [
        'eslint-angular-pwa.mjs',
        'eslint-react-spa.mjs',
        'check-interface-styles.mjs',
    ]) {
        const path = SIGNATURE_FILES.support + '/' + name;
        checkOwned(plan.files, plan.manifest.files, path);
        checkOwned(workspace, plan.manifest.files, path);
    }
    for (const [profile, created] of [
        ['angular-pwa', angular],
        ['react-spa', react],
    ]) {
        const updated = await renderApplicationForUpdate(
            plan,
            created.manifest
        );
        for (const render of [created, updated]) {
            assert.equal(render.manifest.profile, profile);
            checkLayout(app, render);
            // Injection dans le rendu possédé, sans écriture dans le produit.
            const path = 'libs/' + app + '-interface/src/postcss.config.mjs';
            const files = { ...render.files, [path]: 'export default {};\n' };
            assert.throws(() => checkLayout(app, { ...render, files }), {
                name: 'AssertionError',
                message: 'R-8a possédé en zone libre ' + path,
            });
        }
    }
    assert.match(react.files[`apps/${app}/index.html`], /name="theme-color"/);
});

test('le mode atelier charge la charte de référence en premier', async (t) => {
    const fixture = await shellFixture(t);
    const options = {
        ...fixture.input,
        appName: 'reference-shell',
        prefix: fixture.plan.manifest.identity.prefix,
        externalWorkspace: false,
    };
    const angular = await renderAngularPwaShell(options);
    const react = await renderReactSpaShell(options);
    const reference = 'conventions/presentation/reference-theme/theme.css';
    assert.equal(
        JSON.parse(angular.files['project.json']).targets.build.options
            .styles[0],
        reference
    );
    assert.match(
        react.files['src/main.tsx'],
        /initializeColorScheme\(\);\s*createRoot\(container\)/
    );
    assert.match(
        angular.files['src/app/app.config.ts'],
        /providers:\s*\[\s*provideColorScheme\(\)/
    );
    for (const html of [
        react.files['index.html'],
        angular.files['src/index.html'],
    ])
        assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)[^>]*>/i);
    assert.doesNotMatch(react.files['src/main.tsx'], /theme\.css/);
    assert.equal(react.files['index.html'].split('theme.css').length, 2);
    assert.ok(react.files['index.html'].includes(`href="../../${reference}"`));
    for (const { files } of [angular, react]) {
        for (const [path, contents] of Object.entries(files)) {
            if (path.endsWith('theme/color-scheme.ts')) continue;
            assert.doesNotMatch(contents, /\blocalStorage\b/, path);
        }
    }
});

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`la CLI ${profile} refuse une charte incomplète et le contraste warning`, async (t) => {
        const fixture = await shellFixture(t, profile);
        const path = join(
            fixture.root,
            dirname(fixture.input.design.theme.resolver_uri),
            'light.tokens.json'
        );
        const original = await readFile(path, 'utf8');
        const incomplete = JSON.parse(original);
        delete incomplete.color.warning;
        await writeFile(path, JSON.stringify(incomplete));
        let before = await snapshotTree(fixture.root, []);
        let result = dryRun(fixture);
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, /THEME_.*warning/);
        assert.deepEqual(await snapshotTree(fixture.root, []), before);

        const contrast = JSON.parse(original);
        contrast.color.warning = contrast.color['surface-container-low'];
        await writeFile(path, JSON.stringify(contrast));
        before = await snapshotTree(fixture.root, []);
        result = dryRun(fixture);
        assert.equal(result.status, 1, result.stdout);
        const line = result.stderr
            .split('\n')
            .find((entry) =>
                entry.includes(
                    'THEME_CONTRAST warning sur surface-container-low (light)'
                )
            );
        assert.ok(line, result.stderr);
        t.diagnostic(line.trim());
        assert.deepEqual(await snapshotTree(fixture.root, []), before);
    });
}
