// Inverse de la composition pour les deux contrats existants. Les champs
// de navigation restent sur la conception qui connaît ses pages.
export function externalizeSession(design, path) {
    const experience = design.experiences.find((entry) => entry.session);
    if (!experience) return undefined;
    const producer = (binding) => {
        const { page_id, action_id, ...shared } = binding;
        const action = design.pages
            .find(({ id }) => id === page_id)
            .actions.find(({ id }) => id === action_id);
        return [
            { page_id, action_id },
            { operation_ref: action.operation_ref, ...shared },
        ];
    };
    const session = experience.session;
    const [pageBinding, sharedProducer] = producer(session.producer);
    const stages = session.stages.map(
        ({ id, page_id, predicate, completion }) => {
            const [local, shared] = producer(completion.producer);
            return [
                { id, page_id, completion: local },
                {
                    id,
                    predicate,
                    completion: { ...completion, producer: shared },
                },
            ];
        }
    );
    experience.session = {
        protocol_ref: { snapshot_uri: path },
        producer: pageBinding,
        stages: stages.map(([local]) => local),
        landing_page_id: session.landing_page_id,
        reconnect_page_id: session.reconnect_page_id,
        logout_label: session.logout_label,
    };
    return {
        path,
        document: {
            schema_version: '1.0.0',
            kind: 'session-protocol',
            storage: session.storage,
            producer: sharedProducer,
            projection: session.projection,
            menu: session.menu,
            stages: stages.map(([, shared]) => shared),
            protected_operations: session.protected_operations,
        },
    };
}

// La même session sans étape obligatoire : ses pages d'étape disparaissent.
export function withoutStages(design, protocol) {
    const [experience] = design.experiences;
    const removed = new Set(
        experience.session.stages.map(({ page_id }) => page_id)
    );
    const kept = ({ id }) => !removed.has(id);
    experience.session.stages = [];
    protocol.stages = [];
    design.pages = design.pages.filter(kept);
    experience.page_ids = experience.page_ids.filter((id) => kept({ id }));
}
