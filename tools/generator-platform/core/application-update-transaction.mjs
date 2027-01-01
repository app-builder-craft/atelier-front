import { checkUpdatedSourceWeight } from './generated-source-ownership.mjs';
// Lot 2, commit 6c (cadrage § 20 ; conception v2 R2.1.6, v3 V3.5 a et c,
// V3.6 point 4, v4 V4.6 point 2) : transaction d'`update-app` et sa reprise
// (`recover:application-update`), sur la brique commune. Le journal vit à
// côté du produit, au niveau du PRODUIT (toutes les applis mises à jour, un
// seul `plan_id`) ; il porte des opérations `tree` (coque, socle : racines
// exactes) et `files` (configuration et amorces de l'interface, C-B1). Dans
// cet ordre :
// 1. candidats et programmes témoins (coque + socle + amorces de TOUTES les
//    pages à la place des sources de l'interface) ; témoin BLOQUANT avant
//    tout échange (compilations, puis ESLint de l'interface sur les
//    amorces) : un rouge est `UPDATE_GENERATOR_BROKEN <couche> <fichier>`,
//    retour exact, rien n'est adopté ; les arbres témoins sont retirés avant
//    l'échange ;
// 2. échanges, dans l'ordre fixé ; contrôles BLOQUANTS du socle et contrat
//    de l'espace ; post-condition `derived` (le produit égale son rendu) ;
// 3. appli réelle (coque et interface de l'IA) lancée et RAPPORTÉE, sans
//    bloquer : une ligne `RAPPORT_INTERFACE: VERT | ROUGE <couche> <chemin>` ;
// 4. `verified`, point de non-retour.
// Avant `verified`, toute reprise revient à l'état d'avant, décidée par
// l'état OBSERVÉ de chaque arbre et de chaque fichier ; à `verified`, elle
// finit en avant ; un état ambigu est refusé sans rien déplacer.
import { readdir } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import { EXTERNAL_WORKSPACE_SIGNATURE } from '../renderers/application-workspace-renderer.mjs';
import { appManifestPath } from '../renderers/external-product-layout.mjs';
import { repositoryRoot } from '../validate-ir.mjs';
import { nativeControls } from './application-native-controls.mjs';
import { UPDATE_TOOL } from './application-ownership.mjs';
import { WORKSPACE_UPDATE_TOOL } from './application-workspace-history.mjs';
import {
    validWorkspaceUpdateOperation,
    verifyWorkspaceEvolution,
    workspaceUpdateFiles,
} from './application-workspace-update-files.mjs';
import {
    pendingTransactionJournals,
    TRANSACTION_PHASES,
    transactionJournalRoot,
    transactionTrees,
    UPDATE_RECOVERY_COMMAND,
    validTransactionTree,
    WORKING_TREE,
} from './application-transaction.mjs';
import { planApplicationUpdate } from './application-update.mjs';
import { checkWorkspaceLock } from './application-workspace-update.mjs';
import {
    ownedAppNames,
    verifyApplicationInterface,
} from './application-workspace-root.mjs';
import {
    installedBin,
    readOwnedWorkspace,
    runExternalApplicationCommand,
    verifyTransactionTrees,
} from './application-workspace.mjs';
import { escapeRegExp } from './atelier-signature.mjs';
import {
    externalApplicationContext,
    externalFailure,
    pathExists,
    readProductFile,
    stageGeneratedTree,
} from './external-application-paths.mjs';
import { pagePlanReport } from './page-plan-freshness.mjs';
import {
    removeTreeAndSync,
    renameAndSync,
    withProductWriterLocks,
} from './generation-transaction.mjs';
import {
    completeFiles,
    planFilesRevert,
    prepareFilesOperation,
    revertFiles,
    swapFiles,
    validFilesOperation,
} from './product-files-operation.mjs';
import {
    completeTrees,
    exactKeys,
    planTreesRevert,
    poseTransactionJournal,
    readTransactionJournal,
    removeStagingDirectories,
    revertTrees,
    swapTree,
    writeTransactionJournal,
} from './product-transaction.mjs';
import {
    stageWitnessTrees,
    witnessControls,
    witnessTrees,
} from './application-update-witness.mjs';
import {
    APPS_ROOT,
    coqueRoot,
    interfaceLibraryName,
    interfaceRoot,
    LIBS_ROOT,
    socleRoot,
} from './socle-names.mjs';

