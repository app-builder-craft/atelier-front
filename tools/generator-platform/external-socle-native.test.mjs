// Parties légères de la preuve de sortie du socle (`proof-support/
// external-socle-native.mjs`, lot 2, étape D, commit 14), jouée en CI sur un
// produit installé : ses diagnostics attendus sont ceux que les outils RÉELS
// écrivent. Oracles :
// - le vérificateur d'espace RENDU (celui que `check-socle` importe) écrit
//   « Fichier possédé modifié hors du générateur : <chemin> » et « Fichier
//   ajouté hors du générateur : <chemin> » ; les motifs de la preuve les
//   reconnaissent pour les chemins qu'elle mute ;
// - la règle de frontières de Nx INSTALLÉE porte les messages que le motif
//   « relatif » reconnaît (import relatif d'un projet, import d'une appli) ;
// - un import profond se lit TS2307, pour son spécifieur seulement ;
// - les mutations de la PAGE (`pageMutations`, celles de la preuve) rougissent
//   chacune son contrôle natif INSTALLÉ, sur un produit fictif écrit sur
//   disque, et la sortie RÉELLE répond au motif de la preuve. La CI d'af #48
//   sur 1b1ddb02 a montré pourquoi : un import profond À EFFET DE BORD rend
//   TS2882 sous TypeScript 6.0, pas TS2307 ; le motif n'avait été éprouvé que
//   sur une chaîne écrite à la main.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';

import { renderApplicationWorkspace } from './renderers/application-workspace-renderer.mjs';
import { compilerArguments } from './proof-support/external-application-runtime.mjs';
import {
    interfacePage,
    pageMutations,
    SOCLE_REFUSALS,
} from './proof-support/external-socle-native.mjs';
import { sourceToolchain } from './core/application-workspace-toolchain.mjs';
import {
    nativeEnv,
    nativeProduct,
    nxTarget,
} from './test-support/native-product.mjs';
import { repositoryRoot } from './validate-ir.mjs';

test('motifs de la preuve : messages du vérificateur d’espace rendu', async () => {
    const files = await renderApplicationWorkspace({
        workspaceRoot: repositoryRoot,
        targetRoot: '/produit-de-banc',
        githubRepository: 'fixture-laboratory/native-shells',
        reviewOwner: 'fixture-reviewer',
        prefix: 'ns',
        ...(await sourceToolchain(repositoryRoot, ['react-spa'])),
        profiles: ['react-spa'],
    });
    const checker = files['.atelier/support/check-workspace.mjs'];
    const modified =
        "drift('Fichier possédé modifié hors du générateur : ' + file.path)";
    const added = "drift('Fichier ajouté hors du générateur : ' + path)";
    assert.ok(checker.includes(modified), 'message de modification absent');
    assert.ok(checker.includes(added), 'message d’ajout absent');
    const line = (message, path) =>
        `Échec du contrat workspace : ${message}${path}.`;
    assert.match(
        line(
            'Fichier possédé modifié hors du générateur : ',
            'libs/app-socle/src/index.ts'
        ),
        SOCLE_REFUSALS.modified
    );
    assert.match(
        line(
            'Fichier ajouté hors du générateur : ',
            'libs/app-socle/src/ajout-hors-generateur.ts'
        ),
        SOCLE_REFUSALS.added
    );
    // Un autre fichier n'est pas la cause attendue.
    assert.doesNotMatch(
        line(
            'Fichier possédé modifié hors du générateur : ',
            'apps/app/src/main.ts'
        ),
        SOCLE_REFUSALS.modified
    );
});

test('motifs de la preuve : messages de la règle de frontières de Nx installée', () => {
    const require = createRequire(import.meta.url);
    const rule =
        require('@nx/eslint-plugin').rules['enforce-module-boundaries'];
    const { messages } = rule.meta;
    for (const id of [
        'noRelativeOrAbsoluteImportsAcrossLibraries',
        'noImportsOfApps',
    ])
        assert.match(messages[id], SOCLE_REFUSALS.relative, id);
    assert.doesNotMatch(
        messages.onlyTagsConstraintViolation,
        SOCLE_REFUSALS.relative
    );
    assert.match(
        "error TS2307: Cannot find module '@socle/app/src/index' or its corresponding type declarations.",
        SOCLE_REFUSALS.deep
    );
    // Ni le refus d'un autre module, ni le code de l'import à effet de bord
    // (cause obtenue par la CI d'af #48 sur 1b1ddb02).
    assert.doesNotMatch(
        "error TS2307: Cannot find module '@socle-coque/app' or its corresponding type declarations.",
        SOCLE_REFUSALS.deep,
        'motif profond : autre module admis'
    );
    assert.doesNotMatch(
        "error TS2882: Cannot find module or type declarations for side-effect import of '@socle/app/src/index'.",
        SOCLE_REFUSALS.deep,
        'motif profond : TS2882 admis'
    );
});

