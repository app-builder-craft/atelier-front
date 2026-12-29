import { readInputBytes, parseInputJson } from './core/input-limits.mjs';
import { withContractReads } from './core/contract-read-cache.mjs';
import { lstat, realpath } from 'node:fs/promises';
import {
    COMMAND_ERROR_IDS,
    renderSocleErrorTexts,
} from './renderers/socle-error-texts.mjs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import {
    validateBackendContract,
    verifyBackendContractSnapshots,
} from './core/backend-contract.mjs';
import {
    bindRenderedArtifacts,
    buildArtifactPlan,
} from './core/artifact-plan.mjs';
import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import {
    CONTRACT_GRAPH_LIMITS,
    parseContractGraph,
    readActionRequestDefinition,
    actionGraphSnapshotReader,
} from './core/action-request-result-graph.mjs';
import { observationInputPrimitives as observationIO } from './core/runtime-observation-evidence.mjs';
import { canonicalizeGeneratedFiles } from './core/canonicalize-generated.mjs';
import { buildGenerationManifest } from './core/generation-manifest.mjs';
import { typecheckGenerated } from './core/typecheck-generated.mjs';
import { renderAngularActionRequestV2 } from './renderers/angular-action-request-v2-renderer.mjs';
import { renderReactActionRequestV2 } from './renderers/react-action-request-renderer.mjs';
import {
    loadJson,
    repositoryRoot,
    validateJsonSchema,
} from './validate-ir.mjs';

const BACKEND_SCHEMA = new URL(
    './schemas/backend-contract.schema.json',
    import.meta.url
);
const DEFINITION_SCHEMA = new URL(
    './schemas/action-request-definition-v2.schema.json',
    import.meta.url
);
const ANGULAR_PROFILE = new URL(
    './profiles/angular-nx.profile.json',
    import.meta.url
);
// Étape D, commit 12 : profil du rendu React (manifeste de génération).
const REACT_PROFILE = new URL(
    './profiles/react-nx.profile.json',
    import.meta.url
);

function failOnErrors(label, errors) {
    if (errors.length > 0) {
        throw new Error(`${label}:\n${errors.join('\n')}`);
    }
}

function resolveBackendPath(uri, artifactRoot = repositoryRoot) {
    if (typeof uri !== 'string') {
        throw new Error('backend contract uri must be a string');
    }
    const path = resolve(artifactRoot, uri);
    const workspaceRelative = relative(artifactRoot, path);
    if (
        workspaceRelative === '..' ||
        workspaceRelative.startsWith(`..${sep}`) ||
        isAbsolute(workspaceRelative)
    ) {
        throw new Error('backend contract uri must stay inside the workspace');
    }
    return path;
}

async function readBackendDocument(
    uri,
    graphMode = false,
    artifactRoot = repositoryRoot
) {
    const path = resolveBackendPath(uri, artifactRoot);
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.isSymbolicLink()) {
        throw new Error('backend contract must be a regular non-symlink file');
    }
    const [canonicalRoot, canonicalPath] = await Promise.all([
        realpath(artifactRoot),
        realpath(path),
    ]);
    const canonicalRelative = relative(canonicalRoot, canonicalPath);
    if (
        canonicalRelative === '..' ||
        canonicalRelative.startsWith(`..${sep}`) ||
        isAbsolute(canonicalRelative)
    ) {
        throw new Error('backend contract must resolve inside the workspace');
    }
    return graphMode
        ? observationIO.boundedFile(
              canonicalRoot,
              canonicalRelative,
              CONTRACT_GRAPH_LIMITS.documentBytes
          )
        : readInputBytes(canonicalPath);
}

function computeModel(...args) {
    return withContractReads(() => readModel(...args));
}
async function readModel(
    definitionPath,
    definitionDocument,
    artifactRoot = repositoryRoot
) {
    const loaded = await readActionRequestDefinition(
        definitionPath,
        definitionDocument
    );
    const definition = loaded.definition;
    const graphMode = definition.schema_version === '2.1.0';
    if (!graphMode && artifactRoot !== repositoryRoot)
        throw new Error('AR_GRAPH_ROOT_VERSION');
    const [backendSchema, definitionSchema] = await Promise.all([
        loadJson(BACKEND_SCHEMA),
        loadJson(DEFINITION_SCHEMA),
    ]);
    failOnErrors(
        'invalid active action-request definition',
        graphMode
            ? validateJsonSchema(definition, definitionSchema).length
                ? ['AR_GRAPH_SCHEMA']
                : []
            : validateJsonSchema(definition, definitionSchema)
    );
    const backendDocument = await readBackendDocument(
        definition.backend_contract.uri,
        graphMode,
        artifactRoot
    );
    const backendContract = graphMode
        ? parseContractGraph(backendDocument, artifactRoot)
        : parseInputJson(backendDocument, 'backend contract');
    const backendErrors = validateBackendContract(
        backendContract,
        backendSchema
    );
    failOnErrors(
        'invalid active backend contract',
        graphMode && backendErrors.length ? ['AR_GRAPH_BACKEND'] : backendErrors
    );
    const provenanceErrors = await verifyBackendContractSnapshots(
        backendContract,
        artifactRoot,
        graphMode
            ? actionGraphSnapshotReader(backendContract, artifactRoot)
            : undefined
    );
    failOnErrors(
        'invalid active backend provenance',
        graphMode && provenanceErrors.length
            ? ['AR_GRAPH_PROVENANCE']
            : provenanceErrors
    );
    const model = compileActionRequestV2ExecutionModel({
        definition,
        backendContractDocument: backendDocument,
        root: artifactRoot,
        backendContractUri: definition.backend_contract.uri,
    });
    return { definition, model };
}