const GENRE = 'update';
const HEX = /^[a-f0-9]{64}$/;
const APP_NAME = /^[a-z][a-z0-9-]*$/;
export const REPORT_PREFIX = 'RAPPORT_INTERFACE:';

const stagingPrefix = (productRoot) =>
    `.${basename(productRoot)}.${GENRE}-staging-`;

function ambiguous(detail, drift) {
    const error = new Error(
        `external application: ambiguous interrupted application update: ${detail}`
    );
    if (drift) error.drift = drift;
    throw error;
}

function journalOf(plan, apps, trees, operations) {
    return {
        schema_version: '1.0.0',
        kind: 'application-update-journal',
        genre: GENRE,
        plan_id: plan.plan_id,
        apps,
        trees: trees.map((tree) => ({
            root: tree.root,
            candidate: tree.candidate,
            previous: tree.previous,
            before: tree.before,
            files: tree.files,
        })),
        operations,
        phase: 'prepared',
    };
}

const validJournal = (journal, planId) =>
    exactKeys(journal, [
        'schema_version',
        'kind',
        'genre',
        'plan_id',
        'apps',
        'trees',
        'operations',
        'phase',
    ]) &&
    journal.schema_version === '1.0.0' &&
    journal.kind === 'application-update-journal' &&
    journal.genre === GENRE &&
    journal.plan_id === planId &&
    TRANSACTION_PHASES.includes(journal.phase) &&
    Array.isArray(journal.apps) &&
    journal.apps.length > 0 &&
    journal.apps.every(
        (app, index) =>
            APP_NAME.test(app ?? '') &&
            (index === 0 || journal.apps[index - 1] < app)
    ) &&
    Array.isArray(journal.trees) &&
    journal.trees.every((tree) => validTransactionTree(tree, GENRE, planId)) &&
    Array.isArray(journal.operations) &&
    (journal.operations.some((operation) => operation?.root === '.')
        ? validWorkspaceUpdateOperation(journal)
        : journal.operations.every((operation) =>
              validFilesOperation(operation, (root) =>
                  journal.apps.some((app) => root === interfaceRoot(app))
              )
          ));

const workspaceJournal = (journal) => journal.operations[0]?.root === '.';

const journalTrees = (productRoot, journal) =>
    journal.trees.map((tree) => ({
        ...tree,
        parent: resolve(productRoot, dirname(tree.root)),
        name: basename(tree.root),
        label: tree.root,
    }));

async function removeWitnesses(productRoot, journal) {
    for (const app of journal.apps)
        for (const path of witnessTrees(app, journal.plan_id))
            if (await pathExists(resolve(productRoot, path)))
                await removeTreeAndSync(resolve(productRoot, path));
}

// Retour à l'état d'avant (phase < verified) : TOUS les arbres et tous les
// fichiers sont examinés AVANT le premier déplacement (règle C, C-B1).
async function revertUpdate(productRoot, journal) {
    const root = transactionJournalRoot(productRoot, GENRE, journal.plan_id);
    const trees = await planTreesRevert(
        journalTrees(productRoot, journal),
        ambiguous
    );
    const files = await planFilesRevert(
        productRoot,
        root,
        journal.operations,
        journal.plan_id,
        ambiguous
    );
    await revertTrees(trees);
    await revertFiles(files);
    await removeWitnesses(productRoot, journal);
    await removeTreeAndSync(root);
}

