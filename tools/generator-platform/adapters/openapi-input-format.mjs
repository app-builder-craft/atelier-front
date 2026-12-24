// `format: email` ne se garde que pour ce que l'application envoie : le champ
// de saisie et sa vérification en dépendent. Une réponse garde la règle d'avant,
// un texte, sauf un modèle que les deux emploient.
export const isEmail = ({ type, format }) =>
    format === 'email' && [type].flat().includes('string');

export function keepInputFormats({ models, operations }, emails) {
    const byId = new Map(models.map((model) => [model.id, model]));
    const seen = new Set();
    const pending = operations.map(({ request }) => ({
        kind: 'model',
        model_id: request.body?.model_id,
    }));
    while (pending.length) {
        const type = pending.pop();
        if (type?.kind === 'array') pending.push(type.items);
        const model = byId.get(type?.model_id);
        if (!model || seen.has(model)) continue;
        seen.add(model);
        pending.push(model.items, model.type);
        for (const field of model.fields ?? []) {
            if (emails.has(model.id + ' ' + field.name)) field.format = 'email';
            pending.push(field.type);
        }
    }
}
