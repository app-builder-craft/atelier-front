// Cibles minimales des primitives et nœuds extérieurs (chemins du socle).
export function compositionNodes(plan, sampleInput = {}) {
    const all = [
        ...plan.query_nodes.map((node) => ['query', node]),
        ...plan.command_nodes.map((node) => ['command', node]),
    ];
    const folder = (kind) => (kind === 'query' ? 'queries' : 'actions');
    return {
        rendered: all.map(([kind, node]) => ({
            kind,
            nodeId: node.id,
            target: {
                [kind === 'query' ? 'queryId' : 'actionId']:
                    node.primitive_ref.operation_id,
                files: { 'src/index.ts': 'export {};\n' },
                artifacts: [
                    { path: 'src/index.ts', artifact_id: 'public-api' },
                ],
            },
        })),
        externalNodes: Object.fromEntries(
            all.map(([kind, node]) => [
                node.id,
                {
                    root: `${folder(kind)}/${node.primitive_ref.operation_id}/src`,
                    module: `../../../../${folder(kind)}/${node.primitive_ref.operation_id}/src`,
                    sampleInput:
                        kind === 'query'
                            ? sampleInput
                            : { field: 'contrat-exemple' },
                    serviceToken: 'FIXTURE_SERVICE_API_URL',
                    serviceContract: {
                        contract_id: node.operation_ref.contract_id,
                        service_id: 'fixture-service',
                    },
                    queryInput:
                        kind === 'query' && node.input_bindings.length > 0,
                    protectedRead: kind === 'query',
                    responseSample: { data: [] },
                },
            ])
        ),
    };
}
