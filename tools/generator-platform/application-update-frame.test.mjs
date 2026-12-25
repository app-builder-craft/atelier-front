// Interface libre (ADR 0118) : `update-app` pose le modèle du cadre dans une
// application créée avant lui. Oracles écrits ici :
// - tout ou rien : modèle, moteur et coque dans la même transaction ; un arrêt
//   brutal revient à l'état exact d'avant ;
// - un cadre présent n'est jamais touché, même quand le générateur change ;
// - un chemin déjà pris est un refus nommé, jamais un écrasement ;
// - la page de connexion par code remplace l'amorce d'attente seulement ;
// - le plan et le rapport le disent.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
    frameLines,
    planApplicationUpdate,
    publicApplicationUpdatePlan,
} from './core/application-update.mjs';
import { planFrameSeeds } from './core/application-update-frame.mjs';
import {
    publishApplicationUpdate,
    recoverApplicationUpdate,
} from './core/application-update-transaction.mjs';
import {
    inventoryTreeSha,
    sealShellManifest,
} from './core/application-ownership.mjs';
import { readOwnedWorkspace } from './core/application-workspace.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { appManifestPath } from './renderers/external-product-layout.mjs';
import {
    fixtureParent,
    snapshotTree,
} from './test-support/external-application-fixture.mjs';
import {
    APP,
    quietRun,
    recompileContract,
    updateOptions,
    updateProduct,
} from './test-support/application-update-fixture.mjs';

const UI = `libs/${APP}-interface`;
const FRAME = `${UI}/src/cadre`;
const MODEL = ['css', 'html', 'ts'].map(
    (extension) => `${FRAME}/cadre.component.${extension}`
);

