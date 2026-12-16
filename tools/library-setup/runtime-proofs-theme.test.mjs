import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import {
    assertBrowserCoexistence,
    assertBrowserTheme,
    browserProbeCommand,
    browserProbeHtml,
} from './runtime-oracles/material-tailwind-browser.mjs';

import { signatureName } from '../generator-platform/core/atelier-signature.mjs';

const mode = (name) => ({
    primary: name + '-primary',
    material: name + '-primary',
    tailwind: name + '-primary',
    focus: name + '-focus',
    materialFocus: name + '-focus',
    inverse: name + '-inverse',
    snackFocus: name + '-inverse',
    matches: true,
    outlineColor: name + '-focus',
    outlineStyle: 'solid',
    outlineWidth: '3px',
    outlineOffset: '2px',
});

test('la sonde juge le focus de la coque et la famille inverse dans les deux schémas', () => {
    const modes = { light: mode('light'), dark: mode('dark') };
    assert.doesNotThrow(() => assertBrowserTheme(modes, { shellFocus: true }));
    for (const delta of [
        { snackFocus: modes.dark.focus },
        { matches: false },
        { outlineStyle: 'none' },
        { outlineWidth: '2px' },
        { material: modes.light.material },
    ])
        assert.throws(() =>
            assertBrowserTheme(
                { ...modes, dark: { ...modes.dark, ...delta } },
                { shellFocus: true }
            )
        );
    assert.throws(
        () => assertBrowserTheme({ ...modes, dark: modes.light }),
        /ne change pas/
    );
});

test('la qualification Material juge son propre anneau sans exiger le contour de la coque fraîche', () => {
    const light = { ...mode('light'), matches: false, outlineStyle: 'none' };
    const modes = { light, dark: mode('dark') };
    assert.doesNotThrow(() => assertBrowserTheme(modes));
    assert.throws(
        () => assertBrowserTheme(modes, { shellFocus: true }),
        /contour du focus/
    );
    assert.throws(
        () =>
            assertBrowserTheme({
                ...modes,
                light: { ...light, snackFocus: light.focus },
            }),
        /indicateur de focus/
    );
});

function probeScript(html) {
    const opening = '\n<script>\n';
    const closing = '\n</script></body></html>';
    const openingIndex = html.indexOf(opening);
    const start = openingIndex + opening.length;
    const end = html.length - closing.length;
    assert(
        openingIndex >= 0 &&
            start < end &&
            html.endsWith(closing) &&
            html.indexOf('</script>', start) === end + 1,
        'délimiteurs du script de la sonde invalides'
    );
    return html.slice(start, end);
}

test('la lecture de la sonde refuse les délimiteurs manquants ou prématurés', () => {
    for (const malformed of [
        '<body>\nvoid 0;\n</script></body></html>',
        '<body>\n<script>\nvoid 0;\n</body></html>',
        '<body>\n<script>\nvoid 0;</script>\n</script></body></html>',
    ]) {
        assert.throws(() => probeScript(malformed), /délimiteurs du script/);
    }
});

function runProbe() {
    const html = browserProbeHtml('html { --mat-test: 1; }');
    const [, resultId] = /<pre id="([^"]+)"><\/pre>/.exec(html);
    const script = probeScript(html);
    const window = new EventTarget();
    const result = { textContent: '' };
    const element = {
        append(child) {
            assert(child.style);
        },
        remove() {
            assert(this.style.color);
        },
    };
    const root = { ...element, style: {} };
    let active = false;
    const measuredWhileActive = [];
    const shell = {
        focus() {
            measuredWhileActive.push(active);
        },
        matches: () => active,
    };
    const document = {
        documentElement: root,
        styleSheets: [],
        hasFocus: () => active,
        getElementById(id) {
            if (id === 'shell-focus') return shell;
            if (id === resultId) return result;
            return element;
        },
        createElement: () => ({ ...element, style: {} }),
    };
    runInNewContext(script, {
        document,
        window,
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
    });

    return {
        measuredWhileActive,
        load: () => window.dispatchEvent(new Event('load')),
        focus(isActive) {
            active = isActive;
            window.dispatchEvent(new Event('focus'));
        },
        dump() {
            return html.replace(
                `<pre id="${resultId}"></pre>`,
                `<pre id="${resultId}">${result.textContent}</pre>`
            );
        },
    };
}

test('la sonde générée mesure une seule fois lorsque le document est déjà actif au load', () => {
    const probe = runProbe();
    probe.focus(true);
    assert.deepEqual(probe.measuredWhileActive, []);
    probe.load();
    probe.focus(true);
    probe.load();
    assert.deepEqual(probe.measuredWhileActive, [true]);
});

test('la sonde générée attend le premier focus réel et refuse un dump sans activation', () => {
    const probe = runProbe();
    probe.load();
    probe.focus(false);
    assert.deepEqual(probe.measuredWhileActive, []);
    assert.throws(
        () => assertBrowserCoexistence(probe.dump()),
        /aucun résultat exploitable/
    );
    probe.focus(true);
    probe.focus(true);
    assert.deepEqual(probe.measuredWhileActive, [true]);
});

