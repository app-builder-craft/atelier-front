// Interface libre (ADR 0118) : ce qu'`update-app` pose dans l'interface d'une
// application créée avant son cadre. Le modèle arrive en entier, dans la même
// transaction que la coque qui le monte, ou rien ne change. Un cadre présent
// n'est jamais touché. La page de connexion par code, que la coque dessinait,
// n'était qu'une amorce d'attente dans l'interface : le modèle la remplace, et
// une page écrite par l'application est refusée, jamais écrasée.
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import {
    assertPhysicalPath,
    externalFailure,
    pathExists,
} from './external-application-paths.mjs';
import { sha256 } from './generation-manifest.mjs';
import {
    INTERFACE_FRAME_DIR,
    interfaceRoot,
    SOCLE_FRAME_DIR,
    socleRoot,
} from './socle-names.mjs';

// Le titre de l'amorce Angular est celui de la conception du jour où elle a été
// posée ; tout le reste est fixe.
const neutral = (path, content) =>
    path.endsWith('.html')
        ? content.replace(/(<h1[^>]*>)[^<]*(<\/h1>)/, '$1$2')
        : content;

export async function planFrameSeeds({
    productRoot,
    appName,
    inventory,
    seeds: rendered,
    pending = {},
}) {
    const ui = interfaceRoot(appName);
    const engine = `${socleRoot(appName)}/${SOCLE_FRAME_DIR}/`;
    const had = (module) =>
        [...inventory.keys()].some((path) =>
            path.startsWith(`${engine}${module}.`)
        );
    const present = async (path) => {
        const absolute = resolve(productRoot, path);
        await assertPhysicalPath(absolute, { missing: true });
        return pathExists(absolute);
    };
    const under = (folder) =>
        Object.entries(rendered).filter(([path]) =>
            path.startsWith(`${folder}/`)
        );
    const seeds = {};
    const replaced = [];
    // Déjà reçu : seule une absence complète le rend, un fichier manquant est
    // une faute de l'application, que le rapport de l'interface nomme.
    const frame = `${ui}/${INTERFACE_FRAME_DIR}`;
    if (!had('frame'))
        for (const [path, content] of under(frame)) {
            if (await present(path))
                externalFailure(`UPDATE_SEED_PATH_TAKEN ${path}`);
            seeds[path] = content;
        }
    else if (!(await present(frame)))
        Object.assign(seeds, Object.fromEntries(under(frame)));
    const [first] = Object.keys(pending);
    if (first === undefined) return { seeds, replaced };
    const page = dirname(first);
    if (!(await present(page)))
        Object.assign(seeds, Object.fromEntries(under(page)));
    else if (!had('sign-in'))
        for (const [path, content] of under(page)) {
            if (await present(path)) {
                const current = await readFile(
                    resolve(productRoot, path),
                    'utf8'
                );
                if (
                    !Object.hasOwn(pending, path) ||
                    neutral(path, current) !== neutral(path, pending[path])
                )
                    externalFailure(
                        `UPDATE_SIGN_IN_PAGE_TAKEN ${path} ; la page de connexion par code vient maintenant du modèle : déplacer les fichiers de ce dossier, puis refaire le plan`
                    );
                replaced.push({ path, sha256: sha256(current) });
            }
            seeds[path] = content;
        }
    return { seeds, replaced };
}
