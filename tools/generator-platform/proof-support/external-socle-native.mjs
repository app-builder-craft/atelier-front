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
//   Angular (ngc) comme en React (tsc) ; en React, la cible `typecheck` de
//   l'interface ROUGIT aussi (v1 § 12.10, avis 10).
// Les mutations de la page (`pageMutations`) sont aussi jouées, avec les
// outils natifs INSTALLÉS et leurs sorties réelles, par le test léger
// `external-socle-native.test.mjs` : chaque motif y est éprouvé sur la
// sortie du contrôle qui doit le produire.
// La page de référence ACCEPTÉE par l'API publique (construction, `lint`,
// vérification de types) est prouvée par `check-session-browser.mjs`.
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { posix, resolve } from 'node:path';

import { pathExists } from '../core/external-application-paths.mjs';
import {
    SOCLE_ENTRY,
    interfaceRoot,
    socleAlias,
    socleCoqueAlias,
    socleRoot,
} from '../core/socle-names.mjs';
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
    // TS2307 et le spécifieur profond lui-même, jamais un autre module.
    deep: /error TS2307: Cannot find module '@socle\/[a-z0-9-]+\/src\/index'/,
});

// Import PROFOND par l'alias du socle, sous la forme d'un vrai import d'API :
// il LIE le module (espace de noms, utilisé). Un import à effet de bord seul
// (`import '…';`) ne donne pas TS2307 : TypeScript 6.0 rend alors TS2882
// (`noUncheckedSideEffectImports`, vrai par défaut), mesuré par la CI d'af
// #48 sur 1b1ddb02.
export const deepAliasImport = (app) => (value) =>
    `import * as socleProfond from '@socle/${app}/src/index';\n${value}\nvoid socleProfond;\n`;

// Mutations de la page de l'interface : SOURCE UNIQUE de la preuve (CI) et
// de son test léger. `oracle` nomme le contrôle natif qui doit ROUGIR :
// - imports RELATIFS de la coque, puis de l'interne du socle : `lint` de
//   l'interface (`interface-lint`) ;
// - import PROFOND par l'alias : compilation de la coque (`compile`, ngc ou
//   tsc) ; en React, aussi la cible `typecheck` de l'interface
//   (`interface-typecheck`, v1 § 12.10 avis 10 : « pas seulement par le
//   build Vite »).
export function pageMutations(app, profile, page) {
    const angular = profile === 'angular-pwa';
    const from = posix.dirname(page);
    const relativeImport = (target, label) => (value) =>
        `import '${posix.relative(from, target)}'; // ${label}\n${value}`;
    const deep = deepAliasImport(app);
    const preference = (specifier) => (value) =>
        `import { setPreference } from '${specifier}';\n${value}\nvoid setPreference;\n`;
    return [
        {
            oracle: 'interface-lint',
            transform: relativeImport(
                coqueMain(app, profile).replace(/\.tsx?$/, ''),
                'coque'
            ),
            diagnostic: SOCLE_REFUSALS.relative,
            workspaceDiagnostic:
                /Échec du contrat workspace : Import relatif inter-projets/,
        },
        {
            oracle: 'interface-lint',
            transform: relativeImport(
                socleEntry(app).replace(/\.ts$/, ''),
                'interne du socle'
            ),
            diagnostic: SOCLE_REFUSALS.relative,
            workspaceDiagnostic:
                /Échec du contrat workspace : Import relatif inter-projets/,
        },
        { oracle: 'compile', transform: deep, diagnostic: SOCLE_REFUSALS.deep },
        {
            oracle: 'interface-typecheck',
            transform: preference(socleAlias(app)),
            diagnostic:
                /error TS2305: Module .* has no exported member 'setPreference'/,
        },
        {
            oracle: 'interface-typecheck',
            transform: preference(socleCoqueAlias(app)),
            diagnostic:
                /error TS2307: Cannot find module '@socle-coque\/[a-z0-9-]+'/,
        },
        {
            oracle: 'interface-lint',
            transform: preference(socleCoqueAlias(app)),
            diagnostic: /no-restricted-imports/,
            workspaceDiagnostic:
                /Échec du contrat workspace : Alias hors projet/,
        },
        ...(angular
            ? []
            : [
                  {
                      oracle: 'interface-typecheck',
                      transform: deep,
                      diagnostic: SOCLE_REFUSALS.deep,
                  },
              ]),
    ];
}

// Entrée de la coque et entrée publique du socle d'une appli.
const coqueMain = (app, profile) =>
    `apps/${app}/src/${profile === 'angular-pwa' ? 'main.ts' : 'main.tsx'}`;
const socleEntry = (app) => `${socleRoot(app)}/${SOCLE_ENTRY}`;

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
export const interfacePage = (plan) =>
    Object.keys(plan.seeds ?? {}).find((path) =>
        path.endsWith(
            plan.profile === 'angular-pwa' ? '/page.component.ts' : '/page.tsx'
        )
    );

export async function qualifySocleRefusals(session, product, plan) {
    const app = plan.app_name;
    const coqueLint = () =>
        confinedNode(session, product, targetArguments(plan, 'lint'));
    const interfaceTarget = (target) => () =>
        confinedNode(
            session,
            product,
            targetArguments(plan, target, `${app}-interface`)
        );
    const oracles = {
        'interface-lint': interfaceTarget('lint'),
        'interface-typecheck': interfaceTarget('typecheck'),
        compile: () => confinedNode(session, product, compilerArguments(plan)),
    };
    const entry = socleEntry(app);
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
    // Contrairement au banc léger lié, ce lint inclut check-socle. Exiger
    // le diagnostic du contrat lui-même, avant la validation ESLint.
    await addedFile(
        session,
        product,
        interfaceRoot(app) + '/src/forge.js',
        "export const modules=import.meta.glob('../../" +
            app +
            "-socle/src/session/operation-access.ts',{eager:true});\n",
        oracles['interface-lint'],
        /Échec du contrat workspace : import.meta interdit dans une interface/
    );
    const page = interfacePage(plan);
    assert.ok(page, `${app} : amorce de page absente`);
    const main = coqueMain(app, plan.profile);
    assert.ok(await pathExists(resolve(product, main)), main);
    for (const {
        oracle,
        transform,
        diagnostic,
        workspaceDiagnostic,
    } of pageMutations(app, plan.profile, page)) {
        assert.ok(Object.hasOwn(oracles, oracle), `oracle inconnu : ${oracle}`);
        await fileMutation(
            session,
            product,
            page,
            transform,
            oracles[oracle],
            workspaceDiagnostic ?? diagnostic
        );
    }
    // L'amorce est rétablie à l'octet (fileMutation le vérifie) ; le socle aussi.
    assert.equal(
        await readFile(resolve(product, entry), 'utf8'),
        plan.files[entry],
        'socle non rétabli'
    );
}