// Pair local du vrai contrôleur. Il ne lance aucun Chromium et ne passe jamais
// par le candidat. Les événements voyagent sur les descripteurs hérités 3/4.
function browserProbePeer() {
    const fs = require('node:fs');
    const profile = process.argv
        .find((argument) => argument.startsWith('--user-data-dir='))
        .slice('--user-data-dir='.length);
    const { scenario, expectedUrl, marker } = JSON.parse(
        fs.readFileSync(profile)
    );
    const { equal, ok } = require('node:assert/strict');
    const reply = (data) => fs.writeSync(4, JSON.stringify(data) + '\0');
    process.stderr.write(`peer-pid ${process.pid}\n`);
    const main = { id: 'main', loaderId: 'initial', url: 'about:blank' };
    let pending = '';
    let reads = 0;
    let checks = 0;
    const channel = fs.createReadStream(null, { fd: 3, encoding: 'utf8' });
    channel.on('data', (chunk) => {
        const frames = (pending + chunk).split('\0');
        pending = frames.pop();
        for (const frame of frames) {
            const { id, method, params, sessionId } = JSON.parse(frame);
            const result = (value = {}) =>
                reply({ id, sessionId, result: value });
            const load = (frameId) =>
                reply({
                    sessionId,
                    method: 'Page.lifecycleEvent',
                    params: { name: 'load', frameId, loaderId: main.loaderId },
                });
            switch (method) {
                case 'Target.createTarget':
                    result(
                        scenario === 'invalid-target'
                            ? {}
                            : { targetId: 'target' }
                    );
                    break;
                case 'Target.attachToTarget':
                    equal(params.targetId, 'target');
                    result({
                        sessionId:
                            scenario === 'invalid-session' ? 12 : 'session',
                    });
                    break;
                case 'Page.navigate':
                    equal(params.url, expectedUrl);
                    main.url = params.url;
                    main.loaderId = 'document';
                    if (scenario === 'early-load') load(main.id);
                    for (let i = 0; i < 140; i++) load(`child-${i}`);
                    result({ frameId: main.id, loaderId: main.loaderId });
                    if (scenario !== 'early-load') load(main.id);
                    break;
                case 'Page.getFrameTree':
                    checks += 1;
                    result({ frameTree: { frame: main } });
                    break;
                case 'Page.createIsolatedWorld':
                    equal(params.frameId, main.id);
                    result({
                        executionContextId:
                            scenario === 'missing-context'
                                ? undefined
                                : scenario === 'invalid-context'
                                  ? '1'
                                  : 1,
                    });
                    break;
                case 'Runtime.evaluate':
                    reads += 1;
                    equal(params.contextId, 1);
                    equal(params.awaitPromise, true);
                    ok(params.expression.includes(JSON.stringify(expectedUrl)));
                    process.stderr.write('peer-evaluate\n');
                    if (scenario === 'detach') {
                        reply({
                            method: 'Target.detachedFromTarget',
                            params: { sessionId },
                        });
                    } else if (scenario === 'closed') {
                        fs.closeSync(4);
                        process.exit(0);
                    } else if (scenario === 'oversize') {
                        // En UTF-8, ce fragment fait déjà 1 Mio + 2 octets.
                        // Le pair reste vivant et ne termine jamais le message.
                        const excess = Buffer.from('é'.repeat(512 * 1024 + 1));
                        channel.on('error', () => process.exit(0));
                        const output = fs.createWriteStream(null, { fd: 4 });
                        output.on('error', () => process.exit(0));
                        output.write(excess);
                    } else if (scenario === 'late-load') {
                        const response = JSON.stringify({
                            id,
                            sessionId,
                            result: { result: { value: marker } },
                        });
                        // Les espaces JSON sont du transport, indépendants du résultat.
                        fs.createWriteStream(null, { fd: 4 }).write(
                            response.padEnd(1024 * 1024) + '\0'
                        );
                    } else if (
                        [
                            'early-load',
                            'close-error',
                            'descendant',
                            'cleanup-error',
                        ].includes(scenario)
                    ) {
                        result({ result: { value: marker } });
                    }
                    break;
                case 'Browser.close':
                    equal(checks, 3);
                    equal(reads, 1);
                    if (scenario === 'close-error') {
                        reply({
                            id,
                            error: { code: -32000, message: 'refus explicite' },
                        });
                    } else if (scenario === 'late-load') {
                        result();
                    } else if (scenario === 'descendant') {
                        const { spawn } = require('node:child_process');
                        const descendant = spawn(
                            process.execPath,
                            [
                                '-e',
                                `
                            setTimeout(() => process.exit(0), 12_000);
                            console.log('actif');
                        `,
                            ],
                            // Garder délibérément les FD de dialogue ouverts après la sortie du pair.
                            { stdio: ['ignore', 'pipe', 'ignore', 3, 4] }
                        );
                        channel.destroy();
                        descendant.stdout.once('data', (data) => {
                            equal(String(data).trim(), 'actif');
                            process.kill(descendant.pid, 0);
                            descendant.unref();
                            descendant.stdout.destroy();
                            fs.writeSync(
                                2,
                                `descendant-actif ${descendant.pid}\n`
                            );
                            process.exit(0);
                        });
                        return;
                    }
                    process.exit(0);
                    break;
                default:
                    result();
            }
        }
    });
}

