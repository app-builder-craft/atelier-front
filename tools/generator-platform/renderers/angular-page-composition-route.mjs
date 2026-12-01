// Lot 2, étape C, commit 10 (conception v1 § 4.5 ; remise de l'étape C,
// L-10-4) : lecture initiale d'une page liée à ses paramètres de ROUTE, dans
// la composition extérieure. La composition lit `ActivatedRoute.paramMap`,
// convertit chaque valeur par le type du paramètre (entier : forme décimale
// stricte et entier sûr), puis la fait juger par la validation RENDUE de la lecture
// elle-même (`requestPath` exportée par sa source : type, contraintes du
// contrat, règle R0 de l'ADR 0108). Refusée : le nœud vaut `not-found` et
// AUCUNE requête ne part ; admise : `load(entrée)`, une nouvelle valeur
// remplaçant l'appel en cours (politique de la lecture).

function fail(message) {
    throw new Error(`angular page composition renderer: ${message}`);
}

export const routeBound = (node) =>
    (node.input_bindings ?? []).some(
        (binding) => binding.source.kind === 'route'
    );

// Liaisons d'une lecture initiale extérieure : toutes de route, toutes vers
// un paramètre de chemin (refus nommé sinon).
function assertRouteBindings(node) {
    for (const binding of node.input_bindings)
        if (binding.source.kind !== 'route' || binding.target.in !== 'path')
            fail(
                `PAGE_ROUTE_BINDING: ${node.id} binds ${binding.target.in}:${binding.target.name} from ${binding.source.kind}; an initial read binds route parameters to path parameters only`
            );
}

// Correction après les relecteurs A et B (A-2, B-1) : un entier n'est
// converti que s'il est SÛR (`Number.isSafeInteger`). Au-delà de 2^53 - 1,
// `Number` perd la valeur (`9007199254740993` → `…992`, une AUTRE fiche) ;
// la valeur reste alors un texte, que la lecture refuse : `not-found`.
// Étape D, commit 12 : source UNIQUE, rendue aussi par la composition React.
export const ROUTE_VALUE = `// Valeur de route convertie par le type du paramètre (entier : forme
// décimale stricte et entier sûr) ; jugée ensuite par la lecture qui la
// consomme.
function routeValue(value: string | null, type: string): string | number | null {
    if (value === null || type !== 'integer' || !/^(?:0|-?[1-9][0-9]*)$/.test(value)) return value;
    const integer = Number(value);
    return Number.isSafeInteger(integer) ? integer : value;
}
`;

// Pièces de la composition pour ses lectures initiales liées à la route.
export function renderRouteReads(queries) {
    const bound = queries.filter(
        ({ node }) => node.trigger === 'page-enter' && routeBound(node)
    );
    for (const { node } of bound) assertRouteBindings(node);
    const start = new Map(
        bound.map(({ node, propertyName, facadeAlias, module }) => {
            const validate = `${facadeAlias}RequestPath`;
            const fields = node.input_bindings
                .map(
                    (binding) =>
                        `${JSON.stringify(binding.input_field)}: routeValue(params.get(${JSON.stringify(binding.source.ref)}), ${JSON.stringify(binding.type.name)})`
                )
                .join(', ');
            return [
                node.id,
                {
                    import: `import { requestPath as ${validate} } from '${module}/${node.primitive_ref.operation_id}.source';`,
                    member: `    private readonly ${propertyName}NotFound = signal(false);`,
                    code: `
        this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
            const input = { ${fields} } as unknown as Parameters<typeof ${validate}>[0];
            try { ${validate}(input); } catch { this.${propertyName}NotFound.set(true); return; }
            this.${propertyName}NotFound.set(false);
            this.${propertyName}Facade.load(input);
        });`,
                },
            ];
        })
    );
    const active = start.size > 0;
    return {
        active,
        start,
        imports: active
            ? `import { takeUntilDestroyed } from '@angular/core/rxjs-interop';\n${[...start.values()].map((entry) => entry.import).join('\n')}\n`
            : '',
        members: active
            ? `    private readonly route = inject(ActivatedRoute);\n${[...start.values()].map((entry) => entry.member).join('\n')}\n`
            : '',
        helpers: active ? `\n${ROUTE_VALUE}` : '',
    };
}

// Imports admis d'une composition qui juge ses valeurs de route : la seule
// `requestPath` de la source de chaque lecture liée.
export const routeImportAllowances = (descriptors) =>
    descriptors
        .filter(({ kind, node }) => kind === 'query' && routeBound(node))
        .map(({ facadeAlias, node, module }) => [
            `${module}/${node.primitive_ref.operation_id}.source`,
            new Set([`requestPath as ${facadeAlias}RequestPath`]),
        ]);

// Une lecture de la composition porte-t-elle une valeur JSON (type
// \`JsonValue\` de ses modèles rendus) ?
export const jsonReads = (descriptors) =>
    descriptors.some(
        ({ kind, target }) =>
            kind === 'query' &&
            /\bJsonValue\b/.test(target.files?.['src/models.ts'] ?? '')
    );
