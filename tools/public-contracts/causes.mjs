// Seuls les diagnostics discriminants du compilateur sont des capacités.
// Une panne, un budget ou un diagnostic générique restent des erreurs.
const patterns = [
    [
        'query',
        'LIST_QUERY_GET_BODY',
        /^\$\.operations\[0\]\.operation_ref: GET\/HEAD query cannot use a body$/,
    ],
    [
        'query',
        'LIST_QUERY_MODEL_CYCLE',
        /^LIST_QUERY_CONFORMANCE_UNSYNTHESIZABLE: field \S+ forms a model cycle [a-z0-9._-]+$/,
    ],
    [
        'client',
        'CLIENT_SERVICE_ENDPOINT',
        /^CLIENT_SERVICE_ENDPOINT: \S+ service \S+ has no session endpoint$/,
    ],
    [
        'client',
        'CLIENT_READ_FIELDS',
        /^CLIENT_READ_FIELDS: \S+ has no readable field$/,
    ],
    [
        'client',
        'CLIENT_READ_NO_BODY',
        /^CLIENT_READ_RESULT: \S+ has no success body$/,
    ],
    [
        'client',
        'CLIENT_READ_COLLECTION_OBJECT',
        /^CLIENT_READ_RESULT: \S+ named collection item must be an object model$/,
    ],
    [
        'client',
        'CLIENT_READ_COLLECTION_MODEL',
        /^CLIENT_READ_RESULT: \S+ named collection items must be a model$/,
    ],
    [
        'client',
        'CLIENT_READ_ARRAY',
        /^CLIENT_READ_RESULT: \S+ response model must be an array$/,
    ],
    [
        'query',
        'LIST_QUERY_PATTERN',
        /^LIST_QUERY_CONFORMANCE_UNSYNTHESIZABLE: field \S+ has constraint pattern$/,
    ],
    [
        'query',
        'LIST_QUERY_PARAMETER_SHAPE',
        /^list-query v2 compiler: \S+ requires an unsupported parameter; only the proven path or typed query shapes are accepted$/,
    ],
    [
        'query',
        'LIST_QUERY_PATH_PATTERN',
        /^list-query v2 compiler: \S+ LIST_QUERY_EXTERNAL_PATH_PARAMETER: \S+ declares a pattern; no contract expression runs in a path segment$/,
    ],
    [
        'query',
        'LIST_QUERY_PATH_TYPE',
        /^list-query v2 compiler: \S+ LIST_QUERY_EXTERNAL_PATH_PARAMETER: \S+ must be a required string, uuid, integer, number or boolean path parameter$/,
    ],
];
const graph = [
    'AR_GRAPH_FIELDOBJECT',
    'AR_GRAPH_FIELDNAME',
    'AR_GRAPH_FIELDREQUIRED',
    'AR_GRAPH_FIELDNULLABLE',
    'AR_GRAPH_ENUMARRAY',
    'AR_GRAPH_ENUMEMPTY',
    'AR_GRAPH_ENUMPRIMITIVE',
    'AR_GRAPH_ENUMNULL',
    'AR_GRAPH_ENUMSCALAR',
    'AR_GRAPH_ENUMTYPE',
    'AR_GRAPH_ENUMINTEGER',
    'AR_GRAPH_ENUMFINITE',

    'AR_GRAPH_BODY',
    'AR_GRAPH_FAILURESTATUS',
    'AR_GRAPH_RESULT',
    'AR_GRAPH_PARAMETER',
    'AR_GRAPH_TYPEKIND',
    'AR_GRAPH_INPUTTYPE',
    'AR_GRAPH_PRIMITIVETYPE',
    'AR_GRAPH_CONSTRAINTKIND',
    'AR_GRAPH_REQUESTMEDIA',
    'AR_GRAPH_RESULTMODEL',
];
export const allowedCauses = new Set([
    ...patterns.map(([stage, cause]) => stage + ':' + cause),
    ...graph.map((code) => 'command:' + code),
]);
export function explainRefusal(reason) {
    const diagnostic = reason.replace(/ \([a-z0-9._-]+\)$/, '');
    if (graph.includes(diagnostic))
        return { stage: 'command', cause: diagnostic };
    for (const [stage, cause, pattern] of patterns)
        if (pattern.test(diagnostic)) return { stage, cause };
    throw new Error('PUBLIC_UNKNOWN_CAUSE ' + diagnostic.slice(0, 180));
}
