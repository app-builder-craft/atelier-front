// Banc B installé. Les deux langues sont celles de message-catalog-fixture.
// Un graphe n'est pas un journal. Contrôler les deux, hors cache.
import assert from 'node:assert/strict';
import {
    mkdir,
    mkdtemp,
    readFile,
    rm,
    rmdir,
    unlink,
    writeFile,
} from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { runNativeControls } from '../core/application-workspace.mjs';
import {
    assertPhysicalPath,
    readProductFile,
} from '../core/external-application-paths.mjs';
import {
    coqueRoot,
    interfaceRoot,
    interfaceLibraryName,
    socleLibraryName,
} from '../core/socle-names.mjs';
import {
    confinedNode,
    record,
    targetArguments,
} from './external-application-runtime.mjs';
import { appOutputPath, outputLocales } from './output-paths.mjs';

const locales = ['en', 'fr'];

function expectations(plan) {
    const app = plan.app_name;
    const angular = plan.profile === 'angular-pwa';
    assert.ok(angular || plan.profile === 'react-spa');
    const ui = interfaceLibraryName(app);
    const base = socleLibraryName(app);
    const lint = ui + ':lint';
    const guard = base + ':check-socle';
    const source = ui + ':lint-styles';
    const compiled = ui + ':check-interface-styles';
    const build = app + ':build:production';
    const project = JSON.parse(plan.files[coqueRoot(app) + '/project.json']);
    const bundles = angular
        ? ['bundle']
        : locales.map((locale) => 'bundle-' + locale);
    if (angular) {
        assert.equal(project.i18n.sourceLocale, 'fr');
        assert.deepEqual(Object.keys(project.i18n.locales), ['en']);
        assert.equal(project.targets.bundle.options.localize, true);
        assert.equal(
            project.targets.bundle.configurations.production.localize ?? true,
            true
        );
    } else {
        for (const locale of locales)
            assert.equal(
                project.targets['bundle-' + locale].options.env.VITE_LOCALE,
                locale
            );
    }
    const edges = [
        [guard, source],
        [source, compiled],
        [compiled, lint],
        [source, lint],
        [guard, lint],
        ...(angular ? [[base + ':check-messages', lint]] : []),
    ];
    return {
        ui,
        lint,
        guard,
        source,
        compiled,
        build,
        edges,
        lints: [app, base, ui].map((name) => name + ':lint'),
        bundles: bundles.map((name) => app + ':' + name + ':production'),
    };
}

function assertEdges(tasks, edges) {
    for (const [before, after] of edges) {
        assert.ok(tasks.tasks[before], before);
        assert.ok(tasks.tasks[after], after);
        assert.ok(
            tasks.dependencies[after].some(({ id }) => id === before),
            before + ' → ' + after
        );
    }
}

function task(events, id, status = 'success') {
    const matches = events.filter((event) => event.name === id);
    assert.equal(matches.length, 1, id);
    const [entry] = matches;
    assert.equal(entry.args.status, status, id);
    assert.ok(Number.isSafeInteger(entry.ts) && entry.ts > 0, id);
    assert.ok(Number.isSafeInteger(entry.dur) && entry.dur >= 0, id);
    return entry;
}

function assertTimes(events, edges) {
    for (const [before, after] of edges) {
        const first = task(events, before);
        const last = task(events, after);
        assert.ok(first.ts + first.dur <= last.ts, before + ' → ' + after);
    }
}

