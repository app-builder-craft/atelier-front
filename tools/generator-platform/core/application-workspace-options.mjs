import {
    externalFailure,
    readProductFile,
} from './external-application-paths.mjs';

export function normalizeWorkspaceOptions(options) {
    if (
        !Array.isArray(options.profiles) ||
        !options.profiles.length ||
        new Set(options.profiles).size !== options.profiles.length ||
        options.profiles.some(
            (profile) => !['angular-pwa', 'react-spa'].includes(profile)
        )
    )
        externalFailure('explicit unique profiles required');
    if (
        !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(
            options.githubRepository ?? ''
        ) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(options.reviewOwner ?? '')
    )
        externalFailure('GitHub repository and review owner required');
    return [...options.profiles].sort();
}

export async function manifestSchema(toolsRoot) {
    return JSON.parse(
        (
            await readProductFile(
                toolsRoot,
                'tools/generator-platform/schemas/application-workspace-manifest.schema.json'
            )
        ).toString('utf8')
    );
}
