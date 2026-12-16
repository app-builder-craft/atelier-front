import assert from 'node:assert/strict';
import {
    cpSync,
    mkdtempSync,
    mkdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import {
    applyQualifiedAdapter,
    qualifiedAdapterDescriptor,
    REFERENCE_THEME_DIR,
} from './qualified-adapters.mjs';
import { scaffoldTailwind } from '../scaffold-tailwind-core.mjs';
import {
    SIGNATURE,
    SIGNATURE_FILES,
    signatureName,
} from '../generator-platform/core/atelier-signature.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;

// Première ligne du CSS Tailwind écrit par l'atelier, signée de son nom (lot
// MARQUE, commit 4) : adaptateur Angular, adaptateur React et commande
// `scaffold-tailwind` l'écrivent chacun.
const signedComment = (version) =>
    `/* Adaptateur qualifié ${SIGNATURE.name}, tailwindcss@${version}. */\n`;

function put(root, path, content) {
    const absolute = join(root, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
}

function copy(root, source, target) {
    const destination = join(root, target);
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(join(ROOT, source), destination);
}

function fixture(t, { libraries = [] } = {}) {
    const root = mkdtempSync(
        join(tmpdir(), signatureName('qualified-adapter-'))
    );
    t.after(() => rmSync(root, { recursive: true, force: true }));
    put(
        root,
        'apps/demo/project.json',
        `${JSON.stringify(
            {
                name: 'demo',
                projectType: 'application',
                sourceRoot: 'apps/demo/src',
                targets: {
                    build: {
                        executor: '@angular/build:application',
                        options: { styles: ['apps/demo/src/styles.scss'] },
                    },
                    lint: {},
                    test: {},
                },
            },
            null,
            2
        )}\n`
    );
    put(
        root,
        `apps/demo/${SIGNATURE_FILES.libraries}`,
        `${JSON.stringify(
            {
                schema_version: '1.0.0',
                kind: 'app-library-manifest',
                platform: 'angular',
                libraries,
            },
            null,
            2
        )}\n`
    );
    put(root, 'apps/demo/src/styles.scss', 'body { color: navy; }\n');
    put(
        root,
        'apps/demo/src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\n\nexport const appConfig: ApplicationConfig = {\n    providers: [],\n};\n`
    );
    copy(
        root,
        'conventions/libraries/angular/tailwind.postcssrc.json',
        'conventions/libraries/angular/tailwind.postcssrc.json'
    );
    copy(
        root,
        'conventions/libraries/angular/tailwind.template.css',
        'conventions/libraries/angular/tailwind.template.css'
    );
    copy(
        root,
        'tools/scaffold-tailwind-core.mjs',
        'tools/scaffold-tailwind-core.mjs'
    );
    cpSync(join(ROOT, REFERENCE_THEME_DIR), join(root, REFERENCE_THEME_DIR), {
        recursive: true,
    });
    copy(
        root,
        'tools/library-setup/qualified-adapters.mjs',
        'tools/library-setup/qualified-adapters.mjs'
    );
    return root;
}

function reactFixture(t, { libraries = [] } = {}) {
    const root = mkdtempSync(
        join(tmpdir(), signatureName('react-tailwind-adapter-'))
    );
    t.after(() => rmSync(root, { recursive: true, force: true }));
    put(
        root,
        'apps/demo/project.json',
        `${JSON.stringify(
            {
                name: 'demo',
                projectType: 'application',
                sourceRoot: 'apps/demo/src',
                targets: {},
            },
            null,
            2
        )}\n`
    );
    put(
        root,
        `apps/demo/${SIGNATURE_FILES.libraries}`,
        `${JSON.stringify(
            {
                schema_version: '1.0.0',
                kind: 'app-library-manifest',
                platform: 'react',
                libraries,
            },
            null,
            2
        )}\n`
    );
    put(
        root,
        'apps/demo/src/main.tsx',
        "import { App } from './app/app';\nimport './styles.scss';\n\nvoid App;\n"
    );
    put(
        root,
        'apps/demo/index.html',
        '<html><head></head><body></body></html>'
    );
    put(root, 'apps/demo/src/styles.scss', ':root { color: navy; }\n');
    put(
        root,
        'apps/demo/vite.config.mts',
        "import react from '@vitejs/plugin-react';\nimport { defineConfig } from 'vite';\n\nexport default defineConfig({\n    plugins: [react()],\n});\n"
    );
    for (const path of [
        'conventions/libraries/react/tailwind.template.css',
        'tools/library-setup/qualified-adapters.mjs',
        'tools/scaffold-tailwind-core.mjs',
    ]) {
        copy(root, path, path);
    }
    cpSync(join(ROOT, REFERENCE_THEME_DIR), join(root, REFERENCE_THEME_DIR), {
        recursive: true,
    });
    return root;
}

function manifest(root) {
    return JSON.parse(
        readFileSync(
            join(root, `apps/demo/${SIGNATURE_FILES.libraries}`),
            'utf8'
        )
    );
}

test('Material ajoute un thème plateforme sans perdre les styles humains', (t) => {
    const root = fixture(t);
    applyQualifiedAdapter({
        themeDir: REFERENCE_THEME_DIR,
        workspace: root,
        app: 'demo',
        platform: 'angular',
        library: 'angular-material',
        track: { packages: { '@angular/material': '22.0.5' } },
    });
    const styles = readFileSync(
        join(root, 'apps/demo/src/styles.scss'),
        'utf8'
    );
    assert.match(styles, /@use '[^']*reference-theme\/theme\.material'/);
    assert.match(styles, /body \{ color: navy; \}/);
    const project = JSON.parse(
        readFileSync(join(root, 'apps/demo/project.json'), 'utf8')
    );
    assert.equal(
        project.targets.build.options.styles.filter(
            (path) => path === REFERENCE_THEME_DIR + '/theme.css'
        ).length,
        1
    );
    assert.deepEqual(manifest(root).libraries, ['angular-material']);
});

test('Tailwind dérive les fichiers relus et câble exactement l’app cible', (t) => {
    const root = fixture(t);
    applyQualifiedAdapter({
        themeDir: REFERENCE_THEME_DIR,
        workspace: root,
        app: 'demo',
        platform: 'angular',
        library: 'tailwind',
        track: {
            packages: {
                tailwindcss: '4.3.3',
                '@tailwindcss/postcss': '4.3.3',
            },
        },
    });
    const css = readFileSync(join(root, 'apps/demo/src/tailwind.css'), 'utf8');
    assert.ok(css.startsWith(signedComment('4.3.3')), css.split('\n')[0]);
    assert.match(css, /@import 'tailwindcss' source\(none\)/);
    assert.match(css, /@source '\.\/';/);
    assert.doesNotMatch(css, /@source '\.\.\//);
    const project = JSON.parse(
        readFileSync(join(root, 'apps/demo/project.json'), 'utf8')
    );
    assert.equal(
        project.targets.build.options.styles[0],
        'apps/demo/src/tailwind.css'
    );
    assert.deepEqual(manifest(root).libraries, ['tailwind']);
});

for (const linked of [true, false])
    test(`Tailwind React : plugin officiel, SCSS séparé, charte unique (lien existant : ${linked})`, (t) => {
        const root = reactFixture(t);
        const href = `../../${REFERENCE_THEME_DIR}/theme.css`;
        const index = 'apps/demo/index.html';
        const original = `<head>\n    <link rel="stylesheet"\n        href="${href}" />\n</head>`;
        if (linked) put(root, index, original);
        applyQualifiedAdapter({
            themeDir: REFERENCE_THEME_DIR,
            workspace: root,
            app: 'demo',
            platform: 'react',
            library: 'tailwind',
            track: {
                packages: {
                    tailwindcss: '4.3.3',
                    '@tailwindcss/vite': '4.3.3',
                },
            },
        });

        const css = readFileSync(
            join(root, 'apps/demo/src/tailwind.css'),
            'utf8'
        );
        const main = readFileSync(join(root, 'apps/demo/src/main.tsx'), 'utf8');
        const vite = readFileSync(
            join(root, 'apps/demo/vite.config.mts'),
            'utf8'
        );
        assert.ok(css.startsWith(signedComment('4.3.3')), css.split('\n')[0]);
        assert.match(css, /@import 'tailwindcss' source\(none\)/);
        assert.match(css, /@source '\.\/'/);
        const html = readFileSync(join(root, index), 'utf8');
        assert.equal(html.split(`href="${href}"`).length, 2);
        if (linked) assert.equal(html, original);
        assert.doesNotMatch(main, /theme\.css/);
        assert.match(main, /tailwind\.css';\nimport '\.\/styles\.scss'/);
        assert.match(vite, /from '@tailwindcss\/vite'/);
        assert.match(vite, /plugins: \[tailwindcss\(\), react\(\)\]/);
        assert.deepEqual(manifest(root).libraries, ['tailwind']);

        const descriptor = qualifiedAdapterDescriptor(
            root,
            'react',
            'tailwind'
        );
        assert.equal(descriptor.id, 'react/tailwind@1');
    });

// La commande `scaffold-tailwind` (Angular) écrit à l'octet le CSS signé de
// l'adaptateur qualifié : un seul commentaire, deux écrivains.
test('scaffold-tailwind Angular écrit le CSS signé de l’adaptateur qualifié', (t) => {
    const scaffolded = fixture(t);
    scaffoldTailwind({
        themeDir: REFERENCE_THEME_DIR,
        repository: scaffolded,
        app: 'demo',
        platform: 'angular',
        tailwindVersion: '4.3.3',
    });
    const adapted = fixture(t);
    applyQualifiedAdapter({
        themeDir: REFERENCE_THEME_DIR,
        workspace: adapted,
        app: 'demo',
        platform: 'angular',
        library: 'tailwind',
        track: {
            packages: {
                tailwindcss: '4.3.3',
                '@tailwindcss/postcss': '4.3.3',
            },
        },
    });
    const css = (root) =>
        readFileSync(join(root, 'apps/demo/src/tailwind.css'), 'utf8');
    assert.ok(
        css(scaffolded).startsWith(signedComment('4.3.3')),
        css(scaffolded).split('\n')[0]
    );
    assert.equal(css(scaffolded), css(adapted));
});

for (const [label, plugins, expectedPlugins] of [
    ['historique', 'react()', 'tailwindcss(), react()'],
    [
        'Nx 24',
        'react(), nxReadySignal()',
        'tailwindcss(), react(), nxReadySignal()',
    ],
]) {
    test(`Tailwind React conserve exactement les plugins ${label}`, (t) => {
        const root = reactFixture(t);
        const readyImport =
            label === 'Nx 24'
                ? "import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';\n"
                : '';
        put(
            root,
            'apps/demo/vite.config.mts',
            `import react from '@vitejs/plugin-react';\n${readyImport}import { defineConfig } from 'vite';\n\nexport default defineConfig({\n    plugins: [${plugins}],\n});\n`
        );
        applyQualifiedAdapter({
            themeDir: REFERENCE_THEME_DIR,
            workspace: root,
            app: 'demo',
            platform: 'react',
            library: 'tailwind',
            track: {
                packages: {
                    tailwindcss: '4.3.3',
                    '@tailwindcss/vite': '4.3.3',
                },
            },
        });
        assert.equal(
            readFileSync(join(root, 'apps/demo/vite.config.mts'), 'utf8'),
            `import tailwindcss from '@tailwindcss/vite';\nimport react from '@vitejs/plugin-react';\n${readyImport}import { defineConfig } from 'vite';\n\nexport default defineConfig({\n    plugins: [${expectedPlugins}],\n});\n`
        );
        assert.deepEqual(manifest(root).libraries, ['tailwind']);
    });
}

for (const [occurrences, declarations] of [
    [0, '    plugins: [nxReadySignal()],'],
    [2, '    plugins: [react(), nxReadySignal()],\n    plugins: [react()],'],
]) {
    test(`Tailwind React refuse ${occurrences} préfixes de plugins`, (t) => {
        const root = reactFixture(t);
        const vite = `import react from '@vitejs/plugin-react';\nimport { defineConfig } from 'vite';\n\nexport default defineConfig({\n${declarations}\n});\n`;
        put(root, 'apps/demo/vite.config.mts', vite);
        assert.throws(
            () =>
                applyQualifiedAdapter({
                    themeDir: REFERENCE_THEME_DIR,
                    workspace: root,
                    app: 'demo',
                    platform: 'react',
                    library: 'tailwind',
                    track: {
                        packages: {
                            tailwindcss: '4.3.3',
                            '@tailwindcss/vite': '4.3.3',
                        },
                    },
                }),
            {
                message: `scaffold-tailwind: apps/demo/vite.config.mts: liste de plugins: une occurrence attendue, ${occurrences} trouvée(s)`,
            }
        );
        assert.equal(
            readFileSync(join(root, 'apps/demo/vite.config.mts'), 'utf8'),
            vite
        );
        assert.deepEqual(manifest(root).libraries, []);
    });
}

test('les conflits et la dérive d’une entrée qualifiée échouent fermés', (t) => {
    const root = fixture(t, { libraries: ['tailwind'] });
    assert.throws(
        () =>
            applyQualifiedAdapter({
                themeDir: REFERENCE_THEME_DIR,
                workspace: root,
                app: 'demo',
                platform: 'angular',
                library: 'tailwind',
                track: { packages: { tailwindcss: '4.3.3' } },
            }),
        /existe déjà|déjà déclarée/
    );

    const before = qualifiedAdapterDescriptor(root, 'angular', 'tailwind');
    writeFileSync(
        join(root, 'conventions/libraries/angular/tailwind.postcssrc.json'),
        '{"plugins":{}}\n'
    );
    const after = qualifiedAdapterDescriptor(root, 'angular', 'tailwind');
    assert.notEqual(after.digest_sha256, before.digest_sha256);
});

// Appli de qualification Angular Tailwind : son tailwind.css est la sortie du
// générateur pour la piste `verified`. Sans cette comparaison, le marquage
// `tailwindcss@<version>` restait périmé après une montée de Tailwind sans
// qu'aucun contrôle ne rougisse (entretien AF-1).
function generatedAngularTailwindCss(t, track) {
    const root = fixture(t);
    applyQualifiedAdapter({
        themeDir: REFERENCE_THEME_DIR,
        workspace: root,
        app: 'demo',
        platform: 'angular',
        library: 'tailwind',
        track,
    });
    return readFileSync(join(root, 'apps/demo/src/tailwind.css'), 'utf8');
}

function angularTailwindTracks() {
    return JSON.parse(
        readFileSync(
            join(ROOT, 'conventions/libraries/angular/tailwind.compat.json'),
            'utf8'
        )
    ).tracks;
}

// Piste `verified` unique, ou null pendant une requalification (pistes
// `candidate` sans attestation, entre la préparation et les promotions).
function verifiedAngularTailwindTrack() {
    const verified = angularTailwindTracks().filter(
        (track) => track.status === 'verified'
    );
    assert.ok(verified.length <= 1, 'au plus une piste verified attendue');
    return verified[0] ?? null;
}

const QUALIFICATION_TAILWIND_CSS =
    'apps/library-qualification-angular-tailwind/src/tailwind.css';

test('l’appli de qualification Angular Tailwind porte la sortie du générateur (piste verified)', (t) => {
    const track = verifiedAngularTailwindTrack();
    if (track === null) {
        t.skip('aucune piste verified : requalification en cours');
        return;
    }
    const expected = generatedAngularTailwindCss(t, track);
    assert.ok(
        expected.startsWith(signedComment(track.packages.tailwindcss)),
        expected.split('\n')[0]
    );
    const actual = readFileSync(join(ROOT, QUALIFICATION_TAILWIND_CSS), 'utf8');
    assert.equal(actual, expected);
});

test('le marquage généré suit la version de la piste (sinon la comparaison ne détecterait rien)', (t) => {
    const track = angularTailwindTracks()[0];
    const version = track.packages.tailwindcss;
    const older = version.replace(/\d+$/, (n) => String(Number(n) - 1));
    assert.notEqual(older, version);
    const current = generatedAngularTailwindCss(t, track);
    const previous = generatedAngularTailwindCss(t, {
        packages: { ...track.packages, tailwindcss: older },
    });
    assert.ok(current.startsWith(signedComment(version)));
    assert.ok(previous.startsWith(signedComment(older)));
    assert.notEqual(current, previous);
});

test('themeDir est obligatoire et tous ses fichiers scellent le descripteur Material', (t) => {
    const root = fixture(t);
    assert.throws(
        () =>
            applyQualifiedAdapter({
                workspace: root,
                app: 'demo',
                platform: 'angular',
                library: 'angular-material',
            }),
        /themeDir/
    );
    const before = qualifiedAdapterDescriptor(
        root,
        'angular',
        'angular-material'
    );
    const path = join(REFERENCE_THEME_DIR, 'theme.material.scss');
    put(root, path, readFileSync(join(root, path), 'utf8') + '\n');
    assert.notEqual(
        qualifiedAdapterDescriptor(root, 'angular', 'angular-material')
            .digest_sha256,
        before.digest_sha256
    );
});