// Une demande de construction suffit à invalider l'ordre, même sans
// démarrage de Nx. Le banc installé reste seul juge du refus Stylelint.
export async function observeBeforeBuild(
    plan,
    marker,
    controls,
    request,
    onLint
) {
    const { build, lints, lint } = expectations(plan);
    const stop = new Error('C5_STOP');
    const seen = [];
    async function dispatch(command, args, cwd) {
        assert.equal(command, process.execPath);
        assert.equal(cwd, plan.root);
        const id = args[2];
        request(id);
        if (id === build) {
            await writeFile(marker, id, { flag: 'wx' });
            assert.deepEqual(args, targetArguments(plan, 'build:production'));
            throw stop;
        }
        assert.equal(id, lints[seen.length]);
        assert.ok(lints.includes(id), id);
        assert.deepEqual(args, targetArguments(plan, 'lint', id.split(':')[0]));
        seen.push(id);
        await onLint(args);
        if (id === lint) throw stop;
    }
    await assert.rejects(
        controls(plan, plan.files, dispatch, () => undefined),
        (error) => error === stop
    );
    const requested = await readFile(marker, 'utf8').catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
    });
    assert.equal(requested, null, 'C5_BUILD_BEFORE_LINT');
    assert.deepEqual(seen, lints);
}

