import { absentTextBindingError } from './absent-text.mjs';
import {
    queryBindingModelId,
    resolveBindingSegment,
    resolveListCollection,
} from './list-query-collection.mjs';
import {
    isPointerList,
    isPointerPage,
    isPointerRecord,
    pointerTokens,
    resolveObjectResult,
    resolvePointerRecord,
    resolvePointerRows,
} from './list-query-entity.mjs';

export function resolveDataBindingSourceModel({
    binding,
    responseModelId,
    resolveModel,
    path,
    errors,
}) {
    let model = resolveModel(responseModelId);
    const sourcePath = binding.source_path ?? [];
    if (sourcePath.length === 0) {
        if (responseModelId !== binding.model_id) {
            errors.push(`${path}.model_id: does not match response body model`);
            return undefined;
        }
        return model;
    }

    for (const [index, segment] of sourcePath.entries()) {
        const segmentPath = `${path}.source_path[${index}]`;
        if (model?.kind !== 'object') {
            errors.push(`${segmentPath}: cannot traverse a non-object model`);
            return undefined;
        }
        const field = model.fields.find(
            (candidate) => candidate.name === segment
        );
        if (!field) {
            errors.push(`${segmentPath}: unresolved field ${segment}`);
            return undefined;
        }
        // D-X5-1 : un champ d'éléments en ligne termine le chemin sur son
        // modèle élément, par le résolveur unique.
        const segmentModel = resolveBindingSegment(resolveModel, field);
        if (segmentModel.error) {
            errors.push(`${segmentPath}: ${segmentModel.error}`);
            return undefined;
        }
        if (segmentModel.last && index !== sourcePath.length - 1) {
            errors.push(`${segmentPath}: inline items must end the path`);
            return undefined;
        }
        model = segmentModel.model;
        if (!model) {
            errors.push(
                `${segmentPath}: unresolved model ${field.type.model_id}`
            );
            return undefined;
        }
    }
    if (model.id !== binding.model_id) {
        errors.push(
            `${path}.model_id: does not match source_path terminal model`
        );
        return undefined;
    }
    return model;
}

// Chemin des lignes ou de la fiche dans le modèle de réponse : le champ d'une
// page à plat, ou les segments du pointeur d'une lecture désignée.
function rowsPath(result) {
    if (isPointerPage(result) || isPointerList(result))
        return pointerTokens(result.items_pointer);
    if (isPointerRecord(result)) return pointerTokens(result.record_pointer);
    return result.kind === 'page' ? [result.items_field] : [];
}

// Règle UNIQUE d'une liaison de lecture : ce que la lecture rend (statut,
// modèle, chemin des lignes), connu du plan par la lecture publiée et de la
// conception par le contrat.
function assertReadBinding(binding, { status, modelId, path }, fail) {
    if (binding.response_status !== status)
        fail(`${binding.id} response status differs from its query primitive`);
    if (binding.model_id !== modelId)
        fail(`${binding.id} response model differs from its query primitive`);
    const expected = JSON.stringify(path);
    if (JSON.stringify(binding.source_path ?? []) !== expected)
        fail(
            `${binding.id} source path differs from its query primitive; ${path.length ? `write source_path: ${expected}` : 'remove source_path'}`
        );
    if (binding.field_names?.length > 0)
        fail(
            `${binding.id} cannot select fields directly from a list response; write field_names: []`
        );
}

// Règle UNIQUE d'une liaison de commande : son résultat entier.
function assertResultBinding(binding, { status, modelId }, fail) {
    // Lot 2, commit 7 (L-7-4) : un succès sans corps n'a rien à montrer.
    if (modelId === null)
        fail(`${binding.id} binds the result of a command without result`);
    if ((binding.source_path ?? []).length > 0)
        fail(`${binding.id} action result cannot declare a source path`);
    if (binding.response_status !== status)
        fail(`${binding.id} response status differs from its action primitive`);
    if (binding.model_id !== modelId)
        fail(`${binding.id} response model differs from its action primitive`);
}

