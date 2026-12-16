import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import {
    cssFiles,
    nxBuild,
    projectOutputPath,
    removeTree,
    safePath,
} from './support.mjs';
import {
    escapeRegExp,
    SIGNATURE,
    signatureName,
} from '../../generator-platform/core/atelier-signature.mjs';

const BROWSER_PROBE = `${signatureName('coexistence-probe')}.html`;
const SOURCE_PROBE = `${signatureName('coexistence-source-probe')}.html`;
// Identifiant du résultat de la sonde, nommé par la signature de l'atelier.
const RESULT_ID = signatureName('result');
const RESULT_PATTERN = new RegExp(
    `<pre id="${escapeRegExp(RESULT_ID)}">([^<]*)<\\/pre>`
);
const BROWSER_PROFILE = `node_modules/${SIGNATURE.dir}-browser-profile`;

function fail(message) {
    throw new Error(`library runtime proof: ${message}`);
}

export function browserProbeHtml(compiledCss) {
    if (typeof compiledCss !== 'string' || compiledCss.length === 0) {
        fail('aucun CSS compilé à donner au moteur');
    }
    if (compiledCss.includes('</style')) {
        fail('CSS compilé contenant une fermeture de balise style');
    }
    return `<!doctype html><html><head><style>${compiledCss}</style><style>
#unlayered { border-width: 7px; border-style: solid }
</style></head><body>
<button id="unlayered" class="mat-mdc-button">M</button>
<button id="shell-focus">Focus</button>
<div id="utility" class="text-[#123456]">T</div>
<div id="theme-utility" class="text-primary">T</div>
<div class="mat-mdc-snack-bar-container" id="snack">M</div>
<pre id="${RESULT_ID}"></pre>
<script>
// En mode --dump-dom, le script inline peut précéder l’activation du document.
window.addEventListener('load', () => {
    const html = getComputedStyle(document.documentElement);
    const button = getComputedStyle(document.getElementById('unlayered'));
    const utility = getComputedStyle(document.getElementById('utility'));
    const tokens = Array.from(document.styleSheets)
        .flatMap((sheet) => { try { return Array.from(sheet.cssRules); } catch { return []; } })
        .flatMap((rule) => (rule.style ? Array.from(rule.style) : []))
        .filter((property) => property.startsWith('--mat-'));
    const root = document.documentElement;
    const focus = document.getElementById('shell-focus');
    const snack = document.getElementById('snack');
    const resolve = (element, property) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(' + property + ')';
        element.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
    };
    focus.focus({ focusVisible: true });
    const modes = Object.fromEntries(['light', 'dark'].map((mode) => {
        root.style.colorScheme = mode;
        const style = getComputedStyle(focus);
        return [mode, {
            primary: resolve(root, '--socle-color-primary'),
            material: resolve(root, '--mat-sys-primary'),
            tailwind: getComputedStyle(document.getElementById('theme-utility')).color,
            focus: resolve(root, '--socle-color-focus'),
            inverse: resolve(root, '--socle-color-inverse-primary'),
            materialFocus: resolve(root, '--mat-focus-indicator-border-color'),
            snackFocus: resolve(snack, '--mat-focus-indicator-border-color'),
            matches: focus.matches(':focus-visible'),
            outlineColor: style.outlineColor,
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
            outlineOffset: style.outlineOffset,
        }];
    }));
    document.getElementById('${RESULT_ID}').textContent = JSON.stringify({
        tokenCount: new Set(tokens).size,
        tokenResolved: html.getPropertyValue(tokens[0] || '--absent').trim(),
        unlayeredBorderWidth: button.borderTopWidth,
        utilityColor: utility.color,
        modes,
    });
});
</script></body></html>`;
}

