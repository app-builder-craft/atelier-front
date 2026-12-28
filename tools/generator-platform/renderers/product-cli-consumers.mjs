import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { posix, resolve } from 'node:path';
import { interfaceRoot } from '../core/socle-names.mjs';
import { INTERFACE_CLIS } from './library-project-targets.mjs';

export function workspacePluginConsumers(plugins, declared) {
    const consumers = new Set();
    for (const entry of plugins ?? []) {
        const plugin = typeof entry === 'string' ? entry : entry?.plugin;
        if (
            typeof plugin !== 'string' ||
            !/^[a-zA-Z0-9@_./-]+$/.test(plugin) ||
            plugin.split('/').some((part) => ['', '.', '..'].includes(part))
        )
            throw new Error('Plugin natif invalide');
        const name = plugin.startsWith('@')
            ? plugin.split('/').slice(0, 2).join('/')
            : plugin.split('/')[0];
        if (!Object.hasOwn(declared, name))
            throw new Error('Plugin non déclaré');
        consumers.add(name);
    }
    return consumers;
}

const interfaceProject = interfaceRoot('<app>');

// Émise dans check-workspace.mjs, après vérification du sceau de l'application.
export async function collectProjectConsumers({
    root,
    projectRoot,
    app,
    declared,
    packages,
    consumers,
    hash,
    drift,
}) {
    const projectPath = projectRoot + '/project.json';
    const bytes = await readFile(resolve(root, projectPath));
    const project = JSON.parse(bytes);
    const targets = project.targets ?? {};
    const required =
        projectRoot === interfaceProject.replace('<app>', app.app_name)
            ? INTERFACE_CLIS
            : [];
    // Une autre cible ou un import du même paquet ne remplace pas cette CLI.
    for (const { target } of required) {
        const location = projectPath + ':' + target;
        if (!Object.hasOwn(targets, target))
            drift('Cible CLI requise absente : ' + location);
        if (!Object.hasOwn(targets[target]?.metadata ?? {}, 'cliConsumer'))
            drift('Déclaration CLI requise absente : ' + location);
    }
    for (const [targetName, target] of Object.entries(targets)) {
        if (target.executor) {
            const name = target.executor.split(':')[0];
            assert.ok(Object.hasOwn(declared, name), 'Executor non déclaré');
            consumers.add(name);
        }

        if (!Object.hasOwn(target.metadata ?? {}, 'cliConsumer')) continue;
        const location = projectPath + ':' + targetName;
        const file = app.generated_files.find(
            ({ path }) => path === projectPath
        );
        if (!file || hash(bytes) !== file.sha256)
            drift('Déclaration CLI hors inventaire ou empreinte : ' + location);
        const name = target.metadata.cliConsumer;
        if (
            typeof name !== 'string' ||
            !/^(?:@[a-z0-9_-][a-z0-9._-]*\/)?[a-z0-9_-][a-z0-9._-]*$/.test(
                name
            ) ||
            !Object.hasOwn(declared, name) ||
            !Object.hasOwn(packages, name)
        )
            drift('Paquet CLI non déclaré : ' + location);

        const { options } = target;
        const expected = required.find((cli) => cli.target === targetName);
        if (
            expected &&
            (name !== expected.package ||
                options?.cwd !== expected.cwd ||
                options?.command !== expected.command)
        )
            drift('Commande CLI incompatible : ' + location);
        const cwd =
            options?.cwd === '{projectRoot}'
                ? projectRoot
                : (options?.cwd ?? '.');
        // Invocation directe de Node. Un argument, une chaîne ou une seconde
        // commande qui cite le binaire ne constitue pas un consommateur.
        const command =
            typeof options?.command === 'string' &&
            options.command.match(
                /^node[ \t]+([\w@./-]+)(?:[ \t]+(?:[\w@./:=,+%*?-]+|"[\w@./:=,+%*? -]+"|'[\w@./:=,+%*? -]+'))*$/
            );
        if (
            target.executor !== 'nx:run-commands' ||
            options?.commands !== undefined ||
            Object.keys(target.configurations ?? {}).length !== 0 ||
            (cwd !== '.' && cwd !== projectRoot) ||
            !command
        )
            drift('Commande CLI incompatible : ' + location);

        const modules = resolve(root, 'node_modules');
        const packagePath = 'node_modules/' + name + '/';
        const tool = Object.values(packages[name].bin ?? {}).find(
            ({ path }) =>
                typeof path === 'string' &&
                path
                    .split('/')
                    .every(
                        (part) =>
                            /^[\w.-]+$/.test(part) &&
                            part !== '.' &&
                            part !== '..'
                    ) &&
                posix.relative(cwd, packagePath + path) === command[1]
        );
        if (!tool) drift('Commande CLI incompatible : ' + location);
        let physicalPackage;
        let physicalBin;
        try {
            physicalPackage = await realpath(resolve(root, packagePath));
            physicalBin = await realpath(resolve(physicalPackage, tool.path));
        } catch {
            drift('Binaire CLI absent : ' + location);
        }
        if (
            !physicalPackage.startsWith(modules + '/') ||
            physicalBin !== resolve(physicalPackage, tool.path)
        )
            drift('Chemin du binaire CLI invalide : ' + location);
        if (hash(await readFile(physicalBin)) !== tool.sha256)
            drift('Empreinte du binaire CLI invalide : ' + location);
        consumers.add(name);
    }
}

export const cliConsumerSupport = `const interfaceProject = ${JSON.stringify(interfaceProject)};
const INTERFACE_CLIS = ${JSON.stringify(INTERFACE_CLIS)};
${collectProjectConsumers.toString()}`;
