import { responseBodyEntries } from './response-bodies.mjs';

// Un corps à deux issues : le modèle du fil porte les champs communs
// obligatoires et les autres facultatifs, chaque issue garde son modèle. Le
// schéma du contrat ne change pas : la preuve du modèle du fil cite les deux
// branches de l'union de la source. Seule la connexion sait choisir une issue
// avant de lire. Partout ailleurs, ce corps est refusé et la raison est dite.
const BRANCH = /^(.+\/(?:anyOf|oneOf))\/([01])$/;

export const outcomeEvidence = (sourceId, path, key) =>
    ['', `/${key}/0`, `/${key}/1`].map((branch) => ({
        source_id: sourceId,
        locator: path + branch,
    }));

export function hasTwoOutcomes(model) {
    const seen = new Map();
    for (const { locator } of model?.evidence ?? []) {
        const [, union, index] = BRANCH.exec(locator) ?? [];
        if (!union) continue;
        if (seen.has(union) && seen.get(union) !== index) return true;
        seen.set(union, index);
    }
    return false;
}

export const TWO_OUTCOMES =
    'a response with two outcomes is only read by a session challenge';

// L'opération répond-elle, en cas de succès, par un corps à deux issues ?
export const answersTwoOutcomes = (contract, operation) =>
    (operation?.responses ?? []).some(
        ({ outcome, body }) =>
            outcome === 'success' &&
            body &&
            hasTwoOutcomes(
                contract.models.find(({ id }) => id === body.model_id)
            )
    );

// À la conception, seule l'action de connexion d'une session à défi le lit.
export function misusedOutcomes(design, contracts) {
    const signIn = new Set(
        (design.experiences ?? [])
            .filter(({ session }) => session?.challenge)
            .map(({ session: { producer } }) =>
                JSON.stringify([producer.page_id, producer.action_id])
            )
    );
    const errors = [];
    for (const [rank, page] of (design.pages ?? []).entries())
        for (const group of ['loads', 'actions', 'data_bindings'])
            for (const [index, entry] of (page[group] ?? []).entries()) {
                const { contract_id, operation_id } = entry.operation_ref ?? {};
                const contract = contracts.get(contract_id)?.contract;
                const operation = contract?.operations.find(
                    ({ id }) => id === operation_id
                );
                if (
                    answersTwoOutcomes(contract, operation) &&
                    !(
                        group === 'actions' &&
                        signIn.has(JSON.stringify([page.id, entry.id]))
                    )
                )
                    errors.push(
                        `$.pages[${rank}].${group}[${index}].operation_ref: ${TWO_OUTCOMES}`
                    );
            }
    return errors;
}

function reaches(type, ids) {
    if (type?.kind === 'array') return reaches(type.items, ids);
    return type?.kind === 'model' && ids.has(type.model_id);
}

// Une connexion est publique et envoie un corps : `session-challenge.mjs`
// l'exige aussi. Une lecture ou une opération protégée n'en est jamais une.
const canSignIn = ({ method, access, request }) =>
    ['POST', 'PUT', 'PATCH'].includes(method) &&
    access?.mode === 'public' &&
    Boolean(request?.body);

// Au contrat, ce modèle ne sert que de réponse de succès à une connexion.
export function misplacedOutcomes(contract) {
    const models = contract.models ?? [];
    const ids = new Set(models.filter(hasTwoOutcomes).map(({ id }) => id));
    if (!ids.size) return [];
    const found = [];
    const check = (type, path) => {
        if (reaches(type, ids)) found.push(path);
    };
    const model = (id) => ({ kind: 'model', model_id: id });
    for (const [index, entry] of models.entries()) {
        const path = `$.models[${index}]`;
        check(entry.items, path);
        check(entry.additional_properties, path);
        for (const [rank, field] of (entry.fields ?? []).entries())
            check(field.type, `${path}.fields[${rank}]`);
    }
    for (const [index, operation] of (contract.operations ?? []).entries()) {
        const path = `$.operations[${index}]`;
        const { parameters, body } = operation.request ?? {};
        for (const [rank, parameter] of (parameters ?? []).entries())
            check(parameter.type, `${path}.request.parameters[${rank}]`);
        if (body) check(model(body.model_id), `${path}.request.body`);
        for (const [rank, response] of (operation.responses ?? []).entries())
            if (response.outcome === 'error' || !canSignIn(operation))
                for (const [key, variant] of responseBodyEntries(response))
                    check(
                        model(variant?.model_id),
                        `${path}.responses[${rank}].${key}`
                    );
    }
    return found.map(
        (path) =>
            `${path}: two outcomes are only supported in the success response of a public request with a body`
    );
}
