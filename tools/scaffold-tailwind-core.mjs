import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';

import { SIGNATURE } from './generator-platform/core/atelier-signature.mjs';

const ANGULAR_TEMPLATE = 'conventions/libraries/angular/tailwind.template.css';
const ANGULAR_POSTCSS = 'conventions/libraries/angular/tailwind.postcssrc.json';
const REACT_TEMPLATE = 'conventions/libraries/react/tailwind.template.css';

function fail(message) {
    throw new Error(`scaffold-tailwind: ${message}`);
}

function safePath(root, relativePath) {
    if (
        typeof relativePath !== 'string' ||
        relativePath === '' ||
        relativePath.startsWith('/') ||
        relativePath.split('/').some((part) => !part || part === '..')
    ) {
        fail(`chemin relatif invalide : ${relativePath}`);
    }
    const absolute = resolve(root, ...relativePath.split('/'));
    const within = relative(resolve(root), absolute);
    if (within === '..' || within.startsWith(`..${sep}`)) {
        fail(`chemin hors workspace : ${relativePath}`);
    }
    return absolute;
}

function readRegular(root, relativePath) {
    const path = safePath(root, relativePath);
    const stats = lstatSync(path);
    if (stats.isSymbolicLink() || !stats.isFile()) {
        fail(`${relativePath} n'est pas un fichier régulier`);
    }
    return readFileSync(path, 'utf8');
}

function writeNew(root, relativePath, content) {
    const path = safePath(root, relativePath);
    if (existsSync(path)) fail(`${relativePath} existe déjà`);
    const parentStats = lstatSync(dirname(path));
    if (parentStats.isSymbolicLink() || !parentStats.isDirectory()) {
        fail(`${relativePath}: parent non régulier`);
    }
    writeFileSync(path, content, { flag: 'wx', mode: 0o644 });
}

function replaceRegular(root, relativePath, content) {
    const path = safePath(root, relativePath);
    const stats = lstatSync(path);
    if (stats.isSymbolicLink() || !stats.isFile()) {
        fail(`${relativePath} n'est pas un fichier régulier`);
    }
    writeFileSync(path, content, { mode: 0o644 });
}

function assertApp(repository, app) {
    if (!/^[a-z][a-z0-9-]*$/.test(app ?? '')) {
        fail('nom d’app kebab-case requis');
    }
    const appRoot = `apps/${app}`;
    const stats = lstatSync(safePath(repository, appRoot));
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
        fail(`${appRoot} n'est pas un répertoire régulier`);
    }
}

function exactVersion(version) {
    if (
        !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/.test(
            version ?? ''
        )
    ) {
        fail('version Tailwind SemVer exacte requise');
    }
    return version;
}

function replaceOnce(content, search, replacement, label) {
    const occurrences = content.split(search).length - 1;
    if (occurrences !== 1) {
        fail(`${label}: une occurrence attendue, ${occurrences} trouvée(s)`);
    }
    return content.replace(search, replacement);
}

// Gabarits génériques de l'atelier : aucune application de référence n'est lue.
// Le scan Tailwind reste borné aux sources de l'application cible (`@source './'`).
function themePath(repository, themeDir, sourceRoot, file) {
    if (
        typeof themeDir !== 'string' ||
        !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(themeDir)
    )
        fail('themeDir doit désigner un dossier relatif du workspace');
    const path = themeDir + '/' + file;
    readRegular(repository, path);
    const from = relative(
        safePath(repository, sourceRoot),
        safePath(repository, path)
    )
        .split(sep)
        .join('/');
    return from.startsWith('.') ? from : './' + from;
}

function themeImport(template, repository, themeDir, sourceRoot) {
    const path = themePath(
        repository,
        themeDir,
        sourceRoot,
        'theme.tailwind.css'
    );
    const entry = "@import 'tailwindcss' source(none);";
    return replaceOnce(
        template,
        entry,
        `${entry}\n@import '${path}';`,
        'import du thème'
    );
}

export function angularTailwindSources(repository, themeDir, sourceRoot) {
    const postcss = readRegular(repository, ANGULAR_POSTCSS);
    const css = readRegular(repository, ANGULAR_TEMPLATE);
    if (
        !postcss.includes('@tailwindcss/postcss') ||
        !css.includes("@import 'tailwindcss' source(none);") ||
        !css.includes("@source './';")
    ) {
        fail(`${ANGULAR_TEMPLATE}: source Angular bornée absente`);
    }
    return { postcss, css: themeImport(css, repository, themeDir, sourceRoot) };
}

