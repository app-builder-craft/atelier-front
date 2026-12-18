import assert from 'node:assert/strict';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import {
    measureAngular,
    measureVite,
    checkPage,
} from '../generator-platform/proof-support/client-bundle-proof.mjs';
import { viteEvidencePlugin } from '../generator-platform/renderers/client-bundle-config.mjs';
import {
    interfaceRoot,
    socleRoot,
} from '../generator-platform/core/socle-names.mjs';
import {
    confinedNode,
    targetArguments,
    record,
} from '../generator-platform/proof-support/external-application-runtime.mjs';

export async function qualifyBundles(
    session,
    plan,
    profile,
    report,
    id,
    mark = () => undefined
) {
    const app = plan.app_name;
    const root = plan.root;
    const read = (path) => readFile(join(root, path), 'utf8');
    const native = (target, project = app, flags = []) => {
        mark(
            {
                lint: 'BUNDLE_LINT',
                typecheck: 'BUNDLE_TYPECHECK',
                test: 'BUNDLE_TEST',
                'build:production': 'BUNDLE_BUILD',
            }[target] ?? 'BUNDLE_COMPILE'
        );
        const start = performance.now();
        const args = [...targetArguments(plan, target, project), ...flags];
        record(
            session,
            project + '/' + target,
            confinedNode(session, root, args, { timeoutMs: 600000 })
        );
        return Math.round(performance.now() - start);
    };
    const angular = profile === 'angular-pwa';
    const config = 'apps/' + app + '/vite.config.mts';
    const page = Object.keys({ ...plan.files, ...plan.seeds }).find(
        (path) =>
            path.startsWith(interfaceRoot(app) + '/src/pages/') &&
            /page(?:\.component)?\.tsx?$/.test(path)
    );
    assert.ok(page, 'PUBLIC_PAGE');
    const op = report.operations.find(
        (row) => row.contract_id === id && row.status === 'rendered'
    );
    assert.ok(
        op?.module &&
            /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(
                op.module
            ),
        'PUBLIC_MODULE'
    );
    const initial = await read(page);
    const vite = angular ? null : await read(config);
    const targets = JSON.parse(
        await read('apps/' + app + '/project.json')
    ).targets;
    const ui = JSON.parse(await read(interfaceRoot(app) + '/project.json'));
    const socle = JSON.parse(await read(socleRoot(app) + '/project.json'));
    // Pour React, typecheck et test sont inférés. Contrôler le graphe
    // effectif en plus des déclarations de chaque project.json.
    mark('BUNDLE_GRAPH');
    const [nx] = targetArguments(plan, 'lint');
    for (const project of [ui, socle]) {
        const result = record(
            session,
            project.name + '/targets',
            confinedNode(session, root, [
                nx,
                'show',
                'project',
                project.name,
                '--json',
            ])
        );
        const graph = JSON.parse(result.stdout);
        assert.equal(graph.name, project.name);
        assert.ok(graph.targets.typecheck && graph.targets.lint);
        if (project === socle) assert.ok(graph.targets.test);
        project.targets = graph.targets;
    }
    const times = {};
    const sizes = [];
    try {
        const probe =
            "import * as measuredClient from '@socle-client/" +
            app +
            '/' +
            op.module +
            "';\ndocument.documentElement.dataset['exports'] = Object.keys(measuredClient).join(',');\n";
        await writeFile(join(root, page), probe + initial);
        for (const project of [ui, socle, { name: app, targets }]) {
            assert.ok(project.targets.lint);
            times[project.name + '/lint'] = native('lint', project.name);
            if (project.targets.typecheck)
                times[project.name + '/typecheck'] = native(
                    'typecheck',
                    project.name
                );
        }
        assert.ok(socle.targets.test && targets.build);
        times.test = native('test', socle.name);
        times.build = native('build:production');
        if (!angular) {
            assert.ok(ui.targets.typecheck);
            const measured = vite
                .replace('plugins: [', 'plugins: [' + viteEvidencePlugin + ',')
                .replace('build: {', 'build: {manifest:true,');
            assert.ok(
                measured.includes(viteEvidencePlugin) &&
                    measured.includes('manifest:true')
            );
            await writeFile(join(root, config), measured);
        }
        const bundles = angular
            ? ['bundle']
            : targets.build.dependsOn.filter((t) => t.startsWith('bundle-'));
        assert.ok(bundles.length);
        for (const name of bundles) {
            assert.ok(targets[name]);
            times[name] = native(
                name + ':production',
                app,
                angular ? ['--stats-json'] : []
            );
            mark('BUNDLE_INSPECT');
            const dist = join(root, 'dist/apps', app);
            const names = await readdir(dist, { recursive: true });
            let result;
            if (angular) {
                const stats = JSON.parse(
                    await readFile(
                        join(
                            dist,
                            names.find((path) => path.endsWith('stats.json'))
                        )
                    )
                );
                const entries = Object.keys(stats.outputs).filter(
                    (p) =>
                        /(^|\/)(main|polyfills|styles)(-|\.)/.test(p) &&
                        /\.(js|css)$/.test(p)
                );
                assert.ok(entries.length);
                result = measureAngular(stats, entries);
            } else {
                const manifests = names.filter((p) =>
                    p.endsWith('.vite/manifest.json')
                );
                assert.equal(manifests.length, 1);
                result = await measureVite(
                    dirname(dirname(join(dist, manifests[0])))
                );
            }
            const pages = [...result.deferred].filter(
                ([, chunk]) => chunk.modules.length
            );
            assert.equal(pages.length, 1);
            mark('BUNDLE_PAGE');
            checkPage(result, pages[0][0], op.module.split('/')[0]);
            sizes.push({
                target: name,
                initial_bytes: result.initial.size,
                page_bytes: pages[0][1].size,
            });
        }
        return { times, sizes };
    } finally {
        await writeFile(join(root, page), initial);
        if (!angular) await writeFile(join(root, config), vite);
    }
}
