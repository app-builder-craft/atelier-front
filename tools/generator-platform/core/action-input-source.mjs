// D'où vient une valeur qu'une action envoie sans que la personne la saisisse :
// un paramètre de l'adresse de la page, ou un champ de la donnée affichée (la
// ligne ou la fiche choisie). La page transmet la valeur ; la conception et le
// plan jugent qu'elle existe, toujours, et au bon type.
const refuse = (name, reason) => `${name}: ACTION_INPUT_SOURCE: ${reason}`;

// Toute valeur simple s'écrit en texte ; le reste garde son type.
const fits = (from, to) =>
    from === to || (to === 'string' && from !== 'binary');

export const suppliedByPage = (binding) =>
    Object.hasOwn(binding, 'source_kind');

function routeSource(binding, page) {
    const parameter = (page.parameters ?? []).find(
        ({ name }) => name === binding.source_ref
    );
    return parameter
        ? { type: parameter.type }
        : {
              error: `page ${page.id} declares no parameter ${binding.source_ref}`,
          };
}

function dataSource(binding, page, resolveModel) {
    const data = (page.data_bindings ?? []).find(
        ({ id }) => id === binding.source_ref
    );
    if (!data)
        return { error: `page ${page.id} has no data ${binding.source_ref}` };
    // Une liste nommée se lit par ses lignes.
    const model = resolveModel(data.model_id);
    const shown =
        model?.kind === 'array' ? resolveModel(model.items.model_id) : model;
    const field = shown?.fields?.find(
        ({ name }) => name === binding.source_field
    );
    if (field?.type?.kind !== 'primitive')
        return {
            error: `${binding.source_ref} has no simple field ${binding.source_field}`,
        };
    return {
        type: field.type.name,
        absent: !field.required || field.nullable,
    };
}

// `target` : le champ du corps ou le paramètre que la valeur remplit. Rend le
// refus nommé, ou `undefined`. `resolveModel` lit le contrat de la donnée.
export function actionSourceError(binding, page, target, resolveModel) {
    const { type, absent, error } =
        binding.source_kind === 'route'
            ? routeSource(binding, page)
            : dataSource(binding, page, resolveModel);
    const name = binding.target_name;
    if (error) return refuse(name, error);
    if (target.required && absent)
        return refuse(name, `${binding.source_field} may be absent`);
    if (target.type?.kind !== 'primitive' || !fits(type, target.type.name))
        return refuse(
            name,
            `${type} does not fit ${target.type?.name ?? target.type?.kind}`
        );
    return undefined;
}

// La même provenance, telle que le plan la garde.
export const plannedSource = ({ source_kind, source_ref, source_field }) => ({
    kind: source_kind,
    ref: source_ref,
    ...(source_field === undefined ? {} : { field: source_field }),
});
