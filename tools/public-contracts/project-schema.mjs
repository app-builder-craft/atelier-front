import { hasText as text } from '../generator-platform/adapters/openapi-reading.mjs';

export const JSON_TYPE = (s, extra = {}) => ({
    type: 'object',
    ...(text(s?.description) ? { description: s.description } : {}),
    ...(s?.nullable ? { nullable: true } : {}),
    ...extra,
});
export const isNull = (m) =>
    m?.type === 'null' ||
    (Array.isArray(m?.type) && m.type.length === 1 && m.type[0] === 'null') ||
    (Array.isArray(m?.enum) &&
        m.enum.length > 0 &&
        m.enum.every((v) => v === null));
export const onlyConstraint = (m) =>
    m &&
    typeof m === 'object' &&
    ![
        'type',
        'properties',
        '$ref',
        'items',
        'allOf',
        'anyOf',
        'oneOf',
        'enum',
    ].some((k) => Object.hasOwn(m, k));

// Fusion d'un allOf en un objet (propriétés et `required` réunis).
export function mergeAllOf(s, target) {
    const props = {};
    const required = new Set();
    let ok = true;
    const visit = (m, depth) => {
        if (depth > 64) {
            ok = false;
            return;
        }
        const r = m?.$ref ? target(m.$ref) : m;
        if (!r || typeof r !== 'object') {
            ok = false;
            return;
        }
        if (r.allOf) for (const x of r.allOf) visit(x, depth + 1);
        if (r.properties) Object.assign(props, r.properties);
        for (const q of r.required ?? []) required.add(q);
        if (
            !r.allOf &&
            !r.properties &&
            !onlyConstraint(r) &&
            r.type !== 'object'
        )
            ok = false;
    };
    for (const m of s.allOf) visit(m, 0);
    if (!ok || Object.keys(props).length === 0) return undefined;
    const first = s.allOf
        .map((m) => (m?.$ref ? target(m.$ref) : m))
        .find((m) => text(m?.description));
    return {
        type: 'object',
        description: text(s.description) ? s.description : first?.description,
        ...(s.nullable ? { nullable: true } : {}),
        properties: props,
        required: [...required],
    };
}
