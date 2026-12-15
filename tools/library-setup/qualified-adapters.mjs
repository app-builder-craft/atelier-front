import { createHash } from 'node:crypto';
import {
    existsSync,
    lstatSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';

import {
    angularTailwindSources,
    scaffoldTailwind,
} from '../scaffold-tailwind-core.mjs';
import {
    SIGNATURE,
    SIGNATURE_FILES,
} from '../generator-platform/core/atelier-signature.mjs';

const ADAPTER_VERSION = '1.0.0';
export const REFERENCE_THEME_DIR = 'conventions/presentation/reference-theme';

function fail(message) {
    throw new Error(`qualified library adapter: ${message}`);
}

function sha256(content) {
    return createHash('sha256').update(content).digest('hex');
}

function stable(value) {
    if (Array.isArray(value)) return value.map(stable);
    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(
            Object.keys(value)
                .sort()
                .map((key) => [key, stable(value[key])])
        );
    }
    return value;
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

function writeOwned(root, relativePath, content, { createOnly = false } = {}) {
    const path = safePath(root, relativePath);
    if (existsSync(path)) {
        const stats = lstatSync(path);
        if (stats.isSymbolicLink() || !stats.isFile()) {
            fail(`${relativePath} existe sans être un fichier régulier`);
        }
        if (createOnly) fail(`${relativePath} existe déjà`);
    } else {
        mkdirSync(dirname(path), { recursive: true });
    }
    writeFileSync(path, content, { mode: 0o644 });
}

function readJson(root, path) {
    try {
        return JSON.parse(readRegular(root, path));
    } catch (error) {
        fail(`${path} illisible (${error.message})`);
    }
}

function appContext(workspace, app, platform) {
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(app ?? '')) {
        fail('nom d’app invalide');
    }
    const appRoot = `apps/${app}`;
    const project = readJson(workspace, `${appRoot}/project.json`);
    if (
        project.name !== app ||
        project.projectType !== 'application' ||
        typeof project.sourceRoot !== 'string' ||
        !project.sourceRoot.startsWith(`${appRoot}/`)
    ) {
        fail(`${appRoot}/project.json ne décrit pas l’application attendue`);
    }
    if (platform === 'angular') {
        if (project.targets?.build?.executor !== '@angular/build:application') {
            fail(`application Angular non reconnue : ${app}`);
        }
    } else if (platform === 'react') {
        const vite = readRegular(workspace, `${appRoot}/vite.config.mts`);
        if (!vite.includes("from '@vitejs/plugin-react'")) {
            fail(`application React/Vite non reconnue : ${app}`);
        }
    } else {
        fail(`adaptateur ${platform} non pris en charge pour ${app}`);
    }
    return { appRoot, project, sourceRoot: project.sourceRoot };
}

function updateManifest(workspace, appRoot, platform, library) {
    const path = `${appRoot}/${SIGNATURE_FILES.libraries}`;
    const manifest = readJson(workspace, path);
    if (
        manifest.schema_version !== '1.0.0' ||
        manifest.kind !== 'app-library-manifest' ||
        manifest.platform !== platform ||
        !Array.isArray(manifest.libraries) ||
        manifest.libraries.some((entry) => typeof entry !== 'string')
    ) {
        fail(`${path} invalide`);
    }
    if (manifest.libraries.includes(library)) {
        fail(`${library} est déjà déclarée dans ${path}`);
    }
    manifest.libraries.push(library);
    manifest.libraries.sort();
    writeOwned(workspace, path, `${JSON.stringify(manifest, null, 2)}\n`);
}

function ensureAngularTheme(workspace, context, themeDir) {
    const styles = context.project.targets?.build?.options?.styles;
    if (!Array.isArray(styles)) fail('tableau build.options.styles absent');
    const theme = themeDir + '/theme.css';
    if (!styles.includes(theme)) {
        const global = styles.indexOf(context.sourceRoot + '/styles.scss');
        styles.splice(global === -1 ? 0 : global, 0, theme);
    }
    writeOwned(
        workspace,
        context.appRoot + '/project.json',
        JSON.stringify(context.project, null, 2) + '\n'
    );
}

function safeThemeFile(themeDir) {
    if (
        typeof themeDir !== 'string' ||
        !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(themeDir)
    )
        fail('themeDir doit désigner un dossier relatif du workspace');
    return themeDir + '/theme.css';
}

