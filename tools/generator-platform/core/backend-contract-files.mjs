import { responseBodyEntries } from './response-bodies.mjs';

// Lot 2, étape C, commit 9 (conception v1 § 4.4 point 5, § 12.14 ligne 5) :
// formes de FICHIERS du contrat. Un corps `multipart/form-data` est déclaré
// seul, sur un objet fermé de champs primitifs (ou tableaux de primitifs),
// avec au moins un champ `binary` ; un corps ou une réponse JSON n'atteint
// jamais un `binary` (« binaire attendu en JSON »).
export const MULTIPART = 'multipart/form-data';
const JSON_MEDIA = /^application\/(?:[A-Za-z0-9!#$&^_.-]+\+)?json$/i;
export const isJsonMediaType = (value) => JSON_MEDIA.test(value);

const isBinary = (type) => type?.kind === 'primitive' && type.name === 'binary';
const holdsBinary = (type) =>
    isBinary(type) || (type?.kind === 'array' && isBinary(type.items));
const flatPrimitive = (type) =>
    type?.kind === 'primitive' ||
    (type?.kind === 'array' && type.items?.kind === 'primitive');

// Un modèle atteint-il un `binary` (champs, éléments, type d'un scalaire,
// clés libres), cycles compris ?
function reachesBinary(models, modelId, seen = new Set()) {
    if (seen.has(modelId)) return false;
    seen.add(modelId);
    const model = models.get(modelId);
    const types = [
        ...(model?.fields ?? []).map((field) => field?.type),
        model?.items,
        model?.type,
        model?.additional_properties,
    ];
    const visit = (type) =>
        isBinary(type) ||
        (type?.kind === 'array' && visit(type.items)) ||
        (type?.kind === 'model' && reachesBinary(models, type.model_id, seen));
    return types.some(visit);
}

// Appelée aussi sur un contrat refusé par le schéma : listes absentes
// admises (une liste d'un autre type fait déjà échouer le validateur).
export function contractFileErrors(contract) {
    const models = new Map(
        (contract.models ?? []).map((model) => [model?.id, model])
    );
    const errors = [];
    for (const [index, operation] of (contract.operations ?? []).entries()) {
        const path = `$.operations[${index}]`;
        const body = operation?.request?.body;
        if (Array.isArray(body?.media_types)) {
            const model = models.get(body.model_id);
            if (body.media_types.includes(MULTIPART)) {
                if (body.media_types.length !== 1)
                    errors.push(
                        `${path}.request.body.media_types: CONTRACT_MULTIPART: multipart/form-data is declared alone`
                    );
                else if (
                    model?.additional_properties ||
                    !model?.fields?.every((field) => flatPrimitive(field?.type))
                )
                    errors.push(
                        `${path}.request.body: CONTRACT_MULTIPART: a multipart body is a closed object of primitive or primitive-array fields`
                    );
                else if (!model.fields.some((field) => holdsBinary(field.type)))
                    errors.push(
                        `${path}.request.body: CONTRACT_MULTIPART: a multipart body carries at least one binary field`
                    );
            } else if (
                body.media_types.some(isJsonMediaType) &&
                reachesBinary(models, body.model_id)
            )
                errors.push(
                    `${path}.request.body: CONTRACT_BINARY_IN_JSON: a JSON body cannot carry a binary value`
                );
        }
        for (const [position, response] of (
            operation?.responses ?? []
        ).entries())
            for (const [key, body] of responseBodyEntries(response))
                if (
                    isJsonMediaType(body?.media_type) &&
                    reachesBinary(models, body.model_id)
                )
                    errors.push(
                        `${path}.responses[${position}].${key}: CONTRACT_BINARY_IN_JSON: a JSON response cannot carry a binary value`
                    );
    }
    return errors;
}
