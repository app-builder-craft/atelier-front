// Lot 2, étape D, commit 14 (v1 § 5 ligne 9, § 12.14 ligne 10 et § 12.10) :
// preuve de SORTIE du socle séparé, dans les DEUX piles, sur un produit
// INSTALLÉ de la preuve native (outils du produit, confinés). Pour chaque
// coque du produit, chaque mutation est posée, le contrôle natif ROUGIT avec
// son diagnostic, puis l'arbre est rétabli et le contrôle reverdit
// (`fileMutation`) :
// - fichier du socle MODIFIÉ hors du générateur : `lint` de la coque ROUGE
//   (`check-socle`, dont dépend le `lint`) ;
// - fichier AJOUTÉ au socle : `lint` de la coque ROUGE ;
// - page de l'interface qui importe la coque, ou l'interne du socle, par un
//   chemin relatif : `lint` de l'interface ROUGE (frontières natives de Nx) ;
// - import profond par l'alias du socle : compilation ROUGE (TS2307), en
//   Angular (ngc) comme en React (tsc).
// La page de référence ACCEPTÉE par l'API publique (construction, `lint`,
// vérification de types) est prouvée par `check-session-browser.mjs`.
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { posix, resolve } from 'node:path';

import { pathExists } from '../core/external-application-paths.mjs';
import { SOCLE_ENTRY, socleRoot } from '../core/socle-names.mjs';
import { fileMutation } from './external-application-checks.mjs';
import {
    compilerArguments,
    confinedNode,
    record,
    targetArguments,
} from './external-application-runtime.mjs';

export const SOCLE_REFUSALS = Object.freeze({
    modified:
        /Fichier possédé modifié hors du générateur : libs\/[a-z0-9-]+-socle\/src\/index\.ts/,
    added: /Fichier ajouté hors du générateur : libs\/[a-z0-9-]+-socle\/src\/ajout-hors-generateur\.ts/,
    relative:
        /Projects cannot be imported by a relative or absolute path|Imports of apps are forbidden/,
    deep: /TS2307/,
});

// Fichier ajouté : absent avant, écrit, contrôle ROUGE, retiré, contrôle vert.
async function addedFile(session, product, path, content, run, diagnostic) {
    const target = resolve(product, path);
    assert.equal(await pathExists(target), false, `déjà présent : ${path}`);
    const label = `ajout/${path}`;
    record(session, `${label}/before`, await run());
    let failure;
    try {
        await writeFile(target, content, { flag: 'wx' });
        record(session, `${label}/red`, await run(), {
            negative: true,
            diagnostic,
        });
    } catch (error) {
        failure = error;
    } finally {
        await rm(target, { force: true });
    }
    record(session, `${label}/restored`, await run());
    await session.save();
    if (failure) throw failure;
}

// Amorce de page de l'interface du plan (chemin relatif au produit).
const interfacePage = (plan) =>
    Object.keys(plan.seeds ?? {}).find((path) =>
        path.endsWith(
            plan.profile === 'angular-pwa' ? '/page.component.ts' : '/page.tsx'
        )
    );

export async function qualifySocleRefusals(session, product, plan) {
    const app = plan.app_name;
    const angular = plan.profile === 'angular-pwa';
    const coqueLint = () =>
        confinedNode(session, product, targetArguments(plan, 'lint'));
    const interfaceLint = () =>
        confinedNode(
            session,
            product,
            targetArguments(plan, 'lint', `${app}-interface`)
        );
    const compile = () =>
        confinedNode(session, product, compilerArguments(plan));
    const entry = `${socleRoot(app)}/${SOCLE_ENTRY}`;
    await fileMutation(
        session,
        product,
        entry,
        (value) => `${value}// retouche hors du générateur\n`,
        coqueLint,
        SOCLE_REFUSALS.modified
    );
    await addedFile(
        session,
        product,
        `${socleRoot(app)}/src/ajout-hors-generateur.ts`,
        'export const ajout = 1;\n',
        coqueLint,
        SOCLE_REFUSALS.added
    );
    const page = interfacePage(plan);
    assert.ok(page, `${app} : amorce de page absente`);
    const from = posix.dirname(page);
    const coqueMain = `apps/${app}/src/${angular ? 'main.ts' : 'main.tsx'}`;
    assert.ok(await pathExists(resolve(product, coqueMain)), coqueMain);
    for (const [target, label] of [
        [coqueMain.replace(/\.tsx?$/, ''), 'coque'],
        [entry.replace(/\.ts$/, ''), 'interne du socle'],
    ])
        await fileMutation(
            session,
            product,
            page,
            (value) =>
                `import '${posix.relative(from, target)}'; // ${label}\n${value}`,
            interfaceLint,
            SOCLE_REFUSALS.relative
        );
    await fileMutation(
        session,
        product,
        page,
        (value) => `import '@socle/${app}/src/index';\n${value}`,
        compile,
        SOCLE_REFUSALS.deep
    );
    // L'amorce est rétablie à l'octet (fileMutation le vérifie) ; le socle aussi.
    assert.equal(
        await readFile(resolve(product, entry), 'utf8'),
        plan.files[entry],
        'socle non rétabli'
    );
}
