import { appManifestPath } from '../renderers/external-product-layout.mjs';
import { SIGNATURE_FILES } from './atelier-signature.mjs';
import { assertSourceWeight } from './external-application-paths.mjs';
import { createHash } from 'node:crypto';
import { socleRoot, coqueRoot } from './socle-names.mjs';
import { verifyApplicationOwnership } from './application-ownership.mjs';

export function expectedSocleSources(manifest, workspaceId, files) {
    verifyApplicationOwnership(manifest, workspaceId);
    const prefix = socleRoot(manifest.app_name) + '/';
    const expected = new Map();
    for (const file of manifest.generated_files) {
        if (!file.path.startsWith(prefix) || !Object.hasOwn(files, file.path))
            continue;
        const digest = createHash('sha256')
            .update(files[file.path])
            .digest('hex');
        if (digest !== file.sha256)
            throw new Error('generated source differs from its plan');
        expected.set(file.path, digest);
    }
    return expected;
}

export function checkPlannedSourceWeight(plan) {
    const manifest = JSON.parse(plan.files[appManifestPath(plan.app_name)]);
    return assertSourceWeight(
        plan.root,
        expectedSocleSources(
            manifest,
            plan.workspace.manifest.workspace_id,
            plan.files
        )
    );
}
export function checkUpdatedSourceWeight(plan, apps) {
    const entries = new Map();
    for (const app of apps) {
        const tree = app.trees.find(
            (tree) => tree.root === coqueRoot(app.app_name)
        );
        const manifest = JSON.parse(tree.files[SIGNATURE_FILES.appManifest]);
        for (const [path, hash] of expectedSocleSources(
            manifest,
            plan.workspace.manifest.workspace_id,
            app.product
        ))
            entries.set(path, hash);
    }
    return assertSourceWeight(plan.productRoot, entries);
}