function applyMaterial(workspace, context, themeDir) {
    const styles = context.project.targets.build.options.styles;
    if (!Array.isArray(styles)) fail('tableau build.options.styles absent');
    const candidates = styles.filter(
        (entry) =>
            typeof entry === 'string' &&
            entry.startsWith(`${context.sourceRoot}/`) &&
            entry.endsWith('.scss')
    );
    if (candidates.length !== 1) {
        fail(
            `une seule feuille SCSS globale attendue, trouvé ${candidates.length}`
        );
    }
    const current = readRegular(workspace, candidates[0]);
    if (
        current.includes("@use '@angular/material'") ||
        current.includes('mat.theme(') ||
        /@use\s+['"][^'"]*theme\.material(?:\.scss)?['"]/.test(current)
    ) {
        fail('un thème Angular Material existe déjà hors manifeste');
    }
    readRegular(workspace, themeDir + '/theme.material.scss');
    const theme = relative(
        dirname(safePath(workspace, candidates[0])),
        safePath(workspace, themeDir + '/theme.material')
    )
        .split(sep)
        .join('/');
    writeOwned(workspace, candidates[0], `@use '${theme}';\n\n${current}`);
    ensureAngularTheme(workspace, context, themeDir);
}

function applyAngularTailwind(workspace, context, track, themeDir) {
    const version = track.packages?.tailwindcss;
    if (
        !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)/.test(version ?? '')
    ) {
        fail('version Tailwind exacte absente de la piste qualifiée');
    }
    const { postcss, css } = angularTailwindSources(
        workspace,
        themeDir,
        context.sourceRoot
    );
    writeOwned(workspace, `${context.appRoot}/.postcssrc.json`, postcss, {
        createOnly: true,
    });
    writeOwned(
        workspace,
        `${context.sourceRoot}/tailwind.css`,
        `/* Adaptateur qualifié ${SIGNATURE.name}, tailwindcss@${version}. */\n${css}`,
        { createOnly: true }
    );
    const styles = context.project.targets?.build?.options?.styles;
    if (!Array.isArray(styles)) fail('tableau build.options.styles absent');
    const entry = `${context.sourceRoot}/tailwind.css`;
    if (styles.includes(entry)) fail(`${entry} est déjà câblé`);
    styles.unshift(entry);
    ensureAngularTheme(workspace, context, themeDir);
}

function applyReactTailwind(workspace, context, track, themeDir) {
    const version = track.packages?.tailwindcss;
    const viteVersion = track.packages?.['@tailwindcss/vite'];
    if (
        !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)/.test(
            version ?? ''
        ) ||
        viteVersion !== version
    ) {
        fail(
            'versions Tailwind/Vite exactes, identiques et qualifiées requises'
        );
    }
    scaffoldTailwind({
        repository: workspace,
        app: context.project.name,
        platform: 'react',
        themeDir,
        tailwindVersion: version,
    });
}

function applyTailwind(workspace, context, track, platform, themeDir) {
    if (platform === 'angular') {
        applyAngularTailwind(workspace, context, track, themeDir);
        return;
    }
    if (platform === 'react') {
        applyReactTailwind(workspace, context, track, themeDir);
        return;
    }
    fail(`adaptateur Tailwind absent pour ${platform}`);
}

function descriptorInputs(repository, platform, library) {
    const paths = [
        'tools/library-setup/qualified-adapters.mjs',
        ...readdirSync(safePath(repository, REFERENCE_THEME_DIR)).map(
            (file) => REFERENCE_THEME_DIR + '/' + file
        ),
    ];
    if (platform === 'angular' && library === 'tailwind') {
        paths.push(
            'conventions/libraries/angular/tailwind.postcssrc.json',
            'conventions/libraries/angular/tailwind.template.css',
            'tools/scaffold-tailwind-core.mjs'
        );
    }
    if (platform === 'react' && library === 'tailwind') {
        paths.push(
            'conventions/libraries/react/tailwind.template.css',
            'tools/scaffold-tailwind-core.mjs'
        );
    }
    return Object.fromEntries(
        paths
            .sort()
            .map((path) => [path, sha256(readRegular(repository, path))])
    );
}

export function qualifiedAdapterDescriptor(repository, platform, library) {
    const supported = new Set([
        'angular/angular-material',
        'angular/tailwind',
        'react/tailwind',
    ]);
    const key = `${platform}/${library}`;
    if (!supported.has(key)) fail(`adaptateur absent : ${key}`);
    const payload = {
        schema_version: ADAPTER_VERSION,
        id: `${key}@1`,
        inputs_sha256: descriptorInputs(repository, platform, library),
    };
    return {
        ...payload,
        digest_sha256: sha256(JSON.stringify(stable(payload))),
    };
}

/**
 * Transformations possédées par la plateforme. Cette fonction ne charge ni
 * schematic, ni paquet cible, ni navigateur. Ses seules entrées sont le tree
 * applicatif et la piste exacte déjà qualifiée.
 */
export function applyQualifiedAdapter({
    workspace,
    app,
    platform,
    library,
    track,
    themeDir,
}) {
    readRegular(workspace, safeThemeFile(themeDir));
    const context = appContext(workspace, app, platform);
    if (library === 'angular-material')
        applyMaterial(workspace, context, themeDir);
    else if (library === 'tailwind') {
        applyTailwind(workspace, context, track, platform, themeDir);
    } else fail(`adaptateur absent : ${platform}/${library}`);
    updateManifest(workspace, context.appRoot, platform, library);
    return qualifiedAdapterDescriptor(workspace, platform, library);
}