export function assertBrowserCoexistence(raw) {
    const match = RESULT_PATTERN.exec(raw);
    if (!match || !match[1].trim()) {
        fail('la sonde navigateur n’a produit aucun résultat exploitable');
    }
    let observed;
    try {
        observed = JSON.parse(match[1]);
    } catch {
        fail('résultat de sonde navigateur illisible');
    }
    if (!Number.isInteger(observed.tokenCount) || observed.tokenCount === 0) {
        fail('aucun jeton --mat-* dans le CSS chargé par le moteur');
    }
    if (!observed.tokenResolved) {
        fail('le moteur ne résout aucun jeton --mat-* sur <html>');
    }
    if (observed.unlayeredBorderWidth !== '7px') {
        fail(
            `le preflight Tailwind écrase une règle hors couche (border-width calculé = ${observed.unlayeredBorderWidth})`
        );
    }
    if (
        !['rgb(18, 52, 86)', '#123456'].includes(
            String(observed.utilityColor).trim()
        )
    ) {
        fail(
            `l'utilitaire Tailwind ne s'applique plus (color calculée = ${observed.utilityColor})`
        );
    }
    return observed;
}

export function assertBrowserTheme(modes, { shellFocus = false } = {}) {
    for (const mode of ['light', 'dark']) {
        const item = modes?.[mode];
        if (
            !item?.primary ||
            item.material !== item.primary ||
            item.tailwind !== item.primary
        )
            fail(`couleur primaire Material/Tailwind non résolue en ${mode}`);
        if (
            !item.focus ||
            !item.inverse ||
            item.materialFocus !== item.focus ||
            item.snackFocus !== item.inverse
        )
            fail(
                `indicateur de focus Material ou snack-bar incorrect en ${mode}`
            );
        if (
            shellFocus &&
            (!item.matches ||
                item.outlineStyle !== 'solid' ||
                !(parseFloat(item.outlineWidth) >= 3) ||
                item.outlineOffset !== '2px' ||
                item.outlineColor !== item.focus)
        )
            fail(
                `contour du focus de coque incorrect en ${mode} : ${JSON.stringify(item)}`
            );
    }
    for (const token of ['primary', 'focus', 'inverse'])
        if (modes.light[token] === modes.dark[token])
            fail(`le jeton ${token} ne change pas avec le schéma`);
}

export function proveMaterialTailwindBrowser(context) {
    if (!context.browserExecutable) {
        fail('aucun moteur de rendu approvisionné pour cette acceptance');
    }
    const output = projectOutputPath(context.workspace, context.app);
    if (existsSync(output)) fail('sortie de build préexistante');
    const probe = join(output, BROWSER_PROBE);
    const sourceProbe = safePath(
        context.workspace,
        `apps/${context.app}/src/${SOURCE_PROBE}`
    );
    if (existsSync(sourceProbe)) fail('fixture de coexistence déjà présente');
    writeFileSync(
        sourceProbe,
        '<div class="text-[#123456] text-primary">preuve coexistence</div>\n',
        { flag: 'wx' }
    );
    try {
        nxBuild(context, context.app);
        const compiledCss = cssFiles(output)
            .map((path) => readFileSync(path, 'utf8'))
            .join('\n');
        writeFileSync(probe, browserProbeHtml(compiledCss), { flag: 'wx' });
        const result = context.run({
            backend: context.backend,
            profile: 'execution',
            candidate: context.workspace,
            cache: context.cache,
            home: context.home,
            repository: context.repository,
            hostExecutable: context.browserExecutable,
            containerExecutable: `{{readonly:0}}/${relative(
                context.browserRoot,
                context.browserExecutable
            )}`,
            readOnlyPaths: [context.browserRoot],
            renderer: true,
            argv: [
                '--headless',
                '--disable-gpu',
                '--no-sandbox',
                '--disable-dev-shm-usage',
                `--user-data-dir={{candidate}}/${BROWSER_PROFILE}`,
                '--dump-dom',
                `file://{{candidate}}/${relative(context.workspace, probe)}`,
            ],
            policy: context.policy,
            timeoutMs: 5 * 60_000,
        });
        if (result.status !== 0) {
            fail(
                `moteur de rendu en échec (code ${result.status}) : ${result.stderr.slice(0, 500)}`
            );
        }
        const observed = assertBrowserCoexistence(result.stdout);
        assertBrowserTheme(observed.modes, { shellFocus: context.shellFocus });
        return observed;
    } finally {
        if (existsSync(sourceProbe)) unlinkSync(sourceProbe);
        removeTree(output);
    }
}
