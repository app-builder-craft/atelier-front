// Commande qui ouvre une session directe : la session juge elle-même ce qu'elle
// lit (jeton, sujet, chemins, droits, étapes, menu). Un champ qu'elle ne lit
// pas, absent, en trop ou d'un autre type, ne ferme plus l'entrée. Le modèle
// publié garde le contrat entier ; seule la racine de la réponse est rendue
// sans jugement. Toute autre commande garde sa règle.
const UNREAD = { kind: 'primitive', name: 'unknown' };
const unjudged = ({ name, source_field }) => ({
    name,
    ...(source_field === undefined ? {} : { source_field }),
    type: UNREAD,
    required: false,
    nullable: false,
});

export const readBySession = (action) =>
    action.transport.response_reading === 'session';

export function sessionReading(action) {
    if (!readBySession(action)) return action;
    const root = action.transport.response_model_id;
    return {
        ...action,
        model_graph: action.model_graph.map((model) =>
            model.id === root
                ? { ...model, fields: model.fields.map(unjudged), open: true }
                : model
        ),
        result_model: {
            ...action.result_model,
            fields: action.result_model.fields.map(unjudged),
        },
    };
}

export const UNREAD_DECODER = `function decodeUnknown(value: unknown, budget: Budget): unknown { take(budget); return value; }`;
