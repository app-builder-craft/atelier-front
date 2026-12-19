import { renderThemeTailwind } from './theme-tailwind-renderer.mjs';
import { renderThemeMaterial } from './theme-material-renderer.mjs';
import { renderedColorErrors } from '../core/css-color-guard.mjs';
import { posix } from 'node:path';
import {
    boundApplicationTheme,
    readReferenceTheme,
    REFERENCE_THEME_DIR,
} from '../core/application-theme.mjs';
import {
    coqueRoot,
    SOCLE_THEME_DIR,
    socleRoot,
    THEME_LOGO_LIGHT,
    THEME_LOGO_DARK,
} from '../core/socle-names.mjs';
import { renderThemeCss } from './theme-css-renderer.mjs';
import { renderThemeTs } from './theme-ts-renderer.mjs';
import { renderAngularColorScheme } from './angular-color-scheme-renderer.mjs';
import { renderReactColorScheme } from './react-color-scheme-renderer.mjs';

const relativeTheme = (root) =>
    posix.relative(root, REFERENCE_THEME_DIR + '/theme.css');

export function themeZone(profile, theme) {
    const react = profile === 'react-spa';
    return {
        [SOCLE_THEME_DIR + '/theme.css']: renderThemeCss(theme).css,
        [SOCLE_THEME_DIR + '/theme.tailwind.css']: renderThemeTailwind(),
        ...(!react
            ? {
                  [SOCLE_THEME_DIR + '/theme.material.scss']:
                      renderThemeMaterial(),
              }
            : {}),
        [SOCLE_THEME_DIR + '/theme.ts']: renderThemeTs(theme),
        [SOCLE_THEME_DIR + '/color-scheme.ts']: react
            ? renderReactColorScheme()
            : renderAngularColorScheme(),
        ...(react
            ? { [SOCLE_THEME_DIR + '/theme.css.d.ts']: 'export {};\n' }
            : {}),
    };
}

export function themeExports(profile, owner) {
    if (owner === 'interface') {
        const read = profile === 'react-spa' ? 'useColorScheme' : 'colorScheme';
        return `export { themeColor, type ThemeColorRole } from './theme/theme';\nexport { ${read} } from './theme/color-scheme';\n`;
    }
    const initialize =
        profile === 'react-spa'
            ? 'initializeColorScheme'
            : 'provideColorScheme';
    return `export { ${initialize}, getPreference, setPreference } from './theme/color-scheme';\n`;
}

export function wireShellTheme(
    files,
    { profile, appName, design, externalWorkspace, alias }
) {
    const theme = externalWorkspace
        ? boundApplicationTheme(design)
        : readReferenceTheme();
    if (!theme) return undefined;
    const index = profile === 'angular-pwa' ? 'src/index.html' : 'index.html';
    files[index] = files[index].replace(
        /(?: {8}<meta name="theme-color"[^>]*>\n)? {4}<\/head>/,
        '        <meta name="color-scheme" content="light dark" />\n        <meta name="theme-color" />\n    </head>'
    );
    if (profile === 'angular-pwa') {
        const project = JSON.parse(files['project.json']);
        project.targets.build.options.styles.unshift(
            externalWorkspace
                ? socleRoot(appName) + '/' + SOCLE_THEME_DIR + '/theme.css'
                : REFERENCE_THEME_DIR + '/theme.css'
        );
        files['project.json'] = JSON.stringify(project, null, 2) + '\n';
        const manifest = JSON.parse(files['public/manifest.webmanifest']);
        delete manifest.background_color;
        delete manifest.theme_color;
        files['public/manifest.webmanifest'] =
            JSON.stringify(manifest, null, 2) + '\n';
        const config = files['src/app/app.config.ts'];
        files['src/app/app.config.ts'] =
            `import { provideColorScheme } from '${alias ?? '../theme/color-scheme'}';\n` +
            config.replace(
                /providers:\s*\[/,
                'providers: [provideColorScheme(), '
            );
    } else {
        if (!externalWorkspace) {
            const href = relativeTheme(coqueRoot(appName));
            files[index] = files[index].replace(
                '    </head>',
                `        <link rel="stylesheet" href="${href}" />\n    </head>`
            );
        }
        const entry = 'src/main.tsx';
        files[entry] =
            `import { initializeColorScheme } from '${alias ?? './theme/color-scheme'}';\n` +
            files[entry].replace(
                /(?=createRoot\(container\))/,
                'initializeColorScheme();\n'
            );
    }
    if (!externalWorkspace) {
        const zone = themeZone(profile, theme);
        delete zone[SOCLE_THEME_DIR + '/theme.css'];
        delete zone[SOCLE_THEME_DIR + '/theme.css.d.ts'];
        delete zone[SOCLE_THEME_DIR + '/theme.tailwind.css'];
        delete zone[SOCLE_THEME_DIR + '/theme.material.scss'];
        Object.assign(files, zone);
    }
    if (theme.lightLogo !== undefined)
        files[THEME_LOGO_LIGHT] = Buffer.from(theme.lightLogo).toString('utf8');
    if (theme.darkLogo !== undefined)
        files[THEME_LOGO_DARK] = Buffer.from(theme.darkLogo).toString('utf8');
    return theme;
}

export function assertShellThemeColors(
    files,
    theme,
    cssPath,
    declaredColors = {}
) {
    const errors = renderedColorErrors(files, {
        ...declaredColors,
        ...(cssPath ? { [cssPath]: renderThemeCss(theme).literalColors } : {}),
    });
    if (errors.length) throw new Error(errors.join('\n'));
}
