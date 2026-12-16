import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { EXTERNAL_DESIGN_VERSIONS } from './application-design-versions.mjs';
import {
    readDesignTokens,
    THEME_FILES,
    themeResolverErrors,
} from './design-tokens.mjs';
import {
    externalFailure,
    safeRelativePath,
} from './external-application-paths.mjs';
import { sha256 } from './generation-manifest.mjs';
import { themeLogoErrors } from './theme-logo.mjs';

const themeBindings = new WeakMap();
export const REFERENCE_THEME_DIR = 'conventions/presentation/reference-theme';
export const THEME_RESOLVER = 'theme.resolver.json';

export function checkThemeDesign(design, mode) {
    if (mode === 'external') {
        if (!EXTERNAL_DESIGN_VERSIONS.has(design.schema_version))
            externalFailure(`EXTERNAL_DESIGN_VERSION ${design.schema_version}`);
        if (
            !design.theme ||
            typeof design.theme !== 'object' ||
            Array.isArray(design.theme)
        )
            externalFailure('THEME_MISSING');
    } else if (mode === 'internal' && Object.hasOwn(design, 'theme')) {
        externalFailure(`INTERNAL_DESIGN_THEME ${design.theme?.resolver_uri}`);
    }
    if (Object.hasOwn(design, 'texts')) externalFailure('TEXTS_UNSUPPORTED');
}

export function applicationThemePaths(design) {
    if (!design.theme) return {};
    const path = design.theme.resolver_uri;
    if (typeof path !== 'string' || posix.basename(path) !== THEME_RESOLVER)
        externalFailure('THEME_RESOLVER_URI');
    const resolver = safeRelativePath(path);
    const dir = posix.dirname(resolver);
    const paths = {
        resolver,
        ...Object.fromEntries(
            Object.entries(THEME_FILES).map(([mode, file]) => [
                mode,
                posix.join(dir, file),
            ])
        ),
    };
    for (const mode of ['light', 'dark']) {
        const uri = design.theme.logo?.[mode + '_uri'];
        if (uri !== undefined) paths[mode + 'Logo'] = safeRelativePath(uri);
    }
    return paths;
}

function requireValid(result, lightLogo, darkLogo) {
    const errors = [...result.errors, ...themeLogoErrors(lightLogo, darkLogo)];
    if (errors.length) externalFailure(errors.join('\n'));
    return { ...result.theme, lightLogo, darkLogo };
}

export async function bindApplicationTheme(design, read) {
    const paths = applicationThemePaths(design);
    const resolver = await read(paths.resolver);
    const resolverErrors = themeResolverErrors(resolver);
    if (resolverErrors.length) externalFailure(resolverErrors.join('\n'));
    const bytes = Object.fromEntries(
        await Promise.all(
            Object.entries(paths).map(async ([key, path]) => [
                key,
                key === 'resolver' ? resolver : await read(path),
            ])
        )
    );
    const theme = requireValid(
        readDesignTokens(bytes),
        bytes.lightLogo,
        bytes.darkLogo
    );
    const hashes = new Map(
        Object.entries(paths).map(([key, path]) => [path, sha256(bytes[key])])
    );
    themeBindings.set(design, { theme, hashes });
}

export function assertThemeSource(design, path, bytes) {
    const recorded = themeBindings.get(design)?.hashes.get(path);
    if (recorded !== undefined && recorded !== sha256(bytes))
        externalFailure(`THEME_SOURCE_CHANGED ${path}`);
}

export function boundApplicationTheme(design) {
    return themeBindings.get(design)?.theme;
}

export function readReferenceTheme(
    directory = new URL(
        '../../../' + REFERENCE_THEME_DIR + '/',
        import.meta.url
    )
) {
    const bytes = (name) =>
        readFileSync(
            directory instanceof URL
                ? new URL(name, directory)
                : resolve(directory, name)
        );
    return requireValid(
        readDesignTokens({
            resolver: bytes(THEME_RESOLVER),
            ...Object.fromEntries(
                Object.entries(THEME_FILES).map(([key, name]) => [
                    key,
                    bytes(name),
                ])
            ),
        })
    );
}