// Compilateur de la preuve (`compilerArguments`, mêmes arguments), décrit
// comme dans un plan installé : paquet et exécutable déclarés par son
// `package.json`, sous les dépendances liées du produit fictif.
async function compilerPlan(root, profile) {
    const angular = profile === 'angular-pwa';
    const name = angular ? '@angular/compiler-cli' : 'typescript';
    const command = angular ? 'ngc' : 'tsc';
    const packageRoot = join(root, 'node_modules', name);
    const { bin } = JSON.parse(
        await readFile(join(packageRoot, 'package.json'), 'utf8')
    );
    return {
        profile,
        compiler: command,
        outputAbsolute: join(root, 'apps/app'),
        installation: {
            installed: {
                [name]: {
                    packageRoot,
                    bin: { [command]: { path: bin[command] } },
                },
            },
        },
    };
}

const nodeRun = (root, argv) =>
    new Promise((done) =>
        execFile(
            process.execPath,
            argv,
            { cwd: root, env: nativeEnv(root), maxBuffer: 64 * 1024 * 1024 },
            (error, stdout, stderr) =>
                done({
                    code: error ? error.code : 0,
                    output: `${stdout}${stderr}`.replace(
                        // eslint-disable-next-line no-control-regex
                        /\u001b\[[0-9;]*m/g,
                        ''
                    ),
                })
        )
    );

// Oracles attendus par pile (v1 § 12.14 ligne 10 et § 12.10 avis 10).
const COMMON_PAGE_ORACLES = [
    'interface-lint',
    'interface-lint',
    'compile',
    'interface-typecheck',
    'interface-typecheck',
    'interface-lint',
];
const PAGE_ORACLES = {
    'angular-pwa': COMMON_PAGE_ORACLES,
    'react-spa': [...COMMON_PAGE_ORACLES, 'interface-typecheck'],
};

for (const profile of ['angular-pwa', 'react-spa'])
    test(
        `${profile} : mutations de la page de la preuve, contrôles natifs installés : chacune ROUGE pour son motif, sur la sortie réelle`,
        { timeout: 300_000 },
        async (t) => {
            // Forme du produit B de la preuve : appli sans session.
            const { root, files } = await nativeProduct(t, profile, {
                session: false,
            });
            const seeds = Object.fromEntries(
                Object.entries(files).filter(([path]) =>
                    path.startsWith('libs/app-interface/')
                )
            );
            const page = interfacePage({ profile, seeds });
            assert.ok(page, 'amorce de page absente');
            const plan = await compilerPlan(root, profile);
            // Contrôles natifs, sans confinement ; Nx SANS les dépendances de
            // tâches (`check-socle` exige des dépendances installées).
            const oracles = {
                'interface-lint': () => nxTarget(root, 'app-interface', 'lint'),
                'interface-typecheck': () =>
                    nxTarget(root, 'app-interface', 'typecheck'),
                compile: () => nodeRun(root, compilerArguments(plan)),
            };
            const mutations = pageMutations('app', profile, page);
            assert.deepEqual(
                mutations.map(({ oracle }) => oracle),
                PAGE_ORACLES[profile],
                `oracles de la page : ${profile}`
            );
            // Témoin vert de chaque contrôle sur la page non mutée.
            for (const oracle of new Set(PAGE_ORACLES[profile])) {
                const witness = await oracles[oracle]();
                assert.equal(
                    witness.code,
                    0,
                    `${profile} ${oracle} : témoin vert attendu\n${witness.output}`
                );
            }
            const original = await readFile(join(root, page), 'utf8');
            for (const [index, mutation] of mutations.entries()) {
                const label = `${profile} mutation ${index + 1} (${mutation.oracle})`;
                await writeFile(join(root, page), mutation.transform(original));
                let red;
                try {
                    red = await oracles[mutation.oracle]();
                } finally {
                    await writeFile(join(root, page), original);
                }
                assert.notEqual(red.code, 0, `${label} : contrôle resté vert`);
                assert.match(
                    red.output,
                    mutation.diagnostic,
                    `${label} : motif absent de la sortie réelle\n${red.output}`
                );
            }
        }
    );
