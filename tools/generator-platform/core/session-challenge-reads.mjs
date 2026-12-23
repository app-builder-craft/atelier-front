import { actionGraphTypeAtPointer } from './action-request-result-graph.mjs';

// Ce que la connexion lit, et rien d'autre : une liste à plat de pointeurs, avec
// la forme annoncée au contrat. Le reste de la réponse n'est jamais vérifié ;
// seul le journal de développement en dit les écarts.
const primitive = ({ type, format, allowed_values, constraints }) => ({
    type: type.name,
    ...(format ? { format } : {}),
    ...(allowed_values ? { allowed_values } : {}),
    ...(constraints ? { constraints } : {}),
});

// Un objet est seulement un objet, une liste d'objets seulement une liste : ce
// qui s'y lit a son propre pointeur, ou la règle du menu.
function shape(field) {
    const nullable = field.nullable ? { nullable: true } : {};
    if (field.type.kind === 'model') return { type: 'object', ...nullable };
    if (field.type.kind !== 'array')
        return { ...primitive(field), ...nullable };
    const { type: _list, ...rest } = primitive({ ...field, type: {} });
    void _list;
    return {
        ...rest,
        type: field.type.items.name ?? 'any',
        list: true,
        ...nullable,
    };
}

export function challengeReads(session, graph, limited) {
    const c = session.challenge;
    const s = c.selection;
    const at = (root, pointers) =>
        [...new Set(pointers.filter((path) => path !== undefined))].map(
            (pointer) => ({
                pointer,
                ...shape(actionGraphTypeAtPointer(graph, root, pointer)),
            })
        );
    return {
        session: at(c.session_model_id, [
            s.session_pointer,
            s.pointer,
            ...Object.values(session.projection),
            ...session.stages.map(({ predicate }) => predicate.pointer),
        ]),
        challenge: at(c.challenge_model_id, [
            s.challenge_pointer,
            s.pointer,
            c.reference.pointer,
            c.lifetime_seconds_pointer,
        ]),
        delay: limited ? at(limited, [c.resend?.delay_seconds_pointer]) : [],
        menu: session.projection.menu_pointer,
        items: session.menu,
    };
}

// Un corps envoyé est fermé : chaque champ déclaré, et lui seul.
export const requestFields = (graph, id) =>
    graph
        .find((model) => model.id === id)
        .fields.map((field) => ({ name: field.name, ...shape(field) }));
