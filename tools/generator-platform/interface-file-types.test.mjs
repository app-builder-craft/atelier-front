import assert from 'node:assert/strict';
import {
    copyFile,
    mkdir,
    readFile,
    rm,
    rmdir,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

import { verifyApplicationTrees } from './core/application-workspace-root.mjs';
import { checkInterfaceFiles } from './core/interface-file-types.mjs';
import { planApplicationUpdate } from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import {
    INTERFACE_PAGES_DIR,
    interfaceRoot,
    socleRoot,
} from './core/socle-names.mjs';
import { appManifestPath } from './renderers/external-product-layout.mjs';
import {
    quietRun,
    updateOptions,
} from './test-support/application-update-fixture.mjs';
import {
    shellFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { nativeEnv, run } from './test-support/native-product.mjs';

const domain = 'observatory';
const map = ['fond.mbtiles', 'Sentinelle D8 sans contenu cartographique.\n'];
const forbidden = [
    map,
    ['image.png', 'png'],
    ['image.svg', '<svg/>'],
    ['unit.test.ts', 'export {};'],
    ['unit.test.tsx', 'export {};'],
    ['eslint-suppressions.json', '{}'],
    ['stylelint-suppressions.json', '{}'],
    ['.stylelintignore', '**'],
    ['local/eslint.config.ts', 'export default [];'],
    ['favoris.scss', '.favoris { display: grid; }\n'],
    ['favoris.sass', '.favoris\n  display: grid\n'],
    ['colors.json', '{}\n'],
    ['routes.geojson', '{"type":"FeatureCollection","features":[]}\n'],
    ['globals.d.ts', 'declare const hidden: string;\n'],
    ['extra.mts', "export const lire = () => fetch('/api/fictive');\n"],
    ['eslint.config.mjs', 'export default [];\n'],
    ['.prive-c7/favoris.css', '.favoris { display: grid; }\n'],
    ['.cache/favoris.css', '.favoris { display: grid; }\n'],
    ['.cache/eslint.config.mjs', 'export default [];\n'],
    ['node_modules/favoris.css', '.favoris { display: grid; }\n'],
    ['dist/favoris.css', '.favoris { display: grid; }\n'],
];

async function create(t, profile, withSession) {
    if (withSession) return sessionApp(t, domain, undefined, profile);
    const fixture = await shellFixture(t, profile);
    const plan = await planExternalApplicationShell(fixture.shell);
    await publishExternalApplicationShell(
        { ...fixture.shell, expectedPlanId: plan.plan_id },
        { run: quietRun }
    );
    return fixture;
}

async function update(product, prefix, manifest) {
    const options = updateOptions(product);
    const plan = await planApplicationUpdate(options);
    const reviewed = { ...options, expectedPlanId: plan.plan_id };
    const [name, content] = map;
    const path = posix.join(prefix, name);
    const before = await readFile(manifest);
    const calls = [];
    const phases = [];
    const file = await put(product.root, path, content);
    try {
        await assert.rejects(
            publishApplicationUpdate(reviewed, {
                run: (...args) => {
                    calls.push(args);
                },
                phase: (phase) => {
                    phases.push(phase);
                },
            }),
            { message: `external application: INTERFACE_FILE_TYPE ${path}` }
        );
        assert.deepEqual(
            calls,
            [],
            'D8 doit précéder le compilateur et le lint'
        );
        assert.deepEqual(
            phases,
            [],
            'aucune phase de publication sur le refus'
        );
        assert.deepEqual(await readFile(manifest), before);
    } finally {
        await rm(file);
    }
    const result = await publishApplicationUpdate(reviewed, { run: quietRun });
    assert.equal(result.replayed, false);
}

async function workspaceCheck(product) {
    // Compléter le module importé, comme dans session-source-boundary.test.mjs.
    const ts = 'node_modules/typescript/lib/typescript.js';
    await mkdir(dirname(join(product.root, ts)), { recursive: true });
    await copyFile(join(TOOLS_ROOT, ts), join(product.root, ts));
    const script = join(
        product.root,
        SIGNATURE_FILES.support,
        'check-workspace.mjs'
    );
    return import(pathToFileURL(script).href);
}

async function checkSocleRoute(product) {
    const { root, shell } = product;
    const app = shell.appName;
    const project = (folder) =>
        readFile(join(root, folder, 'project.json'), 'utf8').then(JSON.parse);
    const base = await project(socleRoot(app));
    const ui = await project(interfaceRoot(app));
    const dependency = { target: 'check-socle', projects: [base.name] };
    assert.ok(
        ui.targets.lint.dependsOn.some(
            (item) =>
                item.target === dependency.target &&
                item.projects?.length === 1 &&
                item.projects[0] === dependency.projects[0]
        )
    );
    assert.deepEqual(ui.targets['lint-styles'].dependsOn, [dependency]);
    assert.equal(
        ui.targets.test,
        undefined,
        'admission .spec sans cible de découverte'
    );
    const script = posix.join(SIGNATURE_FILES.support, 'check-socle.mjs');
    assert.deepEqual(base.targets['check-socle'], {
        executor: 'nx:run-commands',
        options: { command: `node ${script} --app ${app}` },
    });
    return async (reason) => {
        const invoke = () =>
            run(process.execPath, [script, '--app', app], {
                cwd: root,
                env: nativeEnv(root),
                timeout: 20000,
            });
        if (reason) {
            await assert.rejects(
                invoke,
                (error) =>
                    error.code === 1 &&
                    error.stdout === '' &&
                    error.stderr === `Échec du contrat workspace : ${reason}.\n`
            );
        } else {
            const { stdout, stderr } = await invoke();
            assert.equal(stderr, '');
            assert.equal(
                stdout,
                'Workspace : configurations, imports, versions et poids vérifiés.\n' +
                    `Socle ${app} : sources liées à jour.\n`
            );
        }
    };
}

const put = async (root, path, text) => {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text, { flag: 'wx' });
    return target;
};

async function checkFiles(t, product, workspace, manifest, prefix, checkSocle) {
    async function reject(path, message) {
        await assert.rejects(
            workspace.checkWorkspace(),
            (error) =>
                error instanceof workspace.WorkspaceDrift &&
                error.message === message,
            `${path} : ${message}`
        );
        t.diagnostic(path);
    }

    const src = posix.join(interfaceRoot(product.shell.appName), 'src');
    const cases = [
        [
            posix.join(
                prefix,
                manifest.profile === 'angular-pwa' ? 'page.tsx' : 'page.html'
            ),
            '',
        ],
        ...forbidden.map(([name, content]) => [
            posix.join(prefix, name),
            content,
        ]),
        [posix.join(src, 'postcss.config.mjs'), 'export default {};\n'],
    ];
    for (const [path, content] of cases) {
        await t.test(path, async () => {
            const target = await put(product.root, path, content);
            try {
                const message = `INTERFACE_FILE_TYPE ${path}`;
                await reject(path, message);
                if (path === posix.join(prefix, map[0]))
                    await checkSocle(message);
                await assert.rejects(
                    verifyApplicationTrees(product.root, manifest),
                    {
                        message: 'external application: ' + message,
                    }
                );
            } finally {
                await rm(target);
                if (dirname(path) !== prefix && dirname(path) !== src)
                    await rmdir(dirname(target));
            }
            await workspace.checkWorkspace();
        });
    }

    for (const name of [
        'eslint-suppressions.json',
        'stylelint-suppressions.json',
        '.stylelintignore',
    ]) {
        const path = posix.join(interfaceRoot(product.shell.appName), name);
        const target = await put(product.root, path, '{}\n');
        try {
            await reject(path, `Fichier ajouté hors du générateur : ${path}`);
        } finally {
            await rm(target);
        }
        await workspace.checkWorkspace();
    }

    await t.test('lien vers un CSS licite', async () => {
        const path = posix.join(prefix, 'alias.css');
        const target = join(product.root, path);
        await symlink('lieu.css', target);
        try {
            const message = `Lien dans une racine de l’appli : ${path}`;
            await reject(path, message);
            await checkSocle(message);
            // treeInventory refuse le lien avant la table D8. La cause de
            // ce second chemin est actuelle ; le contrat rendu nomme le lien.
            await assert.rejects(
                verifyApplicationTrees(product.root, manifest),
                {
                    message: 'external application: symbolic generated entry',
                }
            );
        } finally {
            await rm(target);
        }
        await workspace.checkWorkspace();
    });

    const extras = ['z.mts', 'a.test.ts'].map((name) =>
        posix.join(prefix, name)
    );
    const message = extras
        .map((path) => 'INTERFACE_FILE_TYPE ' + path)
        .sort()
        .join('\n');
    try {
        for (const path of extras) await put(product.root, path, 'export {};');
        await reject(prefix, message);
        await assert.rejects(planApplicationUpdate(updateOptions(product)), {
            message: 'external application: ' + message,
        });
    } finally {
        for (const path of extras)
            await rm(join(product.root, path), { force: true });
    }
    await workspace.checkWorkspace();
    const path = posix.join(src, 'index.ts');
    assert.ok(
        manifest.generated_files.some((file) => file.path === path),
        `carte scellée attendue : ${path}`
    );
    const target = join(product.root, path);
    const original = await readFile(target);
    try {
        await writeFile(target, Buffer.concat([original, Buffer.from('\n')]));
        await reject(
            path,
            `Fichier possédé modifié hors du générateur : ${path}`
        );
    } finally {
        await writeFile(target, original);
    }
    await workspace.checkWorkspace();
    await checkSocle();
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(profile + ' : types des sources et des tests', () => {
        const prefix = 'libs/sonde-interface/src/';
        const names = [
            'page.ts',
            'page.css',
            'unit.spec.ts',
            ...(profile === 'angular-pwa'
                ? ['page.html']
                : ['page.tsx', 'unit.spec.tsx']),
        ];
        checkInterfaceFiles(
            profile,
            prefix,
            names.map((name) => prefix + name),
            assert.fail
        );
        for (const name of [
            'unit.test.tsx',
            'x/.cache/page.ts',
            'x/node_modules/x.ts',
            'x/dist/x.ts',
            'postcss.config.ts',
            'x/file.d.ts',
            'x/a.scss',
        ]) {
            const path = prefix + name;
            assert.throws(
                () => checkInterfaceFiles(profile, prefix, [path], assert.fail),
                { message: 'INTERFACE_FILE_TYPE ' + path }
            );
        }
    });
    for (const withSession of [false, true]) {
        test(`${profile}, ${withSession ? 'avec' : 'sans'} session : arbre C7 après création et mise à jour`, async (t) => {
            const product = await create(t, profile, withSession);
            const workspace = await workspaceCheck(product);
            const app = product.shell.appName;
            const manifestPath = join(product.root, appManifestPath(app));
            const manifest = () =>
                readFile(manifestPath, 'utf8').then(JSON.parse);
            const designPath = join(product.root, product.shell.designPath);
            const designBytes = await readFile(designPath, 'utf8');
            // Le socle compare le premier sous-dossier des pages au contrat.
            // Garder la carte #2131 dans une page effectivement déclarée.
            const [page] = JSON.parse(designBytes).pages;
            const prefix = posix.join(
                interfaceRoot(app),
                INTERFACE_PAGES_DIR,
                page.id,
                'carte'
            );
            const healthy = Object.entries({
                'lieu.css': `.lieu {
    display: grid;
    grid-template-columns: 1fr;
}
`,
                ...(profile === 'angular-pwa'
                    ? {
                          'lieu.html': `<main class="lieu">
    <h1>{{ titre() }}</h1>
    <p>{{ acces() }}</p>
</main>
`,
                          'lieu.ts': `import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
    selector: 'app-lieu',
    templateUrl: './lieu.html',
    styleUrl: './lieu.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LieuComponent {
    readonly titre = input.required<string>();
    readonly acces = input.required<string>();
}
`,
                      }
                    : {
                          'lieu.tsx': `import './lieu.css';

export function Lieu({ titre, acces }: { titre: string; acces: string }) {
    return (
        <main className="lieu">
            <h1>{titre}</h1>
            <p>{acces}</p>
        </main>
    );
}
`,
                      }),
            });
            healthy.push(['lieu.spec.ts', 'export {};\n']);
            if (profile === 'react-spa')
                healthy.push(['lieu.spec.tsx', 'export {};\n']);
            for (const [name, content] of healthy)
                await put(product.root, posix.join(prefix, name), content);
            const before = await manifest();
            assert.equal(before.profile, profile);
            assert.ok(
                !before.generated_files.some((file) =>
                    file.path.startsWith(prefix + '/')
                )
            );
            const checkBefore = await checkSocleRoute(product);
            await workspace.checkWorkspace();
            await t.test(
                'création : fautes isolées et chemins relatifs exacts',
                (step) =>
                    checkFiles(
                        step,
                        product,
                        workspace,
                        before,
                        prefix,
                        checkBefore
                    )
            );
            await writeFile(designPath, designBytes + '\n');
            await update(product, prefix, manifestPath);
            const after = await manifest();
            assert.ok(
                !after.generated_files.some((file) =>
                    file.path.startsWith(prefix + '/')
                )
            );
            assert.notEqual(after.design_ref.sha256, before.design_ref.sha256);
            for (const [name, content] of healthy)
                assert.equal(
                    await readFile(join(product.root, prefix, name), 'utf8'),
                    content
                );
            const checkAfter = await checkSocleRoute(product);
            await workspace.checkWorkspace();
            await t.test(
                'mise à jour : fautes isolées et chemins relatifs exacts',
                (step) =>
                    checkFiles(
                        step,
                        product,
                        workspace,
                        after,
                        prefix,
                        checkAfter
                    )
            );
        });
    }
}
