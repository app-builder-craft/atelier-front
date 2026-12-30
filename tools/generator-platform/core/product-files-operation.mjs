// Lot 2, commit 6b (conception v5, C-B1 ; index du pilote) : opération
// `files` de la brique de transaction (`product-transaction.mjs`), pour une
// racine EXISTANTE et PARTIELLEMENT possédée (`libs/<app>-interface` : sa
// configuration et ses amorces). Le journal porte, pour chaque fichier LISTÉ
// (ordre des chemins, fixé), son avant (empreinte et octets, ou `null` s'il
// est absent) et son après, et la copie du contenu d'avant
// (`before/<opération>/<index>` dans le dossier du journal) ; les dossiers
// que l'opération crée pour un fichier ajouté sont listés, du plus profond au
// moins profond. La bascule écrit un temporaire nommé par le plan
// (`.<nom>.<plan_id>.tmp`) dans le dossier du fichier, le synchronise, puis le
// renomme sur le fichier. La reprise décide par l'état OBSERVÉ de chaque
// fichier. Aucun fichier non listé n'est lu, déplacé ni copié : un fichier
// libre de l'IA voisin n'entre ni dans l'état, ni dans le retour.
import {
    lstat,
    mkdir,
    open,
    readdir,
    readFile,
    rmdir,
    unlink,
} from 'node:fs/promises';
import { basename, dirname, posix, resolve } from 'node:path';

import {
    assertPhysicalPath,
    externalFailure,
    ownedFileMode,
    pathExists,
    safeRelativePath,
} from './external-application-paths.mjs';
import { sha256 } from './generation-manifest.mjs';
import { renameAndSync, writeDocument } from './generation-transaction.mjs';
import { exactKeys } from './product-transaction.mjs';

const HEX = /^[a-f0-9]{64}$/;

// Temporaire d'un fichier listé : nommé par le plan, dans le dossier du
// fichier ; la reprise le retrouve sans rien chercher d'autre.
export const filesTemporary = (absolute, planId) =>
    resolve(dirname(absolute), `.${basename(absolute)}.${planId}.tmp`);

// Copie du contenu d'avant du fichier `index` de l'opération `operation`,
// relative au dossier du journal.
export const filesCopyName = (operation, index) =>
    `before/${operation}/${index}`;

const atRoot = (root, path) => (root === '.' ? path : `${root}/${path}`);

const deeperFirst = (left, right) =>
    right.split('/').length - left.split('/').length ||
    left.localeCompare(right);

async function syncDirectory(path) {
    const handle = await open(path, 'r');
    try {
        await handle.sync();
    } finally {
        await handle.close();
    }
}

async function removeFileAndSync(path) {
    await unlink(path);
    await syncDirectory(dirname(path));
}

