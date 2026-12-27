// Pointeur relatif à la ligne déjà extraite. Sa clé dans le fil projeté
// commence par /, impossible pour un nom direct du contrat.
import {
    EXTERNAL_READ_PRIMITIVES,
    pointerTokens,
    POINTER,
} from './list-query-entity.mjs';
import { isPrototypeName } from './prototype-names.mjs';

const scalar = (type) =>
    type?.kind === 'primitive' &&
    EXTERNAL_READ_PRIMITIVES.has(type.name) &&
    type.name !== 'json';
const flags = (steps) => ({
    required: steps.every((step) => step.required),
    nullable: steps.some((step) => step.nullable),
});

export function resolveFieldPointer(item, resolveModel, pointer) {
    if (typeof pointer !== 'string' || !POINTER.test(pointer))
        return { error: 'invalid JSON pointer' };
    let model = item;
    const steps = [];
    let field;
    for (const key of pointerTokens(pointer)) {
        if (model?.kind !== 'object')
            return { error: `expected object before ${key}` };
        field = model.fields?.find((entry) => entry.name === key);
        if (!field || isPrototypeName(key))
            return { error: `unresolved property ${key}` };
        steps.push({ required: field.required, nullable: field.nullable });
        model =
            field.type.kind === 'model'
                ? resolveModel(field.type.model_id)
                : undefined;
    }
    if (!scalar(field.type)) return { error: 'expected a scalar leaf' };
    return { field: { ...field, name: pointer, steps, ...flags(steps) } };
}

// Le rendu et la validation du modèle publié vérifient les mêmes invariants.
export function validFieldProjection(field, readFields) {
    const { name, steps } = field;
    if (steps === undefined && !name?.startsWith('/')) return true;
    if (!Array.isArray(steps) || !POINTER.test(name) || !scalar(field.type))
        return false;
    const keys = pointerTokens(name);
    if (
        keys.length !== steps.length ||
        keys.some(isPrototypeName) ||
        !steps.every(
            (step) =>
                step &&
                Object.keys(step).length === 2 &&
                typeof step.required === 'boolean' &&
                typeof step.nullable === 'boolean'
        )
    )
        return false;
    const { required, nullable } = flags(steps);
    return [
        field,
        ...readFields.filter((entry) => entry.source_field === name),
    ].every(
        (entry) =>
            entry.required === required &&
            entry.nullable === nullable &&
            entry.type?.kind === field.type.kind &&
            entry.type.name === field.type.name
    );
}