// Un produit d'avant l'interface libre : ni moteur, ni modèle, ni carte du
// cadre ; son inventaire et son sceau sont ceux d'une création.
async function beforeFrame(t) {
    const { fixture, request } = await updateProduct(t);
    const { root } = fixture;
    const manifestPath = join(root, appManifestPath(APP));
    const { ownership, ...manifest } = JSON.parse(
        await readFile(manifestPath, 'utf8')
    );
    assert.deepEqual(ownership.publications, []);
    await rm(join(root, FRAME), { recursive: true });
    const files = [];
    for (const { path } of manifest.generated_files) {
        const absolute = join(root, path);
        if (path.startsWith(`libs/${APP}-socle/src/cadre/`)) {
            await rm(dirname(absolute), { recursive: true, force: true });
            continue;
        }
        let content = await readFile(absolute, 'utf8');
        if (path === `${UI}/src/index.ts`)
            content = content.replace(/^export \{ CadreComponent.*\n/, '');
        if (path === `apps/${APP}/src/app/app.ts`)
            content = '// Coque d’avant : elle dessinait l’en-tête.\n';
        await writeFile(absolute, content);
        files.push({
            path,
            bytes: Buffer.byteLength(content),
            sha256: sha256(content),
        });
    }
    const old = {
        ...manifest,
        generated_files: files,
        tree_sha256: inventoryTreeSha(files),
    };
    await writeFile(
        manifestPath,
        `${JSON.stringify(sealShellManifest(old, ownership.workspace_id), null, 2)}\n`
    );
    await readOwnedWorkspace({
        ...updateOptions(fixture),
        command: 'update-app',
    });
    return { fixture, request };
}

test('une application créée avant le cadre reçoit le modèle, en entier, et le rapport le dit', async (t) => {
    const { fixture, request } = await beforeFrame(t);
    const plan = await planApplicationUpdate(updateOptions(fixture));
    const [app] = publicApplicationUpdatePlan(plan).apps;
    assert.equal(app.interface_frame, 'added');
    assert.deepEqual(app.interface_seeds, MODEL);
    assert.deepEqual(app.interface_seeds_replaced, []);
    const before = await snapshotTree(fixture.root);
    const result = await publishApplicationUpdate(
        updateOptions(fixture, { expectedPlanId: plan.plan_id }),
        { run: quietRun }
    );
    assert.deepEqual(frameLines(result.plan.apps), [
        `CADRE: MODÈLE POSÉ ${FRAME} ; il appartient maintenant à l’application`,
    ]);
    const after = await snapshotTree(fixture.root);
    const pages = (tree) =>
        Object.entries(tree).filter(([path]) =>
            path.startsWith(`${UI}/src/pages/`)
        );
    assert.deepEqual(pages(after), pages(before), 'pages intactes');
    await assert.rejects(
        planApplicationUpdate(updateOptions(fixture)),
        /update without change/
    );
    // L'application redessine son cadre ; une évolution n'y touche pas.
    const drawn = '<!-- dessin de l’application -->\n<ng-content />\n';
    await writeFile(join(fixture.root, MODEL[1]), drawn);
    await recompileContract(fixture, request);
    const next = await planApplicationUpdate(updateOptions(fixture));
    const [kept] = publicApplicationUpdatePlan(next).apps;
    assert.equal(kept.interface_frame, 'kept');
    assert.deepEqual(kept.interface_seeds, []);
    const again = await publishApplicationUpdate(
        updateOptions(fixture, { expectedPlanId: next.plan_id }),
        { run: quietRun }
    );
    assert.deepEqual(frameLines(again.plan.apps), []);
    assert.equal(await readFile(join(fixture.root, MODEL[1]), 'utf8'), drawn);
    // Le dossier du cadre a disparu, et rien d'autre ne change : il est rendu,
    // jamais « à jour ».
    await rm(join(fixture.root, FRAME), { recursive: true });
    const lost = await planApplicationUpdate(updateOptions(fixture));
    const [bare] = publicApplicationUpdatePlan(lost).apps;
    assert.equal(bare.status, 'updated');
    assert.equal(bare.interface_frame, 'added');
    assert.deepEqual(bare.interface_seeds, MODEL);
    await publishApplicationUpdate(
        updateOptions(fixture, { expectedPlanId: lost.plan_id }),
        { run: quietRun }
    );
    for (const path of MODEL)
        assert.ok((await readFile(join(fixture.root, path))).length, path);
});

test('un chemin du modèle déjà pris arrête tout : rien n’est écrit', async (t) => {
    const { fixture } = await beforeFrame(t);
    await mkdir(join(fixture.root, FRAME), { recursive: true });
    await writeFile(join(fixture.root, MODEL[0]), '/* à l’application */\n');
    const before = await snapshotTree(fixture.root);
    await assert.rejects(
        planApplicationUpdate(updateOptions(fixture)),
        new RegExp(`UPDATE_SEED_PATH_TAKEN ${MODEL[0].replaceAll('.', '\\.')}$`)
    );
    assert.deepEqual(await snapshotTree(fixture.root), before);
});

test('arrêt brutal pendant la pose : reprise à l’état exact d’avant', async (t) => {
    const module = new URL(
        './core/application-update-transaction.mjs',
        import.meta.url
    ).href;
    const { fixture } = await beforeFrame(t);
    const plan = await planApplicationUpdate(updateOptions(fixture));
    const before = await snapshotTree(fixture.root);
    // Chaque reprise rend l'état d'avant : le même produit sert à toutes.
    for (const interrupted of [
        'witnessed',
        `file-written:${MODEL[0]}`,
        `file-swapped:${MODEL[0]}`,
        `file-swapped:${MODEL[2]}`,
        'published',
        'derived',
    ]) {
        const result = spawnSync(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                `import { publishApplicationUpdate } from ${JSON.stringify(module)};
await publishApplicationUpdate(JSON.parse(process.argv[1]), { run() {}, phase(name) { if (name === process.argv[2]) process.kill(process.pid, 'SIGKILL'); } });`,
                JSON.stringify(
                    updateOptions(fixture, { expectedPlanId: plan.plan_id })
                ),
                interrupted,
            ],
            { cwd: fixture.parent, encoding: 'utf8', timeout: 120_000 }
        );
        assert.equal(result.signal, 'SIGKILL', interrupted + result.stderr);
        assert.deepEqual(
            await recoverApplicationUpdate(updateOptions(fixture)),
            { recovered: true, direction: 'back' },
            interrupted
        );
        assert.deepEqual(await snapshotTree(fixture.root), before, interrupted);
    }
});