export async function qualifyStyleOrder(session, product, plan, recover, run) {
    assert.equal(plan.root, product);
    const { profile, app_name: app } = plan;
    const { ui, lint, guard, source, compiled, build, edges, lints, bundles } =
        expectations(plan);
    const label = 'C5/' + profile + '/' + app + '/';
    const graph = async (target, project) => {
        const args = targetArguments(plan, target, project);
        const result = record(
            session,
            label + 'graph/' + args[2],
            await confinedNode(session, product, [...args, '--graph=stdout'])
        );
        const text = stripVTControlCharacters(result.stdout);
        return JSON.parse(text.slice(text.indexOf('{'))).tasks;
    };
    const lintGraph = await graph('lint', ui);
    assertEdges(lintGraph, edges);
    const shellGraph = await graph('lint', app);
    assertEdges(shellGraph, [[guard, app + ':lint']]);
    const buildGraph = await graph('build:production', app);
    const bundleEdges = bundles.map((id) => [id, build]);
    assertEdges(buildGraph, bundleEdges);
    assert.deepEqual(
        buildGraph.dependencies[build]
            .map(({ id }) => id)
            .filter((id) => id.startsWith(app + ':bundle'))
            .sort(),
        bundles
    );
    const tmp = join(product, 'tmp');
    await mkdir(tmp, { recursive: true });
    await assertPhysicalPath(tmp);
    const scratch = await mkdtemp(join(tmp, 'order-'));
    const marker = join(scratch, 'build.requested');
    let index = 0;
    async function profileRun(
        args,
        { negative = false, existing = false } = {}
    ) {
        const call = ++index;
        const directory = join(scratch, String(call));
        await mkdir(directory);
        const preload = join(directory, 'profile.mjs');
        await writeFile(
            preload,
            `
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = import.meta.dirname;
// Les processus Node descendants reçoivent leur propre chemin NX_PROFILE.
if (!process.env.C5_NX_PROFILE_PARENT) {
    writeFileSync(join(dir, 'parent'), String(process.pid), { flag: 'wx' });
    process.env.C5_NX_PROFILE_PARENT = String(process.pid);
}
process.env.NX_PROFILE = join(dir, 'nx-' + process.pid + '.json');
process.env.NODE_OPTIONS = '--import=' + import.meta.url;
`,
            { flag: 'wx' }
        );
        const prefix = ['--import', preload];
        const output = existing
            ? await run(process.execPath, args, product, prefix)
            : record(
                  session,
                  label + call + '/' + args[2],
                  await confinedNode(session, product, [...prefix, ...args]),
                  negative
                      ? {
                            negative: true,
                            diagnostic: /at-rule-disallowed-list/,
                        }
                      : {}
              );
        if (negative) {
            const text = stripVTControlCharacters(
                output.stdout + '\n' + output.stderr
            );
            assert.match(text, /ordre-c5\.css/);
            assert.match(
                text,
                /Conserver les directives de construction dans le support scellé/
            );
        }
        const rootPid = (
            await readProductFile(
                product,
                relative(product, join(directory, 'parent'))
            )
        ).toString();
        assert.match(rootPid, /^[1-9][0-9]*$/);
        const trace = relative(
            product,
            join(directory, 'nx-' + rootPid + '.json')
        );
        const printed = stripVTControlCharacters(output.stdout).split('\n');
        assert.equal(
            printed.filter(
                (line) =>
                    line.startsWith('Performance Profile: ') &&
                    line.endsWith('/' + trace.split(sep).join('/'))
            ).length,
            1,
            'profil Nx du processus principal absent ou répété'
        );
        const events = JSON.parse(await readProductFile(product, trace)).filter(
            (event) => event.ph === 'X'
        );
        assert.ok(events.length > 0, 'profil Nx vide');
        assert.ok(
            events.every((event) => event.pid === Number(rootPid)),
            'profil Nx écrit par un autre processus'
        );
        for (const e of events) {
            assert.ok(/^[\w:-]+$/.test(e.name));
            assert.ok(
                ['success', 'failure', 'skipped'].includes(e.args.status)
            );
            session.lines.push(
                label +
                    index +
                    ' ' +
                    e.name +
                    ' ' +
                    e.args.status +
                    ' ' +
                    e.ts +
                    ' +' +
                    e.dur
            );
        }
        return events;
    }
    async function blocked() {
        await observeBeforeBuild(
            plan,
            marker,
            runNativeControls,
            (id) => session.lines.push(label + 'refus/request/' + id),
            async (args) => {
                const id = args[2];
                const events = await profileRun(args, {
                    negative: id === lint,
                });
                if (id !== lint) {
                    task(events, id);
                    return;
                }
                const first = task(events, guard);
                const last = task(events, source, 'failure');
                assert.ok(first.ts + first.dur <= last.ts);
                assert.ok(
                    !events.some((event) =>
                        [compiled, lint, build, ...bundles].includes(event.name)
                    )
                );
            }
        );
    }

    // Le vrai run de récupération reste propriétaire du build et des tests.
    // Observer quatre commandes qu’il exécutait déjà, sans rejouer le build.
    async function observeRecovery() {
        const seen = [];
        let endOfLint = 0;
        await recover(async (command, args, cwd) => {
            assert.equal(command, process.execPath);
            assert.equal(cwd, product);
            const id = args[2];
            if (id !== build && !lints.includes(id)) {
                assert.deepEqual(seen, [...lints, build]);
                return run(command, args, cwd);
            }
            assert.equal(id, [...lints, build][seen.length]);
            assert.deepEqual(
                args,
                id === build
                    ? targetArguments(plan, 'build:production')
                    : targetArguments(plan, 'lint', id.split(':')[0])
            );
            const events = await profileRun(args, { existing: true });
            const entry = task(events, id);
            if (id === lint) assertTimes(events, edges);
            if (id === app + ':lint') assertTimes(events, [[guard, id]]);
            if (id === build) {
                assertTimes(events, bundleEdges);
                for (const bundle of bundles)
                    assert.ok(endOfLint <= task(events, bundle).ts);
                const output = appOutputPath(product, app, profile);
                assert.deepEqual(await outputLocales(output), locales);
                for (const locale of locales) {
                    const page = await readProductFile(
                        product,
                        relative(product, join(output, locale, 'index.html'))
                    );
                    assert.match(
                        page.toString(),
                        new RegExp(
                            '<html\\b[^>]*\\blang=["\\x27]' +
                                locale +
                                '["\\x27]'
                        )
                    );
                }
            } else {
                assert.ok(endOfLint <= entry.ts);
                endOfLint = entry.ts + entry.dur;
            }
            seen.push(id);
        });
        assert.deepEqual(seen, [...lints, build]);
    }
    try {
        const src = join(product, interfaceRoot(app), 'src');
        await assertPhysicalPath(src);
        const directory = await mkdtemp(join(src, 'c5-'));
        const file = join(directory, 'ordre-c5.css');
        try {
            await writeFile(file, '@plugin "./marque.mjs";\n', { flag: 'wx' });
            try {
                await blocked();
            } finally {
                await unlink(file);
            }
        } finally {
            await rmdir(directory);
        }
        await observeRecovery();
        session.lines.push(label + 'ordre vérifié');
    } finally {
        await rm(scratch, { recursive: true, force: true });
        await session.save();
    }
}