// Phase `verified` : en avant, nettoyage seul, après contrôle de l'état.
async function completeUpdate(productRoot, journal) {
    await completeTrees(journalTrees(productRoot, journal), ambiguous);
    await completeFiles(
        productRoot,
        journal.operations,
        journal.plan_id,
        ambiguous
    );
    await removeWitnesses(productRoot, journal);
    await removeTreeAndSync(
        transactionJournalRoot(productRoot, GENRE, journal.plan_id)
    );
}

async function readJournal(productRoot, planId) {
    return readTransactionJournal(
        transactionJournalRoot(productRoot, GENRE, planId),
        (journal) => validJournal(journal, planId),
        ambiguous
    );
}

// Couche et premier fichier en erreur d'une sortie (v4 V4.6 point 2) : le
// premier chemin d'une racine de l'appli, relatif au produit ; à défaut, la
// racine du projet du contrôle.
export function failureLocation(appName, text, productRoot, fallback) {
    const roots = [
        [interfaceRoot(appName), 'interface'],
        [socleRoot(appName), 'socle'],
        [coqueRoot(appName), 'coque'],
    ];
    // Un arbre de travail (candidat, témoin) est nommé par sa racine.
    const relative = String(text)
        .split(`${productRoot}/`)
        .join('')
        .replace(
            /\b(apps|libs)\/\.([a-z][a-z0-9-]*)\.update-(?:candidate|witness)-[a-f0-9]{64}/g,
            '$1/$2'
        );
    const pattern = new RegExp(
        `(${roots.map(([root]) => escapeRegExp(root)).join('|')})/[A-Za-z0-9._/-]*[A-Za-z0-9_-]`
    );
    const match = pattern.exec(relative);
    if (!match) return fallback;
    const layer = roots.find(([root]) => root === match[1])[1];
    return { layer, path: match[0] };
}

// Commande lancée avec sa sortie recueillie (et rendue), pour nommer la
// couche et le fichier d'un échec.
async function collected(run, command, args, root) {
    const chunks = [];
    const output = {
        write(chunk) {
            chunks.push(String(chunk));
            process.stderr.write(chunk);
        },
    };
    try {
        await run(command, args, root, { output });
        return null;
    } catch (error) {
        return `${chunks.join('')}\n${error.message}`;
    }
}

function generatorBroken(app, location) {
    externalFailure(
        `UPDATE_GENERATOR_BROKEN ${location.layer} ${location.path} (app ${app})`
    );
}

async function witness(plan, apps, run, phase) {
    for (const app of apps) {
        await stageWitnessTrees(plan, app);
        for (const control of witnessControls(plan, app)) {
            const failure = await collected(
                run,
                process.execPath,
                [installedBin(plan, ...control.bin), ...control.args],
                plan.productRoot
            );
            if (failure !== null)
                generatorBroken(
                    app.app_name,
                    failureLocation(app.app_name, failure, plan.productRoot, {
                        layer: control.layer,
                        path: layerRoot(app.app_name, control.layer),
                    })
                );
            await phase(control.label, plan);
        }
    }
}

const projectLayer = (app, project) =>
    project === `${interfaceLibraryName(app)}`
        ? 'interface'
        : project === basename(socleRoot(app))
          ? 'socle'
          : 'coque';
const layerRoot = (app, layer) =>
    layer === 'interface'
        ? interfaceRoot(app)
        : layer === 'socle'
          ? socleRoot(app)
          : coqueRoot(app);

function nx(plan, label) {
    return [
        installedBin(plan, 'nx', 'nx'),
        'run',
        label,
        '--skipNxCache',
        '--outputStyle=stream',
    ];
}

