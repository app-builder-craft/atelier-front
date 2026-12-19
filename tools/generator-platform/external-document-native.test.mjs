import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import {
    hash,
    installMetadataOnly,
    prepareFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import {
    NATIVE_CELLS,
    proveNativeDocumentCell,
} from './test-support/external-document-fixture.mjs';
import {
    nativeCellContext,
    nativeCellEnvironment,
    nativeDocumentFixture,
    reviewCellShells,
    runNativeDocumentCell,
    SHARED_DOCUMENT_SOURCE,
} from './proof-support/external-document-native.mjs';
import {
    sessionShellOptions,
    writeExternalSessionDesign,
} from './test-support/external-session-fixture.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { toolEnv } from './core/atelier-signature.mjs';
import {
    qualifySharedSourceRemoval,
    SHARED_SOURCE_MISSING,
    sharedSourceRefusal,
} from './proof-support/external-application-checks.mjs';

for (const cell of NATIVE_CELLS) {
    test(`EXT03a/CI closed cell binding ${cell}`, () => {
        const root = '/proof/product';
        const path = '/proof/context.json';
        const context = {
            schema_version: 1,
            cell,
            fixture: { root, kind: cell.split('/')[0] },
            session: {
                root: '/proof',
                backend: 'docker',
                hostNode: process.execPath,
            },
        };
        assert.equal(
            nativeCellContext(context, root, cell, path).receiptPath,
            '/proof/context.json.receipt.json'
        );
        assert.throws(() => nativeCellContext(context, '/other', cell, path));
        assert.throws(() =>
            nativeCellContext(context, root, cell, '/other/context.json')
        );
        assert.throws(() =>
            nativeCellContext({ ...context, cell: 'other' }, root, cell, path)
        );
        const env = nativeCellEnvironment(process.execPath, root, cell, path);
        assert.equal(env[toolEnv('EXT03A_NATIVE_CELL')], cell);
        assert.equal(env[toolEnv('EXT03A_NATIVE_ROOT')], root);
        assert.equal(env[toolEnv('EXT03A_NATIVE_CONTEXT')], path);
        assert.deepEqual(
            Object.keys(env).sort(),
            [
                'CI',
                toolEnv('EXT03A_NATIVE_CELL'),
                toolEnv('EXT03A_NATIVE_CONTEXT'),
                toolEnv('EXT03A_NATIVE_ROOT'),
                'LANG',
                'NO_COLOR',
                'NX_DAEMON',
                'NX_NO_CLOUD',
                'PATH',
            ].sort()
        );
    });
}

test('EXT03a/CI A preserves the real shared source bytes; B stays independent', async (t) => {
    const a = await prepareFixture(t, ['angular-pwa', 'react-spa']);
    const b = await prepareFixture(t, ['angular-pwa', 'react-spa']);
    const fixtureA = await nativeDocumentFixture(a.root, 'A');
    const fixtureB = await nativeDocumentFixture(b.root, 'B');
    const sourceA = fixtureA.design.sources.find(
        (item) => item.snapshot_uri === SHARED_DOCUMENT_SOURCE
    );
    assert.ok(sourceA);
    const bytes = await readFile(join(a.root, SHARED_DOCUMENT_SOURCE));
    assert.deepEqual(
        bytes,
        await readFile(join(TOOLS_ROOT, SHARED_DOCUMENT_SOURCE))
    );
    assert.equal(hash(bytes), sourceA.sha256);
    assert.equal(
        hash(await readFile(join(a.root, fixtureA.sourcePath))),
        fixtureA.variant.compiled_source_sha256
    );
    assert.equal(fixtureA.design.pages.length, 1);
    assert.equal(fixtureB.design.pages.length, 2);
    assert.deepEqual(
        fixtureB.design.pages.map((page) => page.access.mode),
        ['public', 'authenticated']
    );
    assert.equal(
        fixtureB.design.sources[0].snapshot_uri,
        'descriptions/ext03a-b/design/project-brief.md'
    );
    for (const fixture of [fixtureA, fixtureB]) {
        assert.equal(fixture.design.experiences[0].offline_policy, 'none');
        await assert.rejects(readFile(join(fixture.root, fixture.designPath)), {
            code: 'ENOENT',
        });
        for (const backend of fixture.backendRequests)
            await assert.rejects(
                readFile(join(fixture.root, backend.outputPath)),
                { code: 'ENOENT' }
            );
    }
});

// Comme dans la preuve native, X0 arrive après les deux coques EXT03a.
// La planification vérifie la fraîcheur des sources de toutes les applis publiées.
async function verifySessionCoexistence({ root, design }, domain) {
    const { catalog_uri, glossary_uri } = design.texts;
    const catalog = await readFile(join(root, catalog_uri));
    const input = await writeExternalSessionDesign(root, domain);
    await planExternalApplicationShell(sessionShellOptions(input));
    assert.notEqual(input.design.texts.catalog_uri, catalog_uri);
    assert.notEqual(input.design.texts.glossary_uri, glossary_uri);
    assert.deepEqual(await readFile(join(root, catalog_uri)), catalog);
}

test('EXT03a/CI failed child keeps a private diagnostic and stops', async (t) => {
    const { root } = await prepareFixture(t, ['angular-pwa']);
    const session = {
        root,
        backend: 'macos',
        hostNode: process.execPath,
        policy: {},
        cache: join(root, 'unused-cache'),
        home: join(root, 'unused-home'),
        lines: [],
    };
    await assert.rejects(
        runNativeDocumentCell(
            session,
            { root: join(root, 'unprepared-product'), kind: 'A' },
            'angular-pwa'
        ),
        /Échec de la preuve EXT03a\/A\/angular-pwa\/native-cell/
    );
    const diagnostic = join(root, 'cell-A-angular-pwa.json.failure.txt');
    const text = await readFile(diagnostic, 'utf8');
    assert.match(text, /backendRequests/);
    assert.equal((await stat(diagnostic)).mode & 0o777, 0o600);
    // CI #48 : la ligne FAIL nomme le contrôle en cause, en forme fermée
    // (ici, hors appel natif : le lieu dans l'atelier), jamais la sortie.
    assert.equal(session.lines.length, 2);
    assert.match(
        session.lines[0],
        /^FAIL EXT03a\/A\/angular-pwa\/native-cell exit=1 call=aucun at=tools\/generator-platform\/test-support\/external-document-fixture\.mjs:\d+:\d+$/
    );
    assert.equal(session.lines[1], `diagnostic_sha256=${hash(text)}`);
    await assert.rejects(
        readFile(join(root, 'cell-A-angular-pwa.json.receipt.json')),
        { code: 'ENOENT' }
    );
});

// CI #48 (run 45369887977, sur aaf98f3d) : `missing/<brief>/red exit=0`. Le
// retrait de la source partagée de A était confié à `check-workspace.mjs`,
// que la fraîcheur des sources liées a quitté au commit 3 (L-19) ; il l'est
// au vérificateur PAR APPLI de chaque appli qui la lie. Produit A léger, deux
// applis créées (runner natif injecté) ; la commande lancée doit être celle de
// la cible `check-socle` du socle de l'appli, lue dans le produit.
test('EXT03a/CI A : source partagée retirée, refusée par le vérificateur de CHAQUE appli qui la lie', async (t) => {
    const prepared = await prepareFixture(t, ['angular-pwa', 'react-spa']);
    await installMetadataOnly(prepared.plan);
    const fixture = await nativeDocumentFixture(prepared.root, 'A');
    const apps = [];
    for (const profile of ['angular-pwa', 'react-spa']) {
        await proveNativeDocumentCell(prepared.root, `A/${profile}`, {
            fixture,
            // Aucun natif : seul le plan et les fichiers comptent ici.
            run: () => undefined,
        });
        apps.push(`ext03a-a-${profile}`);
    }
    const { socleDrifts } = await import(
        pathToFileURL(join(prepared.root, '.atelier/support/check-socle.mjs'))
            .href
    );
    const sessionRoot = await mkdtemp(join(tmpdir(), 'ext03a-missing-'));
    t.after(() => rm(sessionRoot, { recursive: true, force: true }));
    const session = {
        root: sessionRoot,
        lines: [],
        save: async () => undefined,
    };
    const calls = [];
    const execute = async (args) => {
        const app = args[2];
        const project = JSON.parse(
            await readFile(
                join(prepared.root, 'libs', `${app}-socle`, 'project.json'),
                'utf8'
            )
        );
        // La preuve lance la commande de la cible du produit, à l'identique.
        assert.equal(
            `node ${args.join(' ')}`,
            project.targets['check-socle'].options.command
        );
        calls.push(app);
        const lines = await socleDrifts(app);
        return {
            status: lines.length ? 1 : 0,
            signal: null,
            stdout: '',
            stderr: lines.map((line) => `${line}\n`).join(''),
        };
    };
    const write = process.stdout.write;
    process.stdout.write = () => true;
    try {
        await qualifySharedSourceRemoval(session, prepared.root, apps, execute);
    } finally {
        process.stdout.write = write;
    }
    assert.deepEqual(
        calls,
        apps.flatMap((app) => [app, app, app])
    );
    assert.deepEqual(
        session.lines,
        apps.flatMap((app) =>
            ['before', 'red', 'restored'].map(
                (step) =>
                    `PASS missing/${app}/${SHARED_DOCUMENT_SOURCE}/${step} exit=${step === 'red' ? 1 : 0}`
            )
        )
    );
    // Le diagnostic est la ligne fermée, jamais un échec quelconque de
    // l'espace (forme de la CI : « Échec du contrat workspace. » seul).
    assert.equal(
        sharedSourceRefusal.test('Échec du contrat workspace.\n'),
        false
    );
    assert.equal(
        sharedSourceRefusal.test(
            `Échec du contrat workspace.\n${SHARED_SOURCE_MISSING}lancer update-app\n`
        ),
        true
    );
    assert.equal(
        hash(await readFile(join(prepared.root, SHARED_DOCUMENT_SOURCE))),
        hash(await readFile(join(TOOLS_ROOT, SHARED_DOCUMENT_SOURCE)))
    );
    await verifySessionCoexistence(fixture, 'observatory');
});

// CI #48 (run 45377254689, sur 845fa02e) : `reviewed shell plan is stale` à
// la reprise T9–T12 du produit B. Le plan de la 1re coque, relu avant la
// création de la 2e, liait une liaison des autres applis vide ; la 2e la
// remplit (v3 V3.5 b point 2). Produit B léger, deux cellules sans natif,
// plans relus par la preuve, puis reprise de CHAQUE coque sous son plan relu.
test('EXT03a/CI B : plans des coques relus après toutes les cellules ; reprise de chaque coque admise', async (t) => {
    const prepared = await prepareFixture(t, ['angular-pwa', 'react-spa']);
    await installMetadataOnly(prepared.plan);
    const fixture = await nativeDocumentFixture(prepared.root, 'B');
    const cells = [];
    const reviewed = await reviewCellShells(
        prepared.root,
        'B',
        fixture,
        ['angular-pwa', 'react-spa'],
        async (profile) => {
            cells.push(profile);
            return proveNativeDocumentCell(prepared.root, `B/${profile}`, {
                fixture,
                // Aucun natif : seul le plan et les fichiers comptent ici.
                run: () => undefined,
            });
        }
    );
    assert.deepEqual(cells, ['angular-pwa', 'react-spa']);
    assert.deepEqual(
        reviewed.map(({ shell }) => shell.appName),
        ['ext03a-b-angular-pwa', 'ext03a-b-react-spa']
    );
    for (const { shell, plan, receipt } of reviewed) {
        assert.equal(shell.expectedPlanId, plan.plan_id);
        assert.ok(receipt.native_labels.length > 0);
        const result = await publishExternalApplicationShell(shell, {
            run: () => undefined,
        });
        assert.equal(result.recovered, true, shell.appName);
        const cell = 'B/' + plan.profile;
        await assert.rejects(
            proveNativeDocumentCell(prepared.root, cell, {
                fixture,
                run: () =>
                    assert.fail('Compilation d’une création déjà publiée'),
            }),
            /Création fraîche : coque déjà publiée/
        );
        const replay = await proveNativeDocumentCell(prepared.root, cell, {
            fixture,
            replay: true,
            run: () => undefined,
        });
        assert.equal(replay.shell.result.status, 'replayed');
        assert.deepEqual(
            replay.native_labels,
            receipt.native_labels.filter((label) => label !== 'native-compiler')
        );
    }
    await verifySessionCoexistence(fixture, 'equipment-hire');
});
