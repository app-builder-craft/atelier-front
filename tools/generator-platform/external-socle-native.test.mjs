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
// - un import profond se lit TS2307.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

import { renderApplicationWorkspace } from './renderers/application-workspace-renderer.mjs';
import { SOCLE_REFUSALS } from './proof-support/external-socle-native.mjs';
import { sourceToolchain } from './core/application-workspace-toolchain.mjs';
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
        "error TS2307: Cannot find module '@socle/app/src/index'",
        SOCLE_REFUSALS.deep
    );
});