// Après les échanges : contrôles du SOCLE, bloquants (un rouge est une faute
// du générateur), puis contrat de l'espace.
async function socleControls(plan, apps, run, phase) {
    for (const app of apps) {
        for (const control of nativeControls(app.app_name, app.product)) {
            if (projectLayer(app.app_name, control.project) !== 'socle')
                continue;
            const failure = await collected(
                run,
                process.execPath,
                nx(plan, control.label),
                plan.productRoot
            );
            if (failure !== null)
                generatorBroken(
                    app.app_name,
                    failureLocation(app.app_name, failure, plan.productRoot, {
                        layer: 'socle',
                        path: socleRoot(app.app_name),
                    })
                );
            await phase(control.label, plan);
        }
    }
    await run(
        process.execPath,
        [
            resolve(
                plan.productRoot,
                `${EXTERNAL_WORKSPACE_SIGNATURE.support}/check-workspace.mjs`
            ),
        ],
        plan.productRoot
    );
    await checkUpdatedSourceWeight(plan, apps);
}

// Appli réelle (coque et interface de l'IA), lancée et RAPPORTÉE sans
// bloquer (lecture A) : la ligne nomme la couche et le premier fichier du
// premier contrôle rouge, appli par appli dans l'ordre des noms.
async function interfaceReport(plan, apps, run, phase) {
    let first = null;
    for (const app of apps)
        for (const control of nativeControls(app.app_name, app.product)) {
            if (projectLayer(app.app_name, control.project) === 'socle')
                continue;
            const failure = await collected(
                run,
                process.execPath,
                nx(plan, control.label),
                plan.productRoot
            );
            if (failure !== null && first === null) {
                const layer = projectLayer(app.app_name, control.project);
                first = failureLocation(
                    app.app_name,
                    failure,
                    plan.productRoot,
                    {
                        layer,
                        path: layerRoot(app.app_name, layer),
                    }
                );
            }
            await phase(control.label, plan);
        }
    return first === null
        ? `${REPORT_PREFIX} VERT`
        : `${REPORT_PREFIX} ROUGE ${first.layer} ${first.path}`;
}

// Post-condition `derived` : rendu aux sources PRÉSENTES par les renderers
// RÉELS (jamais ceux qu'une preuve injecte), le produit mis à jour n'a plus
// rien à changer.
async function assertDerived(options, internal) {
    try {
        await planApplicationUpdate(options, internal);
    } catch (error) {
        if (error.message === 'external application: update without change')
            return;
        throw error;
    }
    externalFailure(
        'UPDATE_NOT_DERIVED: the updated product differs from its render'
    );
}

// Rejeu d'une mise à jour faite (v2 R2.1.4) : le dernier enregistrement d'une
// appli porte déjà ce `plan_id`.
async function alreadyUpdated(options, productRoot) {
    const workspace = await readOwnedWorkspace({
        ...options,
        command: 'update-app',
    });
    checkWorkspaceLock(workspace);
    if (
        (options.githubRepository !== undefined &&
            options.githubRepository !==
                workspace.manifest.github_repository) ||
        (options.reviewOwner !== undefined &&
            options.reviewOwner !== workspace.manifest.review_owner)
    )
        return null;
    const manifests = [];
    for (const name of await ownedAppNames(productRoot))
        manifests.push(
            JSON.parse(
                await readProductFile(productRoot, appManifestPath(name))
            )
        );
    const replay = manifests.map((manifest) =>
        manifest.ownership.publications.at(-1)
    );
    if (
        replay.length &&
        replay.every(
            (record) =>
                record?.tool === WORKSPACE_UPDATE_TOOL &&
                record.plan_id === options.expectedPlanId
        )
    )
        return 'workspace';
    if (
        options.githubRepository === undefined &&
        options.reviewOwner === undefined &&
        replay.some(
            (record) =>
                record?.tool === UPDATE_TOOL &&
                record.plan_id === options.expectedPlanId
        )
    ) {
        for (const manifest of manifests)
            await verifyApplicationInterface(productRoot, manifest);
        return 'application';
    }
    return null;
}

async function appOutputs(productRoot) {
    return (await ownedAppNames(productRoot)).map((name) =>
        resolve(productRoot, APPS_ROOT, name)
    );
}

