import { interfaceGroups } from '../core/interface-file-types.mjs';
import { posix } from 'node:path';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import {
    appTag,
    INTERFACE_TAG,
    interfaceLibraryName,
    interfaceRoot,
    SOCLE_TAG,
    socleLibraryName,
} from '../core/socle-names.mjs';

export const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const LAYER = { socle: SOCLE_TAG, interface: INTERFACE_TAG };

export const STYLELINT_CONFIG = 'stylelint.config.mjs';
const stylelint = 'stylelint';
export const STYLELINT_BIN = `node_modules/${stylelint}/bin/${stylelint}.mjs`;
export const COMPILED_CONFIG = 'stylelint.compiled.config.mjs';
export const CHECK_STYLES = 'check-interface-styles';
const upFromInterface = posix.relative(interfaceRoot('app'), '.');
export const STYLELINT_CLI = Object.freeze({
    target: 'lint-styles',
    package: stylelint,
    cwd: '{projectRoot}',
    command: `node ${upFromInterface}/${STYLELINT_BIN} "${interfaceGroups.S}" --config ${STYLELINT_CONFIG} --max-warnings=0 --allow-empty-input`,
});
export const INTERFACE_CLIS = Object.freeze([STYLELINT_CLI]);

// L-1 (v5 V5.6) : la cible `check-socle` du socle lance le vérificateur scellé
// du produit ; le `lint` de la coque et celui de l'interface en dépendent
// (v1 § 12.6, v2 R2.4 point 4), en NOMMANT le projet socle de l'appli : la
// forme `^check-socle` suit les arêtes du graphe, et une appli sans session
// n'en a aucune vers son socle (v3 M4 ; mesuré au commit 2, ADR 0105).
const CHECK_MESSAGES = 'check-messages';
const CHECK_SOCLE = 'check-socle';
export const checkSocleDependency = (appName) => ({
    target: CHECK_SOCLE,
    projects: [socleLibraryName(appName)],
});

// Fichier de configuration du projet d'une bibliothèque. Angular : cible
// `typecheck` déclarée (ngc, `strictTemplates`, sans émettre), lancée depuis
// la racine du projet comme la cible inférée qu'elle remplace ; React : la
// cible est inférée par `@nx/js/typescript` (`tsc -p tsconfig.lib.json
// --noEmit`). Cible `test` selon L-5.
export function libraryProject({
    profile,
    appName,
    layer,
    root,
    specs,
    localized,
}) {
    const angular = profile === 'angular-pwa';
    const up = posix.relative(root, '.');
    const targets = {
        lint: {
            ...(layer === 'interface'
                ? {
                      dependsOn: [
                          checkSocleDependency(appName),
                          STYLELINT_CLI.target,
                          CHECK_STYLES,
                          ...(angular && localized
                              ? [
                                    {
                                        target: CHECK_MESSAGES,
                                        projects: [socleLibraryName(appName)],
                                    },
                                ]
                              : []),
                      ],
                  }
                : {}),
            options: { config: 'eslint.config.mjs', 'max-warnings': 0 },
        },
    };
    if (layer === 'interface') {
        targets['lint-advice'] = {
            executor: 'nx:run-commands',
            cache: false,
            options: {
                cwd: '{projectRoot}',
                command: 'node lint-advice.mjs',
            },
        };
        for (const cli of INTERFACE_CLIS) {
            if (Object.hasOwn(targets, cli.target))
                throw new Error('Cible CLI en double : ' + cli.target);
            targets[cli.target] = {
                executor: 'nx:run-commands',
                cache: false,
                dependsOn: [checkSocleDependency(appName)],
                metadata: { cliConsumer: cli.package },
                options: { cwd: cli.cwd, command: cli.command },
            };
        }
        targets[CHECK_STYLES] = {
            executor: 'nx:run-commands',
            cache: false,
            dependsOn: [STYLELINT_CLI.target],
            options: {
                cwd: STYLELINT_CLI.cwd,
                command: `node ${up}/${SIGNATURE_FILES.support}/${CHECK_STYLES}.mjs ${appName} ${profile}`,
            },
        };
    }
    if (layer === 'socle')
        targets[CHECK_SOCLE] = {
            executor: 'nx:run-commands',
            options: {
                // Commit 3 (v2 R2.4 point 4) : le script PAR APPLI.
                command: `node ${SIGNATURE_FILES.support}/check-socle.mjs --app ${appName}`,
            },
        };
    if (angular && localized && layer === 'socle')
        targets[CHECK_MESSAGES] = {
            executor: 'nx:run-commands',
            cache: false,
            options: {
                command: `node ${SIGNATURE_FILES.support}/check-messages.mjs --app ${appName}`,
            },
        };
    if (angular) {
        targets.typecheck = {
            executor: 'nx:run-commands',
            options: {
                command: `node ${up}/node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js -p tsconfig.lib.json --noEmit`,
                cwd: root,
            },
        };
        if (specs)
            // V5.5 : `buildTarget` vise la construction de la COQUE (un autre
            // projet) ; racine et sources sont celles de la bibliothèque.
            targets.test = {
                executor: '@angular/build:unit-test',
                options: {
                    buildTarget: `${appName}:${localized ? 'bundle' : 'build'}:development`,
                    tsConfig: `${root}/tsconfig.spec.json`,
                    runnerConfig: `${SIGNATURE_FILES.support}/angular-unit-test.config.mjs`,
                    watch: false,
                },
            };
    }
    return json({
        name:
            layer === 'socle'
                ? socleLibraryName(appName)
                : interfaceLibraryName(appName),
        $schema: `${up}/node_modules/nx/schemas/project-schema.json`,
        projectType: 'library',
        sourceRoot: `${root}/src`,
        ...(angular ? { prefix: 'app' } : {}),
        ...(layer === 'interface'
            ? { implicitDependencies: [socleLibraryName(appName)] }
            : {}),
        tags: [LAYER[layer], appTag(appName)],
        targets,
    });
}
