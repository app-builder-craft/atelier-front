// Moteur, modèle et coque du cadre (interface libre), rendus en mémoire pour
// les tests qui n'ont pas besoin d'un produit.
import { frameContent } from '../renderers/frame-content.mjs';
import { angularFrameEngine } from '../renderers/frame-engine-angular.mjs';
import { reactFrameEngine } from '../renderers/frame-engine-react.mjs';
import { angularFrameModel } from '../renderers/frame-model-angular.mjs';
import { reactFrameModel } from '../renderers/frame-model-react.mjs';
import { frameShell } from '../renderers/frame-shell.mjs';
import { coqueSpecifiers } from '../renderers/external-product-layout.mjs';

export function renderFrameFiles(stack, design, challenge, app = 'app') {
    const angular = stack === 'angular';
    const content = frameContent({
        design,
        experience: design.experiences[0],
        challenge,
    });
    const aliases = coqueSpecifiers(app);
    return {
        engine: (angular ? angularFrameEngine : reactFrameEngine)(content),
        model: (angular ? angularFrameModel : reactFrameModel)(
            content,
            aliases
        ),
        shell: frameShell(
            angular ? 'angular-pwa' : 'react-spa',
            content,
            {},
            aliases
        ),
    };
}