// Contenu observé d'un fichier listé : `null` s'il est absent.
async function observe(absolute) {
    let metadata;
    try {
        metadata = await lstat(absolute);
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
    if (!metadata.isFile() || metadata.isSymbolicLink())
        return { irregular: true };
    const content = await readFile(absolute);
    return { sha256: sha256(content), bytes: content.length, content };
}

const matches = (seen, artifact) =>
    artifact === null
        ? seen === null
        : seen !== null &&
          !seen.irregular &&
          seen.sha256 === artifact.sha256 &&
          seen.bytes === artifact.bytes;

// État d'un fichier listé (C-B1) : `before` si son contenu égale l'avant (ou
// s'il est absent et que l'avant est l'absence), `after` s'il égale l'après,
// sinon `ambiguous`.
function stateOf(seen, file) {
    if (matches(seen, file.before)) return 'before';
    return matches(seen, file.after) ? 'after' : 'ambiguous';
}

// Préparation, rien n'étant écrit dans le produit : l'opération à inscrire au
// journal, et les copies d'avant à poser avec lui (`[nom, octets]`). `files` :
// { chemin relatif à la racine : contenu d'après } ; `operation` : rang de
// l'opération dans le journal.
export async function prepareFilesOperation(
    productRoot,
    root,
    files,
    operation,
    removedDirectories = []
) {
    const rootAbsolute =
        root === '.'
            ? productRoot
            : resolve(productRoot, safeRelativePath(root));
    await assertPhysicalPath(rootAbsolute);
    if (!(await lstat(rootAbsolute)).isDirectory())
        externalFailure(`files operation root is not a directory: ${root}`);
    const entries = [];
    const copies = [];
    const created = new Set();
    for (const path of Object.keys(files).sort()) {
        const absolute = resolve(rootAbsolute, safeRelativePath(path));
        await assertPhysicalPath(absolute, { missing: true });
        const seen = await observe(absolute);
        if (seen?.irregular)
            externalFailure(
                `files operation target is not a regular file: ${root}/${path}`
            );
        if (seen === null) {
            for (
                let parent = posix.dirname(path);
                parent !== '.';
                parent = posix.dirname(parent)
            )
                if (!(await pathExists(resolve(rootAbsolute, parent))))
                    created.add(atRoot(root, parent));
        } else
            copies.push([
                filesCopyName(operation, entries.length),
                seen.content,
            ]);
        const content = files[path] === null ? null : Buffer.from(files[path]);
        entries.push({
            path,
            before: seen && { sha256: seen.sha256, bytes: seen.bytes },
            after: content && {
                sha256: sha256(content),
                bytes: content.length,
            },
        });
    }
    return {
        operation: {
            root,
            files: entries,
            created_directories: [...created].sort(deeperFirst),
            ...(root === '.'
                ? {
                      removed_directories: [...removedDirectories].sort(
                          deeperFirst
                      ),
                  }
                : {}),
        },
        copies,
    };
}

// Bascule, fichier par fichier, dans l'ordre fixé ; `phase` est appelée après
// l'écriture de chaque temporaire et après chaque renommage (points d'arrêt
// éprouvés). Un fichier ABSENT au plan (avant nul : amorce, fichier ajouté)
// qui est apparu depuis n'est jamais écrasé : refus nommé juste avant son
// renommage, le fichier reste tel quel et la reprise le voit ambigu.
export async function swapFiles(
    productRoot,
    operation,
    files,
    planId,
    phase = () => undefined
) {
    for (const directory of [...operation.created_directories].reverse()) {
        const absolute = resolve(productRoot, directory);
        await assertPhysicalPath(absolute, { missing: true });
        await mkdir(absolute, { recursive: operation.root !== '.' });
        await syncDirectory(dirname(absolute));
        if (operation.root === '.')
            await phase(`directory-created:${directory}`);
    }
    for (const file of operation.files) {
        const path = atRoot(operation.root, file.path);
        const absolute = resolve(productRoot, path);
        const temporary = filesTemporary(absolute, planId);
        await assertPhysicalPath(absolute, { missing: true });
        if (file.after !== null) {
            await writeDocument(
                temporary,
                Buffer.from(files[file.path]),
                ownedFileMode(path)
            );
            await phase(`file-written:${path}`);
        }
        await assertPhysicalPath(absolute, { missing: true });
        if (!matches(await observe(absolute), file.before))
            externalFailure(
                file.before === null
                    ? `files operation target appeared: ${path}`
                    : `files operation target changed: ${path}`
            );
        if (file.after === null) await removeFileAndSync(absolute);
        else await renameAndSync(temporary, absolute);
        await phase(`file-swapped:${path}`);
    }
    for (const directory of operation.removed_directories ?? []) {
        const absolute = resolve(productRoot, directory);
        await assertPhysicalPath(absolute);
        await rmdir(absolute);
        await syncDirectory(dirname(absolute));
        await phase(`directory-removed:${directory}`);
    }
}

async function inspectProductDirectories(
    productRoot,
    operation,
    planId,
    ambiguous
) {
    if (operation.root !== '.') return;
    const directories = [
        ...operation.created_directories,
        ...operation.removed_directories,
    ];
    const expected = new Set([
        ...directories.map((path) => resolve(productRoot, path)),
        ...operation.files.flatMap(({ path }) => {
            const absolute = resolve(productRoot, path);
            return [absolute, filesTemporary(absolute, planId)];
        }),
    ]);
    for (const directory of directories) {
        const absolute = resolve(productRoot, directory);
        await assertPhysicalPath(absolute, { missing: true });
        if (!(await pathExists(absolute))) continue;
        if (!(await lstat(absolute)).isDirectory()) ambiguous(directory);
        for (const name of await readdir(absolute))
            if (!expected.has(resolve(absolute, name)))
                ambiguous(`${directory}/${name}`);
    }
}

// Retour arrière (phase < verified), décidé APRÈS l'examen de tous les
// fichiers de toutes les opérations : un seul fichier `ambiguous` → refus
// nommé (`ambiguous(détail, écart)`), rien n'est déplacé. Un état mixte (des
// fichiers basculés, d'autres non) est l'état normal d'une coupure et revient
// en arrière. Les copies d'avant sont relues et vérifiées avant tout
// déplacement.
export async function planFilesRevert(
    productRoot,
    journalRoot,
    operations,
    planId,
    ambiguous
) {
    const temporaries = [];
    const reverted = [];
    const directories = [];
    const drifted = [];
    const restored = [];
    for (const [index, operation] of operations.entries()) {
        await inspectProductDirectories(
            productRoot,
            operation,
            planId,
            ambiguous
        );
        for (const [position, file] of operation.files.entries()) {
            const absolute = resolve(productRoot, operation.root, file.path);
            await assertPhysicalPath(absolute, { missing: true });
            temporaries.push(filesTemporary(absolute, planId));
            const state = stateOf(await observe(absolute), file);
            if (state === 'ambiguous')
                drifted.push({
                    tree: operation.root,
                    path: file.path,
                    kind: 'modified',
                });
            else if (state === 'after')
                reverted.push({ index, position, operation, file, absolute });
        }
        for (const [paths, outputs] of [
            [operation.created_directories, directories],
            [operation.removed_directories ?? [], restored],
        ])
            for (const path of paths) {
                const absolute = resolve(productRoot, path);
                await assertPhysicalPath(absolute, { missing: true });
                outputs.push(absolute);
            }
    }
    if (drifted.length > 0)
        ambiguous(`${drifted[0].tree} ${drifted[0].path}`, drifted[0]);
    const actions = [];
    for (const { index, position, operation, file, absolute } of reverted) {
        if (file.before === null) {
            actions.push({ absolute });
            continue;
        }
        let copy;
        try {
            copy = await readFile(
                resolve(journalRoot, filesCopyName(index, position))
            );
        } catch {
            copy = null;
        }
        if (
            copy === null ||
            sha256(copy) !== file.before.sha256 ||
            copy.length !== file.before.bytes
        )
            ambiguous(`${operation.root} ${file.path} journal copy drifted`, {
                tree: operation.root,
                path: file.path,
                kind: 'copy',
            });
        actions.push({
            absolute,
            copy,
            mode: ownedFileMode(atRoot(operation.root, file.path)),
            temporary: filesTemporary(absolute, planId),
        });
    }
    return { temporaries, actions, directories, restored };
}

// Déplacements du retour arrière, chacun atomique et rejouable : temporaires
// retirés ; fichier ajouté supprimé ; fichier remplacé réécrit depuis sa
// copie par un temporaire puis un renommage ; dossier créé retiré s'il est
// vide.
export async function revertFiles({
    temporaries,
    actions,
    directories,
    restored,
}) {
    for (const directory of [...restored].reverse())
        if (!(await pathExists(directory))) {
            await mkdir(directory);
            await syncDirectory(dirname(directory));
        }
    for (const temporary of temporaries)
        if (await pathExists(temporary)) await removeFileAndSync(temporary);
    for (const action of actions)
        if (action.copy === undefined) await removeFileAndSync(action.absolute);
        else {
            await writeDocument(action.temporary, action.copy, action.mode);
            await renameAndSync(action.temporary, action.absolute);
        }
    for (const directory of directories)
        if (
            (await pathExists(directory)) &&
            (await readdir(directory)).length === 0
        ) {
            await rmdir(directory);
            await syncDirectory(dirname(directory));
        }
}

// Fin (phase `verified`) : chaque fichier listé doit être à son après, sinon
// refus nommé ; les temporaires sont retirés.
export async function completeFiles(
    productRoot,
    operations,
    planId,
    ambiguous
) {
    const temporaries = [];
    for (const operation of operations) {
        for (const directory of operation.removed_directories ?? [])
            if (await pathExists(resolve(productRoot, directory)))
                ambiguous(`directory ${directory} not removed`);
        for (const file of operation.files) {
            const absolute = resolve(productRoot, operation.root, file.path);
            await assertPhysicalPath(absolute, { missing: true });
            if (!matches(await observe(absolute), file.after))
                ambiguous(`${operation.root} ${file.path} not swapped`, {
                    tree: operation.root,
                    path: file.path,
                    kind: 'modified',
                });
            temporaries.push(filesTemporary(absolute, planId));
        }
    }
    for (const temporary of temporaries)
        if (await pathExists(temporary)) await removeFileAndSync(temporary);
}

const validArtifact = (artifact) =>
    exactKeys(artifact, ['sha256', 'bytes']) &&
    HEX.test(artifact.sha256 ?? '') &&
    Number.isSafeInteger(artifact.bytes);

function safePath(path) {
    try {
        safeRelativePath(path);
        return true;
    } catch {
        return false;
    }
}

// Opération inscrite au journal, contrôlée à la relecture ; `validRoot` : la
// règle des racines de l'appelant. Les dossiers créés sont dans l'ordre de la
// préparation (le plus profond d'abord, sans doublon) : le retour les retire
// dans cet ordre. Un journal refusé est un état ambigu.
const validDirectories = (value, allowed) =>
    Array.isArray(value) &&
    value.every(
        (path, index) =>
            safePath(path) &&
            allowed(path) &&
            (index === 0 || deeperFirst(value[index - 1], path) < 0)
    );

export function validFilesOperation(operation, validRoot) {
    const product = operation?.root === '.';
    return (
        exactKeys(operation, [
            'root',
            'files',
            'created_directories',
            ...(product ? ['removed_directories'] : []),
        ]) &&
        validRoot(operation.root) &&
        Array.isArray(operation.files) &&
        operation.files.length > 0 &&
        operation.files.every(
            (file) =>
                exactKeys(file, ['path', 'before', 'after']) &&
                safePath(file.path) &&
                (file.before === null || validArtifact(file.before)) &&
                (validArtifact(file.after) ||
                    (product && file.after === null && file.before !== null))
        ) &&
        validDirectories(operation.created_directories, (path) =>
            product
                ? operation.files.some(
                      (file) =>
                          file.before === null &&
                          file.path.startsWith(path + '/')
                  )
                : path.startsWith(`${operation.root}/`)
        ) &&
        (!product ||
            validDirectories(operation.removed_directories, (path) =>
                operation.files.some(
                    (file) =>
                        file.after === null && file.path.startsWith(path + '/')
                )
            ))
    );
}
