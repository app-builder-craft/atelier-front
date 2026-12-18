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
const BROWSER_TIMEOUT_MS = 5 * 60_000;
const BROWSER_PROFILE = `node_modules/${SIGNATURE.dir}-browser-profile`;

function fail(message) {
    throw new Error(`library runtime proof: ${message}`);
}

export function browserProbeHtml(compiledCss) {
    if (typeof compiledCss !== 'string' || compiledCss.length === 0) {
        fail('aucun CSS compilé à donner au moteur');
    }
    if (/<\/style/i.test(compiledCss)) {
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
function measure() {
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
        tokenResolved: Boolean(html.getPropertyValue(tokens[0] || '--absent').trim()),
        unlayeredBorderWidth: button.borderTopWidth,
        utilityColor: utility.color,
        modes,
    });
}

function measureWhenActive() {
    if (!document.hasFocus()) return;
    window.removeEventListener('focus', measureWhenActive);
    measure();
}

window.addEventListener('load', () => {
    if (document.hasFocus()) measure();
    else window.addEventListener('focus', measureWhenActive);
}, { once: true });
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

// Exécuté par le Node de confiance dans le profil renderer, jamais chargé
// depuis le candidat. Toute donnée du navigateur reste dans ce sous-processus.
async function captureBrowserProbe() {
    const [
        { spawn },
        { readdir, readFile },
        { setTimeout: delay },
        { pathToFileURL },
    ] = await Promise.all([
        import('node:child_process'),
        import('node:fs/promises'),
        import('node:timers/promises'),
        import('node:url'),
    ]);
    const [executable, profile, probePath, resultId, timeout] =
        process.argv.slice(1);
    // Le bac a déjà substitué le chemin natif hôte ou conteneur dans argv.
    const url = pathToFileURL(probePath).href;
    const browser = spawn(
        executable,
        [
            '--headless',
            '--disable-gpu',
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--remote-debugging-pipe',
            `--user-data-dir=${profile}`,
            'about:blank',
        ],
        {
            detached: true,
            stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'],
        }
    );
    let rejectCapture;
    const failed = new Promise((_, reject) => {
        rejectCapture = reject;
    });
    failed.catch(() => undefined);
    const failCapture = (message) => rejectCapture(new Error(message));
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    let interrupted = false;
    const interrupt = (signal) => {
        interrupted = true;
        failCapture(`contrôleur navigateur interrompu (${signal})`);
    };
    for (const signal of signals) process.on(signal, interrupt);
    let closing = false;
    let closeId;
    let closeError;
    const exited = new Promise((resolve) => {
        browser.once('exit', (status) => {
            if (!closing) failCapture('navigateur arrêté avant le résultat');
            resolve(status);
        });
    });
    const closed = new Promise((resolve) => browser.once('close', resolve));
    const timer = setTimeout(
        () =>
            failCapture(
                'échéance atteinte avant la fin de la sonde navigateur'
            ),
        Number(timeout)
    );
    browser.on('error', (error) => failCapture(error.message));
    const input = browser.stdio[3];
    const output = browser.stdio[4];
    for (const stream of [input, output]) {
        stream?.on('error', (error) => {
            if (!closing) failCapture(error.message);
        });
    }
    let nextId = 0;
    let sessionId;
    let documentIdentity;
    let mainFrameId;
    let lastMainLoader;
    const pending = new Map();
    let onLoad;
    let remainder = '';
    const send = (method, params, session) => {
        const id = ++nextId;
        const response = new Promise((resolve) => pending.set(id, resolve));
        input.write(
            JSON.stringify({ id, method, params, sessionId: session }) + '\0'
        );
        return Promise.race([response, failed]).then((message) => {
            if (message.error)
                throw new Error(`${method} : ${message.error.message}`);
            if (message.sessionId !== session)
                throw new Error('réponse hors session');
            return message.result;
        });
    };
    // Le dialogue transporte des métadonnées CDP et un seul marqueur de
    // mesures, jamais le HTML ni le CSS. La limite porte sur un message
    // incomplet ou complet, et laisse une marge aux chemins et événements CDP.
    const maxFrameBytes = 1024 * 1024;
    output?.setEncoding('utf8').on('data', (chunk) => {
        const frames = chunk.split('\0');
        frames[0] = remainder + frames[0];
        remainder = frames.pop();
        for (const frame of [...frames, remainder]) {
            if (Buffer.byteLength(frame, 'utf8') > maxFrameBytes) {
                failCapture('message navigateur trop volumineux');
                remainder = '';
                return;
            }
        }
        for (const frame of frames) {
            try {
                const message = JSON.parse(frame);
                const settle = pending.get(message.id);
                if (message.id === closeId && closing) {
                    closeError ??= message.error;
                } else if (settle) {
                    pending.delete(message.id);
                    settle(message);
                } else if (
                    sessionId &&
                    ((message.sessionId === sessionId &&
                        message.method === 'Inspector.targetCrashed') ||
                        (message.method === 'Target.detachedFromTarget' &&
                            message.params?.sessionId === sessionId))
                ) {
                    if (!closing) failCapture('cible navigateur perdue');
                } else if (
                    documentIdentity &&
                    message.sessionId === sessionId &&
                    ((message.method === 'Page.frameNavigated' &&
                        message.params.frame.id === documentIdentity.frameId &&
                        message.params.frame.loaderId !==
                            documentIdentity.loaderId) ||
                        (message.method === 'Page.frameDetached' &&
                            message.params.frameId ===
                                documentIdentity.frameId))
                ) {
                    if (!closing) failCapture('document de la sonde remplacé');
                } else if (
                    message.sessionId === sessionId &&
                    message.method === 'Page.lifecycleEvent' &&
                    message.params.name === 'load' &&
                    message.params.frameId === mainFrameId
                ) {
                    lastMainLoader = message.params.loaderId;
                    onLoad?.(lastMainLoader);
                }
            } catch (error) {
                failCapture(error.message);
            }
        }
    });
    output?.once('end', () => {
        if (!closing) failCapture('canal navigateur fermé avant le résultat');
    });

    const linuxGroupHasLiveMembers = async (group) => {
        // Le Node du conteneur est PID 1. Un orphelin zombie peut garder
        // son PGID visible au signal 0 alors qu'il n'exécute plus de code.
        for (const pid of await readdir('/proc')) {
            if (!/^\d+$/.test(pid)) continue;
            let stat;
            try {
                stat = await readFile(`/proc/${pid}/stat`, 'utf8');
            } catch (error) {
                if (error.code === 'ENOENT' || error.code === 'ESRCH') continue;
                throw error;
            }
            // Après comm (qui peut inclure des espaces ou des parenthèses) :
            // état, PID parent, groupe de processus.
            const identity = /^([A-Za-z]) \d+ (\d+) /.exec(
                stat.slice(stat.lastIndexOf(')') + 2)
            );
            if (!identity) throw new Error('état de processus illisible');
            const [, state, pgid] = identity;
            if (Number(pgid) === group && !['Z', 'X', 'x'].includes(state))
                return true;
        }
        return false;
    };
    const cleanBrowserGroup = async () => {
        const group = browser.pid;
        if (!group) return;
        const signalGroup = (signal) => {
            try {
                process.kill(-group, signal);
                return true;
            } catch (error) {
                if (error.code === 'ESRCH') return false;
                // Darwin retourne aussi EPERM pour un groupe de seuls
                // zombies. Attendre ESRCH sans interpréter EPERM comme un succès.
                if (process.platform === 'darwin' && error.code === 'EPERM')
                    return true;
                throw error;
            }
        };
        // Le contrôleur a créé ce groupe avec detached:true. La garde
        // de nettoyage est plus courte que la marge de 5 s du lanceur.
        const deadline = performance.now() + 3_000;
        if (!signalGroup('SIGKILL')) return;
        do {
            if (!signalGroup(0)) return;
            if (
                process.platform === 'linux' &&
                !(await linuxGroupHasLiveMembers(group))
            )
                return;
            await delay(20);
        } while (performance.now() < deadline);
        throw new Error(
            'état final du groupe navigateur impossible à confirmer'
        );
    };
    let groupCleanup;
    const releaseBrowserGroup = () => (groupCleanup ??= cleanBrowserGroup());
    let marker;

    try {
        const validId = (id) => typeof id === 'string' && id.trim() !== '';
        const { targetId } = await send('Target.createTarget', {
            url: 'about:blank',
        });
        if (!validId(targetId))
            throw new Error('identifiant de cible absent ou invalide');
        ({ sessionId } = await send('Target.attachToTarget', {
            targetId,
            flatten: true,
        }));
        if (!validId(sessionId))
            throw new Error('identifiant de session absent ou invalide');
        const page = (method, params) => send(method, params, sessionId);
        await page('Inspector.enable');
        await page('Page.enable');
        mainFrameId = (await page('Page.getFrameTree')).frameTree.frame.id;
        if (!validId(mainFrameId))
            throw new Error('identifiant de frame absent ou invalide');
        await page('Page.setLifecycleEventsEnabled', { enabled: true });
        const { frameId, loaderId, errorText } = await page('Page.navigate', {
            url,
        });
        if (frameId !== mainFrameId || !validId(loaderId) || errorText)
            throw new Error(errorText || 'chargement sans document');
        documentIdentity = { frameId, loaderId };
        // Un seul état pour la frame principale suffit même si son load
        // précède la réponse à navigate. Les sous-documents sont ignorés.
        if (lastMainLoader !== loaderId) {
            await Promise.race([
                new Promise((resolve) => {
                    onLoad = (loaded) => {
                        if (loaded === loaderId) resolve();
                    };
                }),
                failed,
            ]);
            onLoad = undefined;
        }
        const checkDocument = async () => {
            const { frame } = (await page('Page.getFrameTree')).frameTree;
            if (
                frame.id !== frameId ||
                frame.loaderId !== loaderId ||
                frame.url !== url
            ) {
                throw new Error('document de la sonde remplacé');
            }
        };
        await checkDocument();
        const { executionContextId } = await page('Page.createIsolatedWorld', {
            frameId,
            worldName: 'library-runtime-probe',
        });
        if (
            !Number.isSafeInteger(executionContextId) ||
            executionContextId < 1
        ) {
            throw new Error('identifiant de contexte isolé absent ou invalide');
        }
        const result = await page('Runtime.evaluate', {
            contextId: executionContextId,
            expression: `new Promise((resolve, reject) => {
                if (location.href !== ${JSON.stringify(url)}) {
                    reject(new Error('document de la sonde remplacé'));
                    return;
                }
                const node = document.getElementById(${JSON.stringify(resultId)});
                if (!node || node.tagName !== 'PRE') {
                    reject(new Error('marqueur de la sonde absent'));
                    return;
                }
                const observer = new MutationObserver(read);
                function read() {
                    if (!node.isConnected) {
                        observer.disconnect();
                        reject(new Error('marqueur de la sonde retiré'));
                    } else if (node.textContent.trim()) {
                        observer.disconnect();
                        resolve(node.outerHTML);
                    }
                }
                observer.observe(document.documentElement, {
                    childList: true, characterData: true, subtree: true,
                });
                read();
            })`,
            awaitPromise: true,
            returnByValue: true,
        });
        if (
            result.exceptionDetails ||
            typeof result.result?.value !== 'string'
        ) {
            throw new Error(
                result.exceptionDetails?.exception?.description ||
                    'résultat de sonde navigateur absent'
            );
        }
        await checkDocument();
        closing = true;
        closeId = ++nextId;
        input.write(
            JSON.stringify({ id: closeId, method: 'Browser.close' }) + '\0'
        );
        const status = await Promise.race([exited, failed]);
        // Un descendant peut encore détenir les FD de dialogue après la
        // sortie du chef. Libérer le groupe avant d'attendre la fin du flux.
        await releaseBrowserGroup();
        await Promise.race([closed, failed]);
        // Chromium peut normalement sortir sans envoyer d'accusé.
        if (closeError)
            throw new Error(`Browser.close : ${closeError.message}`);
        if (status !== 0) throw new Error('fermeture du navigateur en échec');
        marker = result.result.value;
    } finally {
        clearTimeout(timer);
        input?.destroy();
        output?.destroy();
        try {
            await releaseBrowserGroup();
            await closed;
        } finally {
            browser.unref();
            for (const signal of signals)
                process.removeListener(signal, interrupt);
        }
    }
    if (interrupted) throw new Error('contrôleur navigateur interrompu');
    process.stdout.write(marker);
}

export function browserProbeCommand(executable, profile, probePath) {
    return [
        '--input-type=module',
        '-e',
        `await (${captureBrowserProbe.toString()})();`,
        '--',
        executable,
        profile,
        probePath,
        RESULT_ID,
        // Réserver au nettoyage le temps avant l'échéance externe du bac.
        String(BROWSER_TIMEOUT_MS - 5_000),
    ];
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
            hostExecutable: process.execPath,
            containerExecutable: '/usr/bin/node',
            readOnlyPaths: [context.browserRoot],
            renderer: true,
            argv: browserProbeCommand(
                `{{readonly:0}}/${relative(context.browserRoot, context.browserExecutable)}`,
                `{{candidate}}/${BROWSER_PROFILE}`,
                `{{candidate}}/${relative(context.workspace, probe)}`
            ),
            policy: context.policy,
            timeoutMs: BROWSER_TIMEOUT_MS,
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
