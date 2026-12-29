import assert from 'node:assert/strict';
import {
    copyFile,
    mkdir,
    open,
    readFile,
    symlink,
    unlink,
    writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import {
    computeOwnershipSeal,
    inventoryTreeSha,
    sealShellManifest,
} from './core/application-ownership.mjs';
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
    fixtureParent,
    hash,
    installMetadataOnly,
    prepareFixture,
    TOOLS_ROOT,
    writeExternalDesign,
} from './test-support/external-application-fixture.mjs';
import { prepareAppCatalogs } from './test-support/message-catalog-fixture.mjs';
import {
    linkDependencies,
    nativeEnv,
    run,
} from './test-support/native-product.mjs';

const styles = 'lint-styles';
const guard = 'check-socle';
const read = (file) => readFile(file, 'utf8');

const profiles = ['angular-pwa', 'react-spa'];
const appName = (profile) =>
    profile === 'angular-pwa' ? 'native-angular' : 'native-react';
const script = SIGNATURE_FILES.support + '/check-workspace.mjs';
const adviceImport = /^import stylelint from ['"]stylelint['"];$/gm;
const absent = 'Déclaration CLI requise absente : ';
const missingTarget = 'Cible CLI requise absente : ';
const eslintCommand = 'node ../../node_modules/eslint/bin/eslint.js --version';
const standard = {
    prepareFixture,
    planExternalApplicationShell,
    publishExternalApplicationShell,
};

async function product(t, requested, api = standard) {
    const { root, plan } = await api.prepareFixture(t, requested);
    const input = await writeExternalDesign(root);
    if (requested.length > 1)
        await prepareAppCatalogs(root, input.design, requested.map(appName));
    await installMetadataOnly(plan);
    async function publish(profile) {
        const shell = {
            workspaceRoot: TOOLS_ROOT,
            targetRoot: root,
            designPath: input.designPath,
            experienceId: input.experienceId,
            appName: appName(profile),
            profile,
            applicationDesignSchema: input.applicationDesignSchema,
            backendContractSchema: input.backendContractSchema,
        };
        const preview = await api.planExternalApplicationShell(shell);
        await api.publishExternalApplicationShell(
            { ...shell, expectedPlanId: preview.plan_id },
            { run: () => undefined }
        );
    }
    await publish(requested[0]);
    // Même borne que session-source-boundary.test.mjs. TypeScript réel
    // pour le vérificateur, aucun appel Nx sur ces métadonnées.
    const ts = 'node_modules/typescript/lib/typescript.js';
    await mkdir(dirname(join(root, ts)), { recursive: true });
    await copyFile(join(TOOLS_ROOT, ts), join(root, ts));
    return { root, publish };
}

// Les variantes sémantiques ne changent qu'un fichier de la coque initiale.
// Vérifier les octets d'origine et restaurer les deux fichiers même si
// l'écriture du manifeste ou la première restauration échoue.
async function sealed(root, name, path, edit, inspect) {
    const file = join(root, path);
    const manifest = join(root, appManifestPath(name));
    const original = await read(file);
    const saved = await read(manifest);
    const { ownership, ...app } = JSON.parse(saved);
    assert.equal(app.app_name, name);
    assert.deepEqual(ownership.publications, []);
    const owned = app.generated_files.filter((item) => item.path === path);
    assert.equal(owned.length, 1, path);
    const [entry] = owned;
    assert.equal(entry.sha256, hash(original));
    const bytes = edit(original);
    assert.notEqual(bytes, original);
    entry.bytes = Buffer.byteLength(bytes);
    entry.sha256 = hash(bytes);
    app.tree_sha256 = inventoryTreeSha(app.generated_files);
    const next = sealShellManifest(app, ownership.workspace_id);
    try {
        await writeFile(file, bytes);
        try {
            await writeFile(manifest, JSON.stringify(next));
            await inspect();
        } finally {
            await writeFile(manifest, saved);
        }
    } finally {
        await writeFile(file, original);
        assert.equal(await read(file), original);
        assert.equal(await read(manifest), saved);
    }
}

async function checker(root) {
    return import(pathToFileURL(join(root, script)).href);
}

async function projectVariant(root, name, message, edit) {
    const { checkWorkspace, WorkspaceDrift } = await checker(root);
    const path = interfaceRoot(name) + '/project.json';
    await sealed(
        root,
        name,
        path,
        (text) => {
            const next = JSON.parse(text);
            edit(next.targets[styles], next.targets);
            assert.notDeepEqual(next, JSON.parse(text));
            return JSON.stringify(next);
        },
        async () => {
            if (message === null) return checkWorkspace();
            await assert.rejects(checkWorkspace(), (error) => {
                assert.ok(error instanceof WorkspaceDrift, String(error));
                assert.equal(error.message, message);
                return true;
            });
        }
    );
    await checkWorkspace();
}

// Comme interface-file-mutant.mjs, exposer une fonction du vrai support
// depuis une copie voisine. La retirer avant tout contrôle d'inventaire.
async function sourceInspector(root, declared) {
    const support = join(root, script);
    const probe = join(dirname(support), 'probe-c4-imports.mjs');
    const text = await read(support);
    const handle = await open(probe, 'wx');
    try {
        try {
            await handle.writeFile(text + '\nexport { inspectSources };\n');
        } finally {
            await handle.close();
        }
        const { inspectSources } = await import(pathToFileURL(probe).href);
        return (path, content) => {
            const names = new Set();
            inspectSources([[join(root, path), content]], declared, names);
            return names;
        };
    } finally {
        await unlink(probe);
    }
}

async function sourceConsumers(root, name, advice, report) {
    const pkg = JSON.parse(await read(join(root, 'package.json')));
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };
    const inspect = await sourceInspector(root, declared);
    const before = inspect(advice, report);
    assert.deepEqual(before, new Set(['eslint', 'stylelint']));
    const after = inspect(advice, report.replace(adviceImport, ''));
    assert.deepEqual(after, new Set(['eslint']));
    assert.deepEqual(inspect(advice, await read(join(root, advice))), before);

    // Un seul profil publié. Ne toucher à aucune CLI. Le seul crédit
    // perdu est celui de globals, importé par la configuration d'interface.
    const config = interfaceRoot(name) + '/eslint.config.mjs';
    const imports = /^import globals from ['"]globals['"];$/gm;
    const { checkWorkspace } = await checker(root);
    assert.ok(Object.hasOwn(declared, 'globals'));
    await checkWorkspace();
    await sealed(
        root,
        name,
        config,
        (text) => {
            assert.equal(text.match(imports)?.length, 1);
            const expected = inspect(config, text);
            assert.ok(expected.delete('globals'));
            const changed = text.replace(
                imports,
                'const globals = { browser: {} };'
            );
            assert.deepEqual(inspect(config, changed), expected);
            return changed;
        },
        () =>
            assert.rejects(checkWorkspace(), (error) => {
                assert.ok(error instanceof assert.AssertionError);
                assert.equal(error.message, 'Paquet direct sans consommateur');
                return true;
            })
    );
    await checkWorkspace();
}

async function consumers(root, name) {
    const ui = interfaceRoot(name);
    const relative = ui + '/project.json';
    assert.equal(relative, 'libs/' + name + '-interface/project.json');
    const location = relative + ':' + styles;
    const project = join(root, relative);
    const manifest = join(root, appManifestPath(name));
    const original = await read(project);
    const saved = await read(manifest);
    const { devDependencies, scripts } = JSON.parse(
        await read(join(root, 'package.json'))
    );
    const source = JSON.parse(await read(join(TOOLS_ROOT, 'package.json')));
    const stylelintVersion = source.workspaces.catalogs.tooling.stylelint;
    assert.ok(stylelintVersion);
    assert.equal(devDependencies.stylelint, stylelintVersion);
    assert.equal(scripts['check:workspace'], 'node ' + script);
    const { checkWorkspace, WorkspaceDrift } = await checker(root);
    const app = JSON.parse(saved);
    assert.equal(app.app_name, name);
    const advice = ui + '/lint-advice.mjs';
    for (const path of [relative, ui + '/stylelint.config.mjs', advice]) {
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

    async function refusal(message, change, restore) {
        try {
            await change();
            await assert.rejects(checkWorkspace(), (error) => {
                assert.ok(error instanceof WorkspaceDrift, String(error));
                assert.equal(error.message, message);
                return true;
            });
        } finally {
            await restore();
        }
        await checkWorkspace();
    }

    const variant = (message, edit) =>
        projectVariant(root, name, message, edit);
    await checkWorkspace();
    await refusal(
        'Fichier possédé modifié hors du générateur : ' + relative,
        () => writeFile(project, original + ' '),
        () => writeFile(project, original)
    );
    // Premier rouge attendu sur le moteur initial. C8 importe déjà
    // Stylelint dans cette même interface, indépendamment de sa cible.
    const report = await read(join(root, advice));
    assert.equal(report.match(adviceImport)?.length, 1);
    try {
        await variant(absent + location, (item) => {
            delete item.metadata;
        });
    } finally {
        assert.equal(await read(join(root, advice)), report);
    }
    await variant(absent + location, (item) => {
        delete item.metadata.cliConsumer;
    });
    await variant(missingTarget + location, (_, targets) => {
        delete targets[styles];
    });
    // La cible supplémentaire est valide seule. La placer en premier
    // détecte aussi un contrôle qui se contente du premier consommateur.
    function duplicate(item, targets) {
        const current = { ...targets };
        for (const key of Object.keys(targets)) delete targets[key];
        targets['other-styles'] = structuredClone(item);
        Object.assign(targets, current);
    }
    await variant(null, duplicate);
    await variant(absent + location, (item, targets) => {
        duplicate(item, targets);
        delete item.metadata;
    });
    await variant(missingTarget + location, (item, targets) => {
        duplicate(item, targets);
        delete targets[styles];
    });
    await refusal(
        'Fichier possédé absent : ' + relative,
        () => unlink(project),
        () => writeFile(project, original, { flag: 'wx' })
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
    await variant(incompatible, (item) => {
        item.metadata.cliConsumer = 'eslint';
        item.options.command = eslintCommand;
    });
    await variant(incompatible, (item) => {
        item.options.command = item.options.command.replace('**/', '');
    });
    await sourceConsumers(root, name, advice, report);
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
    let linked = false;
    await refusal(
        'Chemin du binaire CLI invalide : ' + location,
        async () => {
            await unlink(bin);
            await symlink(project, bin);
            linked = true;
        },
        async () => {
            if (linked) await unlink(bin);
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

// Une entrée de plus dans le tableau commun, sans nommer son export.
// Le couple paquet/commande refusé pour lint-styles est ici légitime.
function addEntry(source) {
    const entry = /\[\s*STYLELINT_CLI(?=\s*[,\]])/g;
    assert.equal(source.match(entry)?.length, 1, 'Registre des CLI');
    const additional = {
        target: 'eslint-version',
        package: 'eslint',
        cwd: '{projectRoot}',
        command: eslintCommand,
    };
    const value = 'Object.freeze(' + JSON.stringify(additional) + ')';
    return source.replace(entry, (start) => start + ', ' + value);
}

// Comme interface-m7-style-order.test.mjs, copies temporaires sans hook.
// Réécrire uniquement les liens de modules, jamais le JS dans les gabarits.
// Les autres dépendances conservent leur URL et leur cache d'origine.
async function extendedRegistry(t) {
    const { default: ts } = await import('typescript');
    const parent = await fixtureParent(t);
    const workspace = 'core/application-workspace.mjs';
    const fixture = 'test-support/external-application-fixture.mjs';
    const library = 'renderers/library-project-targets.mjs';
    const files = [
        workspace,
        fixture,
        library,
        'renderers/angular-pwa-shell-renderer.mjs',
        'renderers/react-spa-shell-renderer.mjs',
        'renderers/external-product-layout.mjs',
        'renderers/application-workspace-renderer.mjs',
        'renderers/product-cli-consumers.mjs',
    ];
    const original = (file) => new URL(file, import.meta.url).href;
    const copy = (file) => pathToFileURL(join(parent, basename(file))).href;
    const urls = new Map(files.map((file) => [original(file), copy(file)]));
    for (const file of files) {
        const url = original(file);
        const source = await read(new URL(url));
        let text = file === library ? addEntry(source) : source;
        const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
        for (const node of [...ast.statements].reverse()) {
            const ref = node.moduleSpecifier;
            if (!ref?.text.startsWith('.')) continue;
            const path = new URL(ref.text, url).href;
            text =
                text.slice(0, ref.getStart(ast)) +
                JSON.stringify(urls.get(path) ?? path) +
                text.slice(ref.end);
        }
        await writeFile(new URL(copy(file)), text, { flag: 'wx' });
    }
    const api = await import(copy(workspace));
    const fixtureApi = await import(copy(fixture));
    return { ...api, prepareFixture: fixtureApi.prepareFixture };
}

// Vérifier la première interface avant même que le contrôle global soit
// actif, puis chacune à son tour quand les deux applications sont publiées.
async function paired(t, extended) {
    const api = extended ? await extendedRegistry(t) : standard;
    const { root, publish } = await product(t, profiles, api);
    const { checkWorkspace } = await checker(root);
    async function inspect(profile) {
        const name = appName(profile);
        const path = interfaceRoot(name) + '/project.json';
        const { targets } = JSON.parse(await read(join(root, path)));
        assert.equal(targets[styles].metadata.cliConsumer, 'stylelint');
        assert.equal(Object.hasOwn(targets, 'eslint-version'), extended);
        await checkWorkspace();
        const missing = absent + path + ':' + styles;
        await projectVariant(root, name, missing, (item) => {
            delete item.metadata;
        });
        if (!extended) return;
        const other = targets['eslint-version'];
        assert.equal(other.metadata.cliConsumer, 'eslint');
        assert.equal(other.executor, 'nx:run-commands');
        assert.deepEqual(other.options, {
            cwd: '{projectRoot}',
            command: eslintCommand,
        });
        const location = path + ':eslint-version';
        await projectVariant(root, name, absent + location, (_, all) => {
            delete all['eslint-version'].metadata.cliConsumer;
        });
        const noTarget = missingTarget + location;
        await projectVariant(root, name, noTarget, (_, all) => {
            delete all['eslint-version'];
        });
    }
    await inspect(profiles[0]);
    await publish(profiles[1]);
    for (const profile of profiles) await inspect(profile);
}

for (const profile of profiles) {
    test(
        'C4 — consommateur scellé et arêtes Nx ' + profile,
        { timeout: 300_000 },
        async (t) => {
            await checkPrerequisites(4);
            const { root } = await product(t, [profile]);
            const name = appName(profile);
            await consumers(root, name);
            await edges(root, name);
            await paired(t, profile === 'react-spa');
        }
    );
}