export async function publishApplicationUpdate(options, dependencies = {}) {
    if (!HEX.test(options.expectedPlanId ?? ''))
        externalFailure('update requires a reviewed plan');
    const run = dependencies.run ?? runExternalApplicationCommand;
    const phase = dependencies.phase ?? (() => undefined);
    // Injectable pour éprouver un arrêt à chaque échange de racine.
    const swap = dependencies.rename ?? renameAndSync;
    const { productRoot } = await externalApplicationContext({
        workspaceRoot: options.workspaceRoot ?? repositoryRoot,
        targetRoot: options.targetRoot,
        repositoryRoot: options.repositoryRoot,
    });
    return withProductWriterLocks(
        productRoot,
        await appOutputs(productRoot),
        async () => {
            const replay = await alreadyUpdated(options, productRoot);
            if (replay)
                return {
                    plan_id: options.expectedPlanId,
                    replayed: true,
                    report: null,
                    ...(replay === 'workspace' ? { kind: replay } : {}),
                };
            const plan = await planApplicationUpdate(options, {}, dependencies);
            if (plan.plan_id !== options.expectedPlanId)
                externalFailure('reviewed update plan is stale');
            const space = plan.kind === 'workspace';
            if (!space) dependencies.checkInstallation?.(plan.productRoot);
            const internal = { transaction: plan.plan_id };
            const recheck = async () => {
                const current = await planApplicationUpdate(
                    options,
                    internal,
                    dependencies
                );
                if (current.plan_id !== plan.plan_id)
                    externalFailure('update inputs changed');
            };
            const apps = space
                ? []
                : plan.apps.filter((app) => app.status === 'updated');
            const trees = apps.flatMap((app) =>
                transactionTrees(
                    plan.productRoot,
                    GENRE,
                    plan.plan_id,
                    app.trees
                )
            );
            const operations = [];
            const copies = [];
            const contents = [];
            const addOperation = async (root, files, removed) => {
                const prepared = await prepareFilesOperation(
                    plan.productRoot,
                    root,
                    files,
                    operations.length,
                    removed
                );
                operations.push(prepared.operation);
                copies.push(...prepared.copies);
                contents.push(files);
            };
            if (space) {
                const { files, removed } = await workspaceUpdateFiles(plan);
                await addOperation('.', files, removed);
            }
            for (const app of apps)
                if (Object.keys(app.interface.files).length)
                    await addOperation(app.interface.root, app.interface.files);
            const root = transactionJournalRoot(
                plan.productRoot,
                GENRE,
                plan.plan_id
            );
            const journal = journalOf(
                plan,
                space
                    ? plan.apps.map(({ name }) => name)
                    : apps.map((app) => app.app_name),
                trees,
                operations
            );
            await poseTransactionJournal(
                plan.productRoot,
                stagingPrefix(plan.productRoot),
                root,
                copies,
                journal
            );
            const step = async (name) => {
                journal.phase = name;
                await writeTransactionJournal(root, journal);
            };
            try {
                for (const tree of trees)
                    await stageGeneratedTree(
                        resolve(tree.parent, tree.candidate),
                        tree.content
                    );
                await phase('candidate-staged', plan);
                await recheck();
                if (!space) {
                    await witness(plan, apps, run, phase);
                    // Nx verrait les project.json des témoins en double.
                    await removeWitnesses(plan.productRoot, journal);
                    await phase('witnessed', plan);
                    await recheck();
                }
                // Les candidats sont vérifiés à l'octet en DERNIER, juste
                // avant le premier échange : un fichier glissé après les
                // contrôles n'est jamais échangé.
                await verifyTransactionTrees(trees, 'candidate');
                await step('staged');
                for (const tree of trees) {
                    await swapTree(tree, swap);
                    await phase(`swapped:${tree.root}`, plan);
                }
                for (const [index, operation] of operations.entries())
                    await swapFiles(
                        plan.productRoot,
                        operation,
                        contents[index],
                        plan.plan_id,
                        (name) => phase(name, plan)
                    );
                await step('swapped');
                await phase('published', plan);
                await verifyTransactionTrees(trees);
                let report = null;
                if (space)
                    await verifyWorkspaceEvolution(plan, options, internal);
                else {
                    await socleControls(plan, apps, run, phase);
                    await assertDerived(options, internal);
                    await phase('derived', plan);
                    report = await interfaceReport(plan, apps, run, phase);
                }
                await step('verified');
                await phase('verified', plan);
                await completeUpdate(plan.productRoot, journal);
                return {
                    plan_id: plan.plan_id,
                    replayed: false,
                    plan,
                    report,
                    ...(space
                        ? { kind: 'workspace' }
                        : {
                              pagePlans: await pagePlanReport(
                                  plan.productRoot,
                                  apps
                              ),
                          }),
                };
            } catch (error) {
                try {
                    const current = await readJournal(
                        plan.productRoot,
                        plan.plan_id
                    );
                    if (current.phase === 'verified')
                        await completeUpdate(plan.productRoot, current);
                    else await revertUpdate(plan.productRoot, current);
                } catch (rollbackError) {
                    throw new AggregateError(
                        [error, rollbackError],
                        `external application: update rollback refused; run ${UPDATE_RECOVERY_COMMAND}`,
                        { cause: rollbackError }
                    );
                }
                throw error;
            }
        }
    );
}

