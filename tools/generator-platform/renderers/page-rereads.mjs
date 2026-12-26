// Après une écriture réussie, les lectures que l'action déclare
// (`invalidates_load_ids`) sont relues avec leurs mêmes paramètres. Le moteur
// s'en charge : la page n'a rien à appeler. Un refus ne relit rien.

// Les lectures de la page que ce nœud de commande fait relire.
export function rereadBy(node, descriptors) {
    return node.invalidates.map((id) => {
        const query = descriptors.find(
            (entry) => entry.kind === 'query' && entry.node.id === id
        );
        if (!query)
            throw new Error(
                `page composition: ${node.id} invalidates missing query node ${id}`
            );
        return query;
    });
}

// Preuve générée, exécutée par le produit : succès, une relecture ; échec,
// aucune. `pieces` : ce qui diffère d'une pile à l'autre.
export function rereadSpec(commands, descriptors, pieces) {
    const linked = commands.flatMap((command, index) =>
        rereadBy(command.node, descriptors).map((query) => ({
            command,
            index,
            query,
        }))
    );
    if (linked.length === 0) return { imports: '', tests: '' };
    const facades = new Map(
        linked.map(({ query }) => [query.facadeAlias, query])
    );
    const imports = [...facades.values()]
        .map(
            ({ facadeName, facadeAlias, module, node }) =>
                `import { ${facadeName} as ${facadeAlias} } from '${module}/${node.primitive_ref.operation_id}.facade';`
        )
        .join('\n');
    const tests = linked
        .map(({ command, index, query }) => {
            const title = `${command.propertyName} : un succès relit ${query.propertyName}, un échec non`;
            return `
    it(${JSON.stringify(title)}, ${pieces.async ? 'async ' : ''}() => {
        const reload = vi.spyOn(${query.facadeAlias}.prototype, 'reload').mockImplementation(() => undefined);
        try {
${pieces.failure(`COMMANDS[${index}]`)}
            expect(reload).not.toHaveBeenCalled();
${pieces.success(`COMMANDS[${index}]`)}
            expect(reload).toHaveBeenCalledTimes(1);
        } finally {
            reload.mockRestore();
        }
    });
`;
        })
        .join('');
    return { imports: imports + '\n', tests };
}
