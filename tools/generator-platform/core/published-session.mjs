import { operationDeclaration } from '../renderers/session-operation-access.mjs';
import { sessionRenderConfiguration } from './application-design-session.mjs';
import { parseInputJson } from './input-limits.mjs';
import { bindSessionProtocols } from './session-protocol.mjs';
import { posix } from 'node:path';
import { assertApplicationSources } from './application-sources.mjs';
import {
    externalFailure,
    readProductFile,
} from './external-application-paths.mjs';
import { sha256 } from './generation-manifest.mjs';
import {
    ACTION_REQUEST_TOOL,
    LIST_QUERY_TOOL,
    actionExecutionModelPath,
    queryExecutionModelPath,
} from './external-publication-paths.mjs';

// Au plan de mise à jour le manifeste de référence est celui du nouveau
// rendu. Pour une publication isolée, c'est celui du produit scellé.
async function publishedSession(app) {
    const { manifest, productRoot } = app;
    const sources = assertApplicationSources(manifest);
    const read = async (path, genre) => {
        const sealed = sources.find(
            (entry) => entry.path === path && entry.genre === genre
        );
        if (!sealed) externalFailure('SESSION_OPERATION_SOURCE');
        const bytes = await readProductFile(productRoot, path);
        if (bytes.length !== sealed.bytes || sha256(bytes) !== sealed.sha256)
            externalFailure('SESSION_OPERATION_STALE');
        return bytes;
    };
    const design = parseInputJson(
        await read(manifest.design_ref.path, 'design'),
        'design'
    );
    await bindSessionProtocols(design, (path) => read(path, 'protocol'));
    const experiences = design.experiences.filter(
        (e) => e.id === manifest.experience_id
    );
    if (experiences.length !== 1 || !experiences[0].session)
        externalFailure('SESSION_OPERATION_EXPERIENCE');

    return {
        design,
        config: sessionRenderConfiguration(design, experiences[0]),
    };
}
async function sessionOperations(app) {
    const { config } = await publishedSession(app);
    const operations = new Map();
    for (const entry of config.protected_operations) {
        const key = operationKey(entry);
        operations.set(key, operations.has(key) ? null : entry);
    }
    return operations;
}

// La commande qui ouvre une session directe. Avec un défi, la coque l'appelle
// et la lit elle-même.
export async function opensSession(app, { backend_contract, actions }) {
    const { design, config } = await publishedSession(app);
    if (config.challenge) return false;
    const { page_id, action_id } = config.producer;
    const { operation_ref } = design.pages
        .find(({ id }) => id === page_id)
        .actions.find(({ id }) => id === action_id);
    return (
        operation_ref.contract_id === backend_contract.id &&
        operation_ref.operation_id === actions[0].transport.operation_id
    );
}

const operationKey = (entry) =>
    JSON.stringify([entry.contract_id, entry.operation_id]);
function assertCoverage(operations, declaration, reason) {
    const found = operations.get(operationKey(declaration));
    if (
        !found ||
        Object.entries(declaration).some(([key, value]) => found[key] !== value)
    )
        externalFailure(reason);
}

export async function assertPublishedOperation(app, contract, operation) {
    const declaration = operationDeclaration(contract, operation);
    if (declaration)
        assertCoverage(
            await sessionOperations(app),
            declaration,
            'SESSION_OPERATION_UNDECLARED'
        );
}

// Les commandes et lectures autonomes restent dans le socle après update-app.
// Relire leurs modèles dans les octets vérifiés par ownedFiles, sans analyser
// le TypeScript généré. Le contrôle précède la construction de la transaction.
export async function assertRetainedOperations(app, current, writers) {
    const name = app.manifest.app_name;
    let operations;
    for (const [path, writer] of writers) {
        if (writer !== ACTION_REQUEST_TOOL && writer !== LIST_QUERY_TOOL)
            continue;
        const action = writer === ACTION_REQUEST_TOOL;
        const modelPath = action
            ? actionExecutionModelPath
            : queryExecutionModelPath;
        if (path !== modelPath(name, posix.basename(posix.dirname(path))))
            continue;
        const model = parseInputJson(Buffer.from(current[path]), 'model');
        const entries = action ? model.actions : model.queries;
        if (entries?.length !== 1)
            externalFailure('UPDATE_SESSION_MODEL_INVALID ' + path);
        const declaration = operationDeclaration(
            model.backend_contract,
            entries[0]
        );
        if (!declaration) continue;
        operations ??= await sessionOperations(app);
        assertCoverage(
            operations,
            declaration,
            'UPDATE_SESSION_OPERATION_UNDECLARED ' + name + ' ' + path
        );
    }
}