// Étape D, commit 12 : une matérialisation, deux renderers frères (Angular,
// React) ; mêmes fichiers, mêmes rôles, le profil du rendu au manifeste.
async function materializeTarget(
    model,
    artifactPlan,
    hostBindings,
    {
        typecheck = true,
        localized = false,
        renderOptions,
        render = renderAngularActionRequestV2,
        profileUrl = ANGULAR_PROFILE,
    } = {}
) {
    const profile = await loadJson(profileUrl);
    const rendered = render(model, hostBindings, renderOptions);
    const emitted = localized
        ? renderSocleErrorTexts(
              rendered.files,
              COMMAND_ERROR_IDS,
              render === renderReactActionRequestV2
                  ? '../../../i18n/messages'
                  : undefined
          )
        : rendered.files;
    const files = await canonicalizeGeneratedFiles(emitted);
    const bindings = {
        'src/index.ts': 'public-api',
        [`src/${rendered.actionId}.decoder.ts`]: 'response-decoder',
        [`src/${rendered.actionId}.facade.ts`]: 'execution-controller',
        [`src/${rendered.actionId}.source.ts`]: 'integration-client',
        'src/models.ts': 'domain-model',
        'src/validation.ts': 'input-validator',
    };
    for (const path of Object.keys(files)) {
        // Lot 2, commit 7 : types des modèles du corps et fonctions pures de
        // la requête d'une commande étendue.
        if (
            (path.startsWith('src/response.') ||
                path.startsWith('src/request.')) &&
            path.endsWith('.types.ts')
        )
            bindings[path] = 'domain-model';
        else if (path === `src/${rendered.actionId}.request.ts`)
            bindings[path] = 'integration-client';
        else if (
            path === 'src/response-runtime.ts' ||
            path.startsWith('src/response.')
        )
            bindings[path] = 'response-decoder';
    }
    const bound = bindRenderedArtifacts(artifactPlan, files, bindings);
    if (typecheck) typecheckGenerated(bound.files, profile.id, repositoryRoot);
    return {
        ...rendered,
        ...bound,
        manifest: buildGenerationManifest(model, artifactPlan, profile, bound),
    };
}

// X2 : sortie destinée à un produit extérieur. Les liaisons d'hôte dépendent
// du service du modèle compilé ; le typage est fait par le compilateur du
// produit sur son candidat de publication, jamais par celui de l'atelier.
// Étape D, commit 12 : `target` choisit le renderer frère (Angular, React).
async function computeExternalActionRequestTarget(
    {
        definitionPath,
        definitionDocument,
        artifactRoot,
        hostBindings,
        localized,
        opensSession,
        clientFailureBodies,
    },
    target
) {
    const { definition, model } = await computeModel(
        definitionPath,
        definitionDocument,
        artifactRoot
    );
    if (model.schema_version !== '1.1.0')
        throw new Error('AR_GRAPH_ROOT_VERSION');
    // Publié avec le modèle : la composition rend la même commande.
    if (await opensSession?.(model))
        model.actions[0].transport.response_reading = 'session';
    const artifactPlan = buildArtifactPlan(
        model,
        'action-request-execution-model'
    );
    return {
        definition,
        model,
        artifactPlan,
        ...(await materializeTarget(
            model,
            artifactPlan,
            hostBindings(model),
            // X4-sécurité-3, G3 : même option que la composition extérieure.
            {
                typecheck: false,
                localized,
                renderOptions: {
                    allowCallerDeclaredInvalidation: true,
                    deferServiceAddress: true,
                    clientFailureBodies,
                },
                ...target,
            }
        )),
    };
}

export const computeExternalAngularActionRequestTarget = (options) =>
    computeExternalActionRequestTarget(options, {});

// Étape D, commit 12 : la commande React d'un produit extérieur (socle
// React), mêmes entrées et même retour que la cible Angular.
export const computeExternalReactActionRequestTarget = (options) =>
    computeExternalActionRequestTarget(options, {
        render: renderReactActionRequestV2,
        profileUrl: REACT_PROFILE,
    });
