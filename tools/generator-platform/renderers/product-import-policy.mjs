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

// Lot 2, correction de l'étape A (revue Fable, B-3) : sélecteurs de
// \`no-restricted-syntax\` de l'interface (formes de Vite hors de la règle de
// frontières de Nx), en données exportées par l'ESLint racine du produit.
export const INTERFACE_RESTRICTED_SYNTAX = Object.freeze([
    Object.freeze({
        selector:
            "MemberExpression[object.type='MetaProperty'][property.name=/^glob/]",
        message:
            "`import.meta.glob` n'est pas une API de l'interface : importer l'API publique du socle.",
    }),
    // Tout `import.meta` DANS l'appel d'un worker (réserve R3 de la
    // validation de l'étape A, mesurée : Vite empaquette aussi le fichier visé
    // par `new URL(…, import.meta.url).href` et `.toString()`).
    Object.freeze({
        selector:
            'NewExpression[callee.name=/^(?:Shared)?Worker$/] MetaProperty',
        message:
            "Un worker construit sur un chemin n'est pas une API de l'interface : importer l'API publique du socle.",
    }),
    ...importRestrictions('interface', 'meta'),
]);
