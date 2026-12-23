// Programmes témoins d'`update-app` (v3 V3.5 a) : la coque et l'interface
// rendues, posées à côté de leurs racines et jugées AVANT tout échange.
import { basename, posix, resolve } from 'node:path';

import { workingTreeName } from './application-transaction.mjs';
import { stageGeneratedTree } from './external-application-paths.mjs';
import {
    APPS_ROOT,
    coqueRoot,
    INTERFACE_ENTRY,
    interfaceAlias,
    interfaceLibraryName,
    interfaceRoot,
    LIBS_ROOT,
    SOCLE_COQUE_ENTRY,
    SOCLE_ENTRY,
    socleAlias,
    socleClientPattern,
    SOCLE_CLIENT_DIR,
    socleCoqueAlias,
    socleRoot,
} from './socle-names.mjs';

const GENRE = 'update';
const TYPESCRIPT_CONFIG = /^tsconfig[^/]*\.json$/;

// Programmes témoins d'une appli : la coque et l'interface, à côté de leur
// racine, nommés par le plan.
export const witnessTrees = (app, planId) => [
    `${APPS_ROOT}/${workingTreeName(app, GENRE, 'witness', planId)}`,
    `${LIBS_ROOT}/${workingTreeName(interfaceLibraryName(app), GENRE, 'witness', planId)}`,
];

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const relativeTo = (from, to) => posix.relative(from, to) || '.';

// Le témoin juge un seul état : ses alias remplacent ceux de CHAQUE
// configuration TypeScript de l'arbre, sans configuration à part. Le
// compilateur, l'ESLint typé (il suit `tsconfig.json` et ses références) et
// tout autre outil lisent ainsi le socle à venir, jamais celui en place.
const withWitnessPaths = (files, paths) =>
    Object.fromEntries(
        Object.entries(files).map(([path, content]) => {
            if (!TYPESCRIPT_CONFIG.test(path)) return [path, content];
            const config = JSON.parse(content);
            return [
                path,
                json({
                    ...config,
                    compilerOptions: { ...config.compilerOptions, paths },
                }),
            ];
        })
    );

// Programmes témoins (v3 V3.5 a) : l'interface rendue par le générateur
// (configuration d'après et amorces de TOUTES les pages), et la coque
// candidate ; leurs alias visent le socle candidat (ou le socle, s'il ne
// change pas) et l'interface témoin.
function witnessFiles(plan, app) {
    const [coqueWitness, interfaceWitness] = witnessTrees(
        app.app_name,
        plan.plan_id
    );
    const socleTree = app.trees.find(
        (tree) => tree.root === socleRoot(app.app_name)
    );
    const socle = socleTree
        ? `${LIBS_ROOT}/${workingTreeName(basename(socleTree.root), GENRE, 'candidate', plan.plan_id)}`
        : socleRoot(app.app_name);
    const ui = interfaceRoot(app.app_name);
    const interfaceFiles = {};
    for (const [path, content] of Object.entries(app.product))
        if (path.startsWith(`${ui}/`))
            interfaceFiles[path.slice(ui.length + 1)] = content;
    for (const [path, content] of Object.entries(app.allSeeds))
        interfaceFiles[path.slice(ui.length + 1)] = content;
    const interfacePaths = {
        [socleClientPattern(app.app_name)]: [
            relativeTo(interfaceWitness, `${socle}/${SOCLE_CLIENT_DIR}/*`),
        ],
        [socleAlias(app.app_name)]: [
            relativeTo(interfaceWitness, `${socle}/${SOCLE_ENTRY}`),
        ],
        [interfaceAlias(app.app_name)]: [`./${INTERFACE_ENTRY}`],
    };
    const coque = app.trees.find(
        (tree) => tree.root === coqueRoot(app.app_name)
    );
    const coquePaths = {
        [socleAlias(app.app_name)]: [
            relativeTo(coqueWitness, `${socle}/${SOCLE_ENTRY}`),
        ],
        [interfaceAlias(app.app_name)]: [
            relativeTo(coqueWitness, `${interfaceWitness}/${INTERFACE_ENTRY}`),
        ],
        [socleCoqueAlias(app.app_name)]: [
            relativeTo(coqueWitness, `${socle}/${SOCLE_COQUE_ENTRY}`),
        ],
    };
    return {
        socle,
        // L'interface d'abord : la coque l'importe.
        trees: [
            {
                path: interfaceWitness,
                files: withWitnessPaths(interfaceFiles, interfacePaths),
                config: 'tsconfig.lib.json',
                layer: 'interface',
            },
            {
                path: coqueWitness,
                files: withWitnessPaths(coque.files, coquePaths),
                config: 'tsconfig.app.json',
                layer: 'coque',
            },
        ],
    };
}

// Arbres témoins d'une appli posés dans le produit (source unique de la
// transaction et des preuves natives).
export async function stageWitnessTrees(plan, app) {
    for (const tree of witnessFiles(plan, app).trees)
        await stageGeneratedTree(
            resolve(plan.productRoot, tree.path),
            tree.files
        );
}

// Contrôles du témoin (v3 V3.5 a point 2), dans l'ordre : socle, interface
// témoin, coque témoin, chacun compilé sans émettre (ngc en Angular, tsc en
// React) ; PUIS l'ESLint de l'interface sur l'interface témoin
// (configuration d'après et amorces de toutes les pages : une amorce doit
// respecter les règles de l'interface), lancé depuis la racine du produit
// avec la configuration de l'interface témoin, sans avertissement admis. La
// règle de frontières de Nx lit le graphe EN CACHE et ne vise que les
// fichiers d'un projet : elle se tait dans le témoin, qui n'en est pas un ;
// les autres règles de l'interface s'y appliquent. `bin` : [paquet,
// exécutable] du produit installé ; chemins absolus. Source unique de
// l'exécution et des tests.
export function witnessControls(plan, app) {
    const compiler =
        app.profile === 'angular-pwa'
            ? ['@angular/compiler-cli', 'ngc']
            : ['typescript', 'tsc'];
    const { socle, trees } = witnessFiles(plan, app);
    const at = (path) => resolve(plan.productRoot, path);
    const label = (name) => `witness:${app.app_name}:${name}`;
    const ui = trees.find(({ layer }) => layer === 'interface').path;
    return [
        ...[
            { layer: 'socle', config: `${socle}/tsconfig.lib.json` },
            ...trees.map(({ path, config, layer }) => ({
                layer,
                config: `${path}/${config}`,
            })),
        ].map(({ layer, config }) => ({
            layer,
            label: label(layer),
            bin: compiler,
            args: ['-p', at(config), '--noEmit'],
        })),
        {
            layer: 'interface',
            label: label('interface-lint'),
            bin: ['eslint', 'eslint'],
            args: [
                '--config',
                at(`${ui}/eslint.config.mjs`),
                '--max-warnings',
                '0',
                at(ui),
            ],
        },
    ];
}
