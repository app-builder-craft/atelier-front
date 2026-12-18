// Deux syntaxes d'arbre, une décision par couche. ESLint vérifie les
// sélecteurs ESTree et le contrat scellé inspecte les nœuds TypeScript.
const restrictions = [
    {
        kind: 'meta',
        layers: ['interface'],
        selectors: ["MetaProperty[meta.name='import'][property.name='meta']"],
        test: 'ts.isMetaProperty(node) && node.keywordToken===ts.SyntaxKind.ImportKeyword',
        message:
            "`import.meta` n'est pas une API de l'interface : importer l'API publique du socle.",
        error: 'import.meta interdit dans une interface',
    },
    {
        kind: 'dynamic',
        layers: ['interface', 'coque'],
        selectors: [
            'ImportExpression:not([source.type="Literal"]):not([source.type="TemplateLiteral"])',
            'ImportExpression > TemplateLiteral[expressions.length>0]',
        ],
        test: 'ts.isCallExpression(node) && node.expression.kind===ts.SyntaxKind.ImportKeyword && (!node.arguments[0] || !ts.isStringLiteralLike(node.arguments[0]))',
        message: 'Utiliser un spécifieur littéral dans import().',
        error: 'Import calculé interdit',
    },
];
export function importRestrictions(layer, kind) {
    return restrictions
        .filter((rule) => rule.layers.includes(layer) && rule.kind === kind)
        .flatMap(({ selectors, message }) =>
            selectors.map((selector) => ({ selector, message }))
        );
}
export function inspectedImports() {
    return restrictions
        .map(
            ({ layers, test, error }) =>
                `if (origin && ${JSON.stringify(layers)}.includes(origin.ui?'interface':'coque') && ${test}) drift(${JSON.stringify(error)});`
        )
        .join('\n');
}
