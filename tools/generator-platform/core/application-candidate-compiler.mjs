import { mkdir, mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { assertPhysicalPath } from './external-application-paths.mjs';
import {
    interfaceRoot,
    LIBS_ROOT,
    ROOT_PATH_ALIASES,
    SOCLE_ENTRY,
    socleAlias,
    socleClientPattern,
    SOCLE_CLIENT_DIR,
    socleRoot,
} from './socle-names.mjs';

async function removeEmptyDirectory(path) {
    try {
        await rmdir(path);
    } catch (error) {
        if (!['ENOENT', 'ENOTEMPTY'].includes(error?.code)) throw error;
    }
}

// Before publication the interface can already import the public socle API.
// Point that one alias at the staged socle without changing either sealed tree.
export async function compileLibraryCandidates(plan, trees, run, installedBin) {
    const angular = plan.profile === 'angular-pwa';
    const socle = trees.find((tree) => tree.root === socleRoot(plan.app_name));
    for (const tree of trees) {
        if (!tree.root.startsWith(LIBS_ROOT + '/')) continue;
        const compiler = installedBin(
            plan,
            angular ? '@angular/compiler-cli' : 'typescript',
            angular ? 'ngc' : 'tsc'
        );
        const project = resolve(
            tree.parent,
            tree.candidate,
            'tsconfig.lib.json'
        );
        const compile = (config) =>
            run(
                process.execPath,
                [compiler, '-p', config, '--noEmit'],
                plan.root
            );
        if (tree.root !== interfaceRoot(plan.app_name) || !socle) {
            await compile(project);
            continue;
        }
        const temporaryRoot = resolve(plan.root, 'tmp');
        await assertPhysicalPath(temporaryRoot, { missing: true });
        const created = await mkdir(temporaryRoot, { recursive: true });
        await assertPhysicalPath(temporaryRoot);
        const scratch = await mkdtemp(
            resolve(temporaryRoot, 'candidate-compiler-')
        );
        try {
            // La racine du produit change lors du montage du compilateur.
            // TypeScript résout extends et les alias depuis ce fichier temporaire.
            const fromConfig = (path) =>
                relative(scratch, path).split(sep).join('/');
            const paths = Object.fromEntries(
                Object.entries(ROOT_PATH_ALIASES).map(([alias, targets]) => [
                    alias,
                    targets.map((target) =>
                        fromConfig(resolve(plan.root, target))
                    ),
                ])
            );
            paths[socleClientPattern(plan.app_name)] = [
                fromConfig(
                    resolve(
                        socle.parent,
                        socle.candidate,
                        SOCLE_CLIENT_DIR,
                        '*'
                    )
                ),
            ];
            paths[socleAlias(plan.app_name)] = [
                fromConfig(resolve(socle.parent, socle.candidate, SOCLE_ENTRY)),
            ];
            const config = resolve(scratch, 'tsconfig.lib.json');
            await writeFile(
                config,
                JSON.stringify({
                    extends: fromConfig(project),
                    compilerOptions: { paths },
                }) + '\n',
                { flag: 'wx' }
            );
            await compile(config);
        } finally {
            await rm(scratch, { recursive: true, force: true });
            if (created) await removeEmptyDirectory(temporaryRoot);
        }
    }
}
