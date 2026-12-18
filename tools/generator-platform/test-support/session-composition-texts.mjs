import {
    planExternalActionRequest,
    publishExternalActionRequest,
} from '../core/external-action-request.mjs';
import {
    planExternalPagePlan,
    publishExternalPagePlan,
} from '../core/external-page-plan.mjs';
import { expectedExternalPageCompositionFiles } from '../core/external-page-composition.mjs';
import { sessionApp } from './external-publication-fixture.mjs';
import { writeExternalActionDefinitions } from './external-session-fixture.mjs';

// Rendu réellement destiné à la publication. Seuls les contrôles natifs du
// produit sont remplacés, comme dans le banc de publication extérieure.
export async function sessionComposition(t, profile) {
    const domain = 'observatory';
    const product = await sessionApp(t, domain, undefined, profile);
    const { enter } = await writeExternalActionDefinitions(
        product.root,
        domain
    );
    const page = { ...product.base, pageId: product.input.entryPage.id };
    for (const [plan, publish, options] of [
        [
            planExternalActionRequest,
            publishExternalActionRequest,
            { ...product.base, definitionPath: enter },
        ],
        [planExternalPagePlan, publishExternalPagePlan, page],
    ]) {
        const reviewed = await plan(options);
        await publish(
            { ...options, expectedPlanId: reviewed.plan_id },
            { run: () => undefined }
        );
    }
    const files = await expectedExternalPageCompositionFiles(page);
    return { product, files };
}
