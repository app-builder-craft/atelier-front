// La réponse de connexion à deux formes, telle que l'écrit OpenAPI : `anyOf`
// ou `oneOf` de deux objets fermés. Elle n'est admise que si chaque issue se
// reconnaît sans deviner. Toute autre union garde son refus.
import { isDeepStrictEqual } from 'node:util';
import { outcomeEvidence } from '../core/response-outcomes.mjs';
import { annotations } from './openapi-null.mjs';

const plain = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

// Rend le mot-clé si le schéma n'est que l'union de deux objets, chacun écrit
// en ligne ou cité.
export function unionKey(schema) {
    if (!plain(schema)) return undefined;
    const [key, ...others] = Object.keys(schema).filter(
        (name) => !annotations.has(name)
    );
    if (others.length || !['anyOf', 'oneOf'].includes(key)) return undefined;
    const branches = schema[key];
    return Array.isArray(branches) &&
        branches.length === 2 &&
        branches.every(
            (branch) =>
                plain(branch) &&
                (typeof branch.$ref === 'string' ||
                    (branch.type === 'object' && plain(branch.properties)))
        )
        ? key
        : undefined;
}

// `const` et une énumération d'une seule valeur disent la même chose.
export function constantOf(schema) {
    const value = Object.hasOwn(schema, 'const')
        ? schema.const
        : schema.enum?.length === 1
          ? schema.enum[0]
          : undefined;
    return ['string', 'number', 'boolean'].includes(typeof value)
        ? value
        : undefined;
}

// Remplit le modèle du fil et rend les modèles à ajouter pour les objets
// communs. `constant(model, champ)` rend la valeur constante de la source.
export function mergeOutcomes({
    wire,
    key,
    path,
    sourceId,
    branches,
    unions,
    models,
    constant,
    canonicalId,
}) {
    const byId = new Map(models.map((model) => [model.id, model]));
    const added = [];
    const pending = new Set();
    const own = new Set();
    let distinct = false;
    const refuse = (reason) => {
        throw new Error(
            `OpenAPI ${path}: ${key} is not representable without loss: ${reason}`
        );
    };

    // Ce qui n'appartient qu'à une issue garde ses constantes, jusque dans ses
    // objets : une autre sorte de défi y serait annoncée.
    const kept = new Set();
    function keep(model, field) {
        const value = constant(model, field);
        if (value !== undefined) field.allowed_values = [value];
        let { type } = field;
        while (type.kind === 'array') type = type.items;
        if (type.kind !== 'model' || kept.has(type.model_id)) return;
        kept.add(type.model_id);
        const inner = byId.get(type.model_id);
        for (const entry of inner.fields ?? []) keep(inner, entry);
    }

    // `sure` : l'objet est présent dans les deux issues, il peut les départager.
    function merge(left, right, id, at, sure) {
        const pair = JSON.stringify([left?.id, right?.id]);
        for (const model of [left, right])
            if (model?.kind !== 'object' || unions.has(model.id))
                refuse(`${at || 'each outcome'} must be an object with fields`);
        if (left === right || pending.has(pair))
            refuse(`${at || 'the outcomes'} cannot be told apart`);
        pending.add(pair);
        const names = [...left.fields, ...right.fields].map(({ name }) => name);
        const fields = [...new Set(names)]
            .sort((a, b) => a.localeCompare(b))
            .map((name) => {
                const [a, b] = [left, right].map((model) =>
                    model.fields.find((field) => field.name === name)
                );
                const place = `${at}/${name}`;
                if (a && b) return common(left, right, a, b, id, place, sure);
                const only = a ?? b;
                if (sure && only.required && !only.nullable)
                    own.add(a ? 'left' : 'right');
                keep(a ? left : right, only);
                return { ...structuredClone(only), required: false };
            });
        pending.delete(pair);
        return fields;
    }

    function common(left, right, a, b, id, at, sure) {
        const nullable = a.nullable || b.nullable;
        const required = a.required && b.required;
        const certain = sure && required && !nullable;
        let { type } = a;
        if (!isDeepStrictEqual(a.type, b.type)) {
            if (a.type.kind !== 'model' || b.type.kind !== 'model')
                refuse(`${at} has two types`);
            const [first, second] = [a, b].map((field) =>
                byId.get(field.type.model_id)
            );
            const child = {
                id: canonicalId(`${id}-${a.name}`, path),
                status: wire.status,
                description: a.description,
                evidence: [...first.evidence, ...second.evidence],
                kind: 'object',
            };
            if (byId.has(child.id)) refuse(`${child.id} is already a model`);
            byId.set(child.id, child);
            added.push(child);
            child.fields = merge(first, second, child.id, at, certain);
            type = { kind: 'model', model_id: child.id };
        }
        if (!isDeepStrictEqual(a.constraints, b.constraints))
            refuse(`${at} has two sets of constraints`);
        const [x, y] = [constant(left, a), constant(right, b)];
        if (certain && x !== undefined && y !== undefined && x !== y) {
            distinct = true;
            a.allowed_values = [x];
            b.allowed_values = [y];
        }
        const { allowed_values: _, ...field } = structuredClone(a);
        return {
            ...field,
            ...{ required, nullable, type },
            ...(a.allowed_values && b.allowed_values
                ? {
                      allowed_values: [
                          ...new Set([
                              ...a.allowed_values,
                              ...b.allowed_values,
                          ]),
                      ],
                  }
                : {}),
            evidence: [...a.evidence, ...b.evidence],
        };
    }

    const [left, right] = branches.map((id) => byId.get(id));
    wire.fields = merge(left, right, wire.id, '', true);
    // Une seule clé propre laisserait une réponse incomplète passer pour
    // l'autre issue : chacune doit se reconnaître.
    if (!distinct && own.size < 2) refuse('the outcomes cannot be told apart');
    const cited = new Set();
    wire.evidence = [
        ...outcomeEvidence(sourceId, path, key),
        ...left.evidence,
        ...right.evidence,
    ].filter(({ locator }) => !cited.has(locator) && cited.add(locator));
    return added;
}