// Commande de reprise (`recover:application-update`) : racine du produit
// vérifiée, marqueur présent, puis verrous ; la mise à jour interrompue est
// finie (verified) ou annulée selon son état observé, ou refusée comme
// ambiguë sans rien déplacer. Un arbre de travail de mise à jour sans
// journal est ambigu ; les dossiers de préparation d'un journal jamais posé
// sont retirés.
export async function recoverApplicationUpdate(options) {
    const context = await externalApplicationContext({
        workspaceRoot: options.workspaceRoot ?? repositoryRoot,
        targetRoot: options.targetRoot,
        repositoryRoot: options.repositoryRoot,
    });
    if (
        !(await pathExists(
            resolve(context.productRoot, EXTERNAL_WORKSPACE_SIGNATURE.manifest)
        ))
    )
        externalFailure('workspace ownership marker missing');
    const productRoot = context.productRoot;
    return withProductWriterLocks(
        productRoot,
        await appOutputs(productRoot),
        async () => {
            const journals = (await pendingTransactionJournals(productRoot))
                .filter(({ genre }) => genre === GENRE)
                .map(({ planId }) => planId);
            if (journals.length > 1)
                ambiguous('several interrupted updates', {
                    tree: null,
                    path: null,
                    kind: 'several',
                });
            for (const space of [APPS_ROOT, LIBS_ROOT]) {
                const parent = resolve(productRoot, space);
                if (!(await pathExists(parent))) continue;
                for (const name of await readdir(parent)) {
                    const match = WORKING_TREE.exec(name);
                    if (match?.[2] === GENRE && !journals.includes(match[4]))
                        ambiguous('working tree without a journal', {
                            tree: `${space}/${name}`,
                            path: null,
                            kind: 'orphan',
                        });
                }
            }
            let direction = null;
            let space = false;
            if (journals.length === 1) {
                const journal = await readJournal(productRoot, journals[0]);
                space = workspaceJournal(journal);
                direction = journal.phase === 'verified' ? 'forward' : 'back';
                if (direction === 'forward')
                    await completeUpdate(productRoot, journal);
                else await revertUpdate(productRoot, journal);
            }
            await removeStagingDirectories(
                productRoot,
                stagingPrefix(productRoot)
            );
            // Reprise (V3.2) : la fraîcheur est rapportée, l'intégrité exigée.
            if (direction !== null)
                await readOwnedWorkspace({
                    ...options,
                    workspaceRoot: context.toolsRoot,
                    targetRoot: productRoot,
                    repositoryRoot: options.repositoryRoot,
                    command: space ? 'update-app' : UPDATE_RECOVERY_COMMAND,
                });
            return { recovered: direction !== null, direction };
        }
    );
}