function scaffoldAngular(repository, app, version, themeDir) {
    const appRoot = `apps/${app}`;
    const sources = angularTailwindSources(
        repository,
        themeDir,
        appRoot + '/src'
    );
    writeNew(repository, `${appRoot}/.postcssrc.json`, sources.postcss);
    writeNew(
        repository,
        `${appRoot}/src/tailwind.css`,
        `/* Adaptateur qualifié ${SIGNATURE.name}, tailwindcss@${version}. */\n${sources.css}`
    );

    const projectPath = `${appRoot}/project.json`;
    const project = JSON.parse(readRegular(repository, projectPath));
    const styles = project.targets?.build?.options?.styles;
    if (!Array.isArray(styles)) {
        fail(`${projectPath}: build.options.styles absent`);
    }
    const entry = `${appRoot}/src/tailwind.css`;
    if (styles.includes(entry)) fail(`${entry} est déjà câblé`);
    styles.unshift(entry);
    const theme = themeDir + '/theme.css';
    if (!styles.includes(theme)) {
        themePath(repository, themeDir, appRoot + '/src', 'theme.css');
        styles.splice(1, 0, theme);
    }
    replaceRegular(
        repository,
        projectPath,
        `${JSON.stringify(project, null, 2)}\n`
    );
    return [
        `${appRoot}/.postcssrc.json`,
        `${appRoot}/src/tailwind.css`,
        projectPath,
    ];
}

function scaffoldReact(repository, app, version, themeDir) {
    const appRoot = `apps/${app}`;
    const template = readRegular(repository, REACT_TEMPLATE);
    if (
        !template.includes("@import 'tailwindcss' source(none);") ||
        !template.includes("@source './';")
    ) {
        fail(`${REACT_TEMPLATE}: source React bornée absente`);
    }
    const cssPath = `${appRoot}/src/tailwind.css`;
    writeNew(
        repository,
        cssPath,
        `/* Adaptateur qualifié ${SIGNATURE.name}, tailwindcss@${version}. */\n${themeImport(template, repository, themeDir, appRoot + '/src')}`
    );

    const mainPath = `${appRoot}/src/main.tsx`;
    const main = readRegular(repository, mainPath);
    if (main.includes("import './tailwind.css'")) {
        fail(`${mainPath}: Tailwind est déjà importé`);
    }
    const href = themePath(repository, themeDir, appRoot, 'theme.css');
    const indexPath = `${appRoot}/index.html`;
    const html = readRegular(repository, indexPath);
    if (!html.includes(`href="${href}"`)) {
        replaceRegular(
            repository,
            indexPath,
            replaceOnce(
                html,
                '</head>',
                `    <link rel="stylesheet" href="${href}" />\n    </head>`,
                indexPath
            )
        );
    }
    replaceRegular(
        repository,
        mainPath,
        replaceOnce(
            main,
            "import './styles.scss';",
            "import './tailwind.css';\nimport './styles.scss';",
            `${mainPath}: import global SCSS`
        )
    );

    const vitePath = `${appRoot}/vite.config.mts`;
    let vite = readRegular(repository, vitePath);
    if (vite.includes('@tailwindcss/vite')) {
        fail(`${vitePath}: plugin Tailwind déjà présent`);
    }
    vite = replaceOnce(
        vite,
        "import react from '@vitejs/plugin-react';",
        "import tailwindcss from '@tailwindcss/vite';\nimport react from '@vitejs/plugin-react';",
        `${vitePath}: import React Vite`
    );
    vite = replaceOnce(
        vite,
        'plugins: [react()',
        'plugins: [tailwindcss(), react()',
        `${vitePath}: liste de plugins`
    );
    replaceRegular(repository, vitePath, vite);
    return [cssPath, mainPath, vitePath];
}

export function scaffoldTailwind({
    repository,
    app,
    platform,
    tailwindVersion,
    themeDir,
}) {
    assertApp(repository, app);
    const version = exactVersion(tailwindVersion);
    if (platform === 'angular') {
        return scaffoldAngular(repository, app, version, themeDir);
    }
    if (platform === 'react') {
        return scaffoldReact(repository, app, version, themeDir);
    }
    fail(`plateforme non prise en charge : ${platform}`);
}