test('le vrai contrôleur échange avec un pair CDP local et termine ses processus', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'focus controller '));
    t.after(() => rm(root, { recursive: true, force: true }));
    const script = join(root, 'peer.cjs');
    const peer = join(root, 'chromium');
    const shellQuote = (arg) => "'" + arg.replaceAll("'", "'\\''") + "'";
    await writeFile(script, `(${browserProbePeer.toString()})();\n`);
    await writeFile(
        peer,
        `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(script)} "$@"\n`,
        { mode: 0o700 }
    );
    const probe = join(root, 'focus # à 100%.html');
    const expectedUrl = pathToFileURL(probe).href;
    assert.match(expectedUrl, /focus%20%23%20%C3%A0%20100%25\.html$/);
    const marker = `<pre id="${signatureName('result')}">{"evidence":true}</pre>`;
    const scenarios = [
        ['early-load', null],
        ['late-load', null],
        ['detach', /cible navigateur perdue/],
        ['closed', /canal navigateur fermé|navigateur arrêté/],
        ['expiry', /échéance atteinte/],
        ['interrupt', /contrôleur navigateur interrompu \(SIGTERM\)/],
        ['oversize', /message navigateur trop volumineux/],
        ['invalid-target', /identifiant de cible absent ou invalide/],
        ['invalid-session', /identifiant de session absent ou invalide/],
        ['missing-context', /identifiant de contexte isolé absent ou invalide/],
        ['invalid-context', /identifiant de contexte isolé absent ou invalide/],
        ['close-error', /Browser.close : refus explicite/],
        ['descendant', null],
        ['cleanup-error', /refus simulé du signal de groupe/],
    ];
    for (const [scenario, diagnostic] of scenarios) {
        await t.test(scenario, { timeout: 7_000 }, async (subtest) => {
            const profile = join(root, scenario + '.json');
            await writeFile(
                profile,
                JSON.stringify({ scenario, expectedUrl, marker })
            );
            const argv = browserProbeCommand(peer, profile, probe);
            argv[argv.length - 1] = scenario === 'expiry' ? '1200' : '4000';
            if (scenario === 'cleanup-error') {
                argv[2] = `
                    const realKill = process.kill;
                    process.kill = (pid, signal) => {
                        if (pid < 0) throw new Error('refus simulé du signal de groupe');
                        return realKill(pid, signal);
                    };
                    ${argv[2]}
                `;
            }
            const controller = spawn(process.execPath, argv, {
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            const closed = once(controller, 'close');
            let pid;
            let stdout = '';
            let stderr = '';
            let signalled = false;
            subtest.after(() => {
                if (
                    controller.exitCode === null &&
                    controller.signalCode === null
                )
                    controller.kill('SIGKILL');
                if (pid) {
                    try {
                        process.kill(-pid, 'SIGKILL');
                    } catch (error) {
                        if (error.code !== 'ESRCH') throw error;
                    }
                }
            });
            controller.stdout.setEncoding('utf8').on('data', (chunk) => {
                stdout += chunk;
            });
            controller.stderr.setEncoding('utf8').on('data', (chunk) => {
                stderr += chunk;
                const started = /peer-pid (\d+)\n/.exec(stderr);
                if (!pid && started) pid = Number(started[1]);
                if (
                    scenario === 'interrupt' &&
                    !signalled &&
                    stderr.includes('peer-evaluate\n')
                ) {
                    signalled = true;
                    controller.kill('SIGTERM');
                }
            });
            const [code, signal] = await closed;
            assert.ok(pid, stderr);
            assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
            pid = undefined;
            assert.equal(signal, null);
            if (scenario === 'descendant') {
                const child = /descendant-actif (\d+)\n/.exec(stderr);
                assert.ok(child, stderr);
                if (process.platform === 'linux') {
                    const stat = await readFile(
                        `/proc/${child[1]}/stat`,
                        'utf8'
                    ).catch((error) => {
                        if (error.code === 'ENOENT' || error.code === 'ESRCH')
                            return '';
                        throw error;
                    });
                    if (stat)
                        assert.match(
                            stat.slice(stat.lastIndexOf(')') + 2),
                            /^[ZXx] /
                        );
                } else {
                    assert.throws(() => process.kill(Number(child[1]), 0), {
                        code: 'ESRCH',
                    });
                }
            }
            if (
                [
                    'invalid-target',
                    'invalid-session',
                    'missing-context',
                    'invalid-context',
                ].includes(scenario)
            ) {
                assert.doesNotMatch(stderr, /peer-evaluate/);
            }
            if (diagnostic) {
                assert.equal(code, 1, stderr);
                assert.equal(stdout, '');
                assert.match(stderr, diagnostic);
            } else {
                assert.equal(code, 0, stderr);
                assert.equal(stdout, marker);
            }
        });
    }
});