// Page de connexion par code : la règle seule, sur les deux piles.
const PAGE = 'libs/demo-interface/src/pages/page_0123456789abcdef';
const CASES = {
    angular: {
        engine: 'ts',
        frame: { 'cadre.component.ts': 'cadre' },
        pending: {
            'page.component.html':
                '<section><h1 i18n="Titre@@p.title">Connexion</h1><p>attente</p></section>\n',
            'page.component.ts': 'attente\n',
        },
        model: {
            'page.component.css': 'css',
            'page.component.html': 'html',
            'page.component.ts': 'ts',
        },
    },
    react: {
        engine: 'tsx',
        frame: { 'cadre.tsx': 'cadre' },
        pending: { 'page.tsx': 'attente\n' },
        model: { 'page.css': 'css', 'page.tsx': 'tsx' },
    },
};
const under = (folder, files) =>
    Object.fromEntries(
        Object.entries(files).map(([name, content]) => [
            `${folder}/${name}`,
            content,
        ])
    );

for (const [stack, { engine, frame, pending, model }] of Object.entries(CASES))
    test(`${stack} : la page de connexion par code vient du modèle, sans rien écraser`, async (t) => {
        const root = await fixtureParent(t);
        const cadre = 'libs/demo-interface/src/cadre';
        const run = async (present, owned = []) => {
            await rm(join(root, 'libs'), { recursive: true, force: true });
            for (const [path, content] of Object.entries(present)) {
                await mkdir(dirname(join(root, path)), { recursive: true });
                await writeFile(join(root, path), content);
            }
            return planFrameSeeds({
                productRoot: root,
                appName: 'demo',
                inventory: new Map(
                    owned.map((name) => [
                        `libs/demo-socle/src/cadre/${name}.${engine}`,
                        {},
                    ])
                ),
                seeds: { ...under(cadre, frame), ...under(PAGE, model) },
                pending: under(PAGE, pending),
            });
        };
        const paths = ({ seeds }) => Object.keys(seeds).sort();
        const all = { ...under(cadre, frame), ...under(PAGE, model) };
        // Amorce d'attente, avec le titre du jour de sa pose : remplacée.
        const old = under(PAGE, pending);
        for (const path of Object.keys(old))
            old[path] = old[path].replace('Connexion', 'Entrer');
        const first = await run(old);
        assert.deepEqual(paths(first), Object.keys(all).sort());
        assert.deepEqual(
            first.replaced.map(({ path }) => path).sort(),
            Object.keys(old).sort()
        );
        // Une page écrite par l'application n'est jamais écrasée.
        const [name] = Object.keys(pending);
        const written = { ...old, [`${PAGE}/${name}`]: 'page écrite\n' };
        await assert.rejects(
            run(written),
            /UPDATE_SIGN_IN_PAGE_TAKEN .*page_0123456789abcdef.* ; .*déplacer les fichiers de ce dossier/
        );
        await assert.rejects(
            run({ ...old, [`${PAGE}/${Object.keys(model)[0]}`]: 'à elle\n' }),
            /UPDATE_SIGN_IN_PAGE_TAKEN/
        );
        assert.equal(
            await readFile(join(root, PAGE, Object.keys(model)[0]), 'utf8'),
            'à elle\n'
        );
        // Dossier déplacé : la page du modèle arrive entière.
        assert.deepEqual(paths(await run({})), Object.keys(all).sort());
        // Déjà reçus : rien n'est touché, même réécrits.
        const drawn = { [`${cadre}/a.css`]: '', [`${PAGE}/b.css`]: '' };
        assert.deepEqual(await run(drawn, ['frame', 'sign-in']), {
            seeds: {},
            replaced: [],
        });
        // Un défi ajouté à une application qui a déjà son cadre.
        await assert.rejects(
            run({ ...drawn, ...written }, ['frame']),
            /UPDATE_SIGN_IN_PAGE_TAKEN/
        );
    });
