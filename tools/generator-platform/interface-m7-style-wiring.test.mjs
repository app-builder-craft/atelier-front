import assert from 'node:assert/strict';
import {
    copyFile,
    mkdir,
    readFile,
    symlink,
    unlink,
    writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { computeOwnershipSeal } from './core/application-ownership.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { checkPrerequisites } from './core/interface-rules.mjs';
import {
    interfaceLibraryName,
    interfaceRoot,
    socleLibraryName,
} from './core/socle-names.mjs';
import { appManifestPath } from './renderers/external-product-layout.mjs';
import {
    hash,
    installMetadataOnly,
    prepareFixture,
    TOOLS_ROOT,
    writeExternalDesign,
} from './test-support/external-application-fixture.mjs';
import {
    linkDependencies,
    nativeEnv,
    run,
} from './test-support/native-product.mjs';

const styles = 'lint-styles';
const guard = 'check-socle';
const read = (file) => readFile(file, 'utf8');

// Un seul profil déclaré et publié. Aucun autre propriétaire ne peut
// satisfaire à sa place le contrôle des consommateurs directs.
async function singleProduct(t, profile) {
    const { root, plan } = await prepareFixture(t, [profile]);
    const input = await writeExternalDesign(root);
    await installMetadataOnly(plan);
    const shell = {
        workspaceRoot: TOOLS_ROOT,
        targetRoot: root,
        designPath: input.designPath,
        experienceId: input.experienceId,
        appName: profile === 'angular-pwa' ? 'native-angular' : 'native-react',
        profile,
        applicationDesignSchema: input.applicationDesignSchema,
        backendContractSchema: input.backendContractSchema,
    };
    const preview = await planExternalApplicationShell(shell);
    await publishExternalApplicationShell(
        { ...shell, expectedPlanId: preview.plan_id },
        { run: () => undefined }
    );
    // Même borne que session-source-boundary.test.mjs. TypeScript réel
    // pour le vérificateur, aucun appel Nx sur ces métadonnées.
    const ts = 'node_modules/typescript/lib/typescript.js';
    await mkdir(dirname(join(root, ts)), { recursive: true });
    await copyFile(join(TOOLS_ROOT, ts), join(root, ts));
    return { root, name: shell.appName };
}

async function consumers(root, name) {
    const ui = interfaceRoot(name);
    const relative = ui + '/project.json';
    const location = relative + ':' + styles;
    const project = join(root, relative);
    const manifest = join(root, appManifestPath(name));
    const original = await read(project);
    const saved = await read(manifest);
    const { devDependencies, scripts } = JSON.parse(
        await read(join(root, 'package.json'))
    );
    assert.equal(devDependencies.stylelint, '18.1.0');
    const script = SIGNATURE_FILES.support + '/check-workspace.mjs';
    assert.equal(scripts['check:workspace'], 'node ' + script);
    const { checkWorkspace, WorkspaceDrift } = await import(
        pathToFileURL(join(root, script)).href
    );
    const app = JSON.parse(saved);
    assert.equal(app.app_name, name);
    for (const path of [relative, ui + '/stylelint.config.mjs']) {
        const owned = app.generated_files.filter((file) => file.path === path);
        assert.equal(owned.length, 1, path);
        assert.equal(owned[0].sha256, hash(await readFile(join(root, path))));
    }
    const guardArgs = [
        SIGNATURE_FILES.support + '/check-socle.mjs',
        '--app',
        name,
    ];
    const checkSocle = () =>
        run(process.execPath, guardArgs, {
            cwd: root,
            env: nativeEnv(root),
        });
    await checkSocle();
    for (const entry of [
        'eslint-suppressions.json',
        'stylelint-suppressions.json',
        '.stylelintignore',
        '.stylelintrc',
        'stylelint.config.mjs',
    ]) {
        const path = ui + '/' + entry;
        const file = join(root, path);
        const owned = entry === 'stylelint.config.mjs';
        const cause = owned
            ? 'Fichier possédé absent'
            : 'Fichier ajouté hors du générateur';
        const config = owned ? await readFile(file) : undefined;
        if (owned) await unlink(file);
        else await writeFile(file, '{}', { flag: 'wx' });
        try {
            await assert.rejects(checkSocle(), (error) => {
                assert.equal(error.code, 1);
                assert.equal(
                    error.stderr.trim(),
                    'Échec du contrat workspace : ' + cause + ' : ' + path + '.'
                );
                return true;
            });
        } finally {
            if (owned) await writeFile(file, config, { flag: 'wx' });
            else await unlink(file);
        }
        await checkSocle();
    }
    const target = JSON.parse(original).targets[styles];
    assert.equal(target.executor, 'nx:run-commands');
    assert.equal(target.cache, false);
    assert.equal(target.metadata.cliConsumer, 'stylelint');
    assert.deepEqual(target.options, {
        cwd: '{projectRoot}',
        command:
            'node ../../node_modules/stylelint/bin/stylelint.mjs "src/**/*.css" --config stylelint.config.mjs --max-warnings=0 --allow-empty-input',
    });

    async function refusal(message, change, restore, type = WorkspaceDrift) {
        try {
            await change();
            await assert.rejects(checkWorkspace(), (error) => {
                assert.ok(error instanceof type, String(error));
                assert.equal(error.message, message);
                return true;
            });
        } finally {
            await restore();
        }
        await checkWorkspace();
    }

    // Seules les variantes sémantiques reçoivent un sceau cohérent.
    // Une altération brute doit échouer avant la lecture du consommateur.
    async function variant(message, edit, type) {
        const next = JSON.parse(original);
        edit(next.targets[styles]);
        const bytes = JSON.stringify(next);
        assert.notDeepEqual(next, JSON.parse(original));
        const changed = JSON.parse(saved);
        changed.generated_files.find((file) => file.path === relative).sha256 =
            hash(bytes);
        changed.ownership.seal_sha256 = computeOwnershipSeal(changed);
        await refusal(
            message,
            async () => {
                await writeFile(project, bytes);
                await writeFile(manifest, JSON.stringify(changed));
            },
            async () => {
                await writeFile(project, original);
                await writeFile(manifest, saved);
            },
            type
        );
    }
    await checkWorkspace();
    await refusal(
        'Fichier possédé modifié hors du générateur : ' + relative,
        () => writeFile(project, original + ' '),
        () => writeFile(project, original)
    );
    await variant(
        'Paquet direct sans consommateur',
        (item) => {
            delete item.metadata;
        },
        assert.AssertionError
    );
    await variant('Paquet CLI non déclaré : ' + location, (item) => {
        item.metadata.cliConsumer = 'absent-cli';
    });
    const incompatible = 'Commande CLI incompatible : ' + location;
    await variant(incompatible, (item) => {
        delete item.options.cwd;
    });
    await variant(incompatible, (item) => {
        item.options.command =
            'node autre.mjs ' + item.options.command.slice(5);
    });
    await variant(incompatible, (item) => {
        item.metadata.cliConsumer = 'eslint';
    });
    const missing = JSON.parse(saved);
    missing.generated_files = missing.generated_files.filter(
        (file) => file.path !== relative
    );
    missing.ownership.seal_sha256 = computeOwnershipSeal(missing);
    await refusal(
        'Fichier ajouté hors du générateur : ' + relative,
        () => writeFile(manifest, JSON.stringify(missing)),
        () => writeFile(manifest, saved)
    );
    const bin = join(root, 'node_modules/stylelint/bin/stylelint.mjs');
    const bytes = await readFile(bin);
    const restore = () => writeFile(bin, bytes, { flag: 'wx' });
    await refusal(
        'Binaire CLI absent : ' + location,
        () => unlink(bin),
        restore
    );
    await refusal(
        'Empreinte du binaire CLI invalide : ' + location,
        () => writeFile(bin, '// altération'),
        () => writeFile(bin, bytes)
    );
    await refusal(
        'Chemin du binaire CLI invalide : ' + location,
        async () => {
            await unlink(bin);
            await symlink(project, bin);
        },
        async () => {
            await unlink(bin);
            await restore();
        }
    );
}

// Nx 24, external-library-boundaries.test.mjs. Observer les arêtes directes
// sans exécuter check-socle sur les dépendances liées de cette seconde phase.
async function edges(root, name) {
    await linkDependencies(root);
    const ui = interfaceLibraryName(name);
    const socle = socleLibraryName(name);
    const file = join(root, interfaceRoot(name), 'project.json');
    const original = await read(file);
    const lint = ui + ':lint';
    const css = ui + ':' + styles;
    const check = socle + ':' + guard;
    async function inspect() {
        const { stdout } = await run(
            process.execPath,
            [
                join(root, 'node_modules/nx/dist/bin/nx.js'),
                'run',
                lint,
                '--graph=stdout',
            ],
            { cwd: root, env: nativeEnv(root), maxBuffer: 64 * 1024 * 1024 }
        );
        const { tasks } = JSON.parse(stdout.slice(stdout.indexOf('{')));
        assert.ok(tasks.tasks[lint], lint);
        function direct(from, to) {
            const ids = tasks.dependencies[from].map(({ id }) => id);
            assert.equal(
                ids.filter((id) => id === to).length,
                1,
                from + ' → ' + to
            );
            assert.ok(tasks.tasks[to], to);
        }
        direct(lint, css);
        direct(lint, check);
        direct(css, check);
    }
    await inspect();
    for (const [target, edge, from, to] of [
        ['lint', styles, lint, css],
        ['lint', guard, lint, check],
        [styles, guard, css, check],
    ]) {
        const project = JSON.parse(original);
        const deps = project.targets[target].dependsOn;
        const index = deps.findIndex((item) =>
            edge === styles ? item === styles : item.target === guard
        );
        assert.notEqual(index, -1);
        const [removed] = deps.splice(index, 1);
        if (edge === guard)
            assert.deepEqual(removed, { target: guard, projects: [socle] });
        try {
            await writeFile(file, JSON.stringify(project));
            await assert.rejects(inspect(), (error) => {
                assert.ok(error instanceof assert.AssertionError);
                assert.equal(error.message.split('\n')[0], from + ' → ' + to);
                assert.equal(error.actual, 0);
                return true;
            });
        } finally {
            await writeFile(file, original);
        }
        await inspect();
    }
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(
        'C4 — consommateur scellé et arêtes Nx ' + profile,
        { timeout: 300_000 },
        async (t) => {
            await checkPrerequisites(4);
            const { root, name } = await singleProduct(t, profile);
            await consumers(root, name);
            await edges(root, name);
        }
    );
}