export function assertQueryOutputBinding(binding, operation, fail) {
    const { transport } = operation;
    assertReadBinding(
        binding,
        {
            status: transport.success_response_status,
            modelId: queryBindingModelId(operation),
            path: rowsPath(transport.result),
        },
        fail
    );
}

export function assertActionOutputBinding(binding, operation, fail) {
    const { transport, result_model: result } = operation;
    assertResultBinding(
        binding,
        {
            status: transport.success_response_status,
            modelId: result === null ? null : transport.response_model_id,
        },
        fail
    );
}

// Le seul nœud (chargement ou commande) qui produit la donnée d'une liaison.
// `producers` : `{ identity, … }`, l'opération de chaque nœud de la page.
export function bindingProducer(binding, producers, fail) {
    const identity = `${binding.operation_ref.contract_id}:${binding.operation_ref.operation_id}`;
    const matches = producers.filter((entry) => entry.identity === identity);
    if (matches.length === 0)
        fail(`${binding.id} has no producer node for ${identity}`);
    if (matches.length > 1)
        fail(
            `${binding.id} has ambiguous producer nodes for ${identity}; application-design must name producer_node_id`
        );
    return matches[0];
}

// Producteurs d'une page de la conception : ses chargements et ses commandes.
export function pageProducers(page) {
    const producer = (kind) => (entry) => ({
        kind,
        identity: `${entry.operation_ref?.contract_id}:${entry.operation_ref?.operation_id}`,
    });
    return [
        ...(page.loads ?? []).map(producer('query')),
        ...(page.actions ?? [])
            .filter((action) => action.kind === 'backend')
            .map(producer('command')),
    ];
}

// Liaison jugée à la CONCEPTION, avant toute lecture ou commande publiée
// (F11). Ce que l'opération pourra rendre est déduit du contrat par les
// résolveurs de la lecture, puis jugé par les règles du plan de page : une
// liaison que le plan refusera toujours n'est jamais admise ici. Ce que seule
// la lecture décide (ses champs lus, donc un texte d'absence requis) reste au
// plan. Rend le refus, ou `undefined`.
class DesignBindingRefusal extends Error {}
export function designBindingError({
    binding,
    operation,
    producers,
    resolveModel,
}) {
    const fail = (message) => {
        throw new DesignBindingRefusal(message);
    };
    const successes = operation.responses.filter(
        (entry) => entry.outcome === 'success'
    );
    const { status, body } =
        successes.find((entry) => entry.status === binding.response_status) ??
        successes[0] ??
        {};
    const modelId = body?.model_id ?? null;
    try {
        const { kind } = bindingProducer(binding, producers, fail);
        if (kind === 'command')
            assertResultBinding(binding, { status, modelId }, fail);
        // Hors d'un succès du contrat, le statut refuse seul.
        else if (binding.response_status !== status)
            assertReadBinding(binding, { status }, fail);
        else
            assertReadBinding(
                binding,
                {
                    status,
                    ...readRows(binding, modelId, resolveModel, fail),
                },
                fail
            );
        const absent = absentTextBindingError(binding, kind);
        if (absent) fail(absent);
    } catch (error) {
        if (error instanceof DesignBindingRefusal) return error.message;
        throw error;
    }
    return undefined;
}

// Ce qu'une lecture peut rendre pour cette liaison : la fiche ou les lignes au
// chemin déclaré, la liste entière ou la fiche entière.
function readRows(binding, modelId, resolveModel, fail) {
    const path = binding.source_path ?? [];
    const model = resolveModel(modelId);
    const record = path.length
        ? resolvePointerRecord(resolveModel, model, path)
        : resolveObjectResult(resolveModel, model);
    const rows = !record.error
        ? record
        : path.length
          ? resolvePointerRows(resolveModel, model, path)
          : resolveListCollection(resolveModel, model);
    if (rows.error)
        fail(
            `${binding.id} ${path.length ? `source path /${path.join('/')}` : 'response'} does not reach the rows of a list or a record (${rows.error}); a read binds its rows, or its record`
        );
    return { modelId: rows.bindingModelId, path };
}
