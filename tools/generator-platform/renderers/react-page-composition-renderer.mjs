// Lot 2, étape D, commit 12 (conception v1 § 4.6 et § 12.14 ligne 8 ; v3 V3.9
// ligne 12) : composition de page EXTÉRIEURE du socle React, sœur de la
// branche extérieure de `angular-page-composition-renderer.mjs`. Même plan en
// entrée, même table `api` (`externalCompositionApi`), mêmes patrons fermés ;
// contenu React natif (ADR-0086 de l'atelier 1) : un hook `usePageComposition()` qui
// crée les façades des nœuds une fois, lit leur état, celui de la session et
// celui de la connectivité par `useSyncExternalStore`, lance les lectures
// `page-enter`, lie une lecture initiale aux paramètres de route, remet les
// commandes à zéro au changement d'époque et, après une commande productrice
// de session, navigue vers la seule destination rendue par la session. Aucune
// abstraction commune aux deux piles.
import {
    requiredPermissions,
    sessionEffects,
} from './page-composition-guards.mjs';
import { camelCase, pascalCase } from './shared.mjs';
import { REACT_SESSION_PAGE_CAPABILITIES } from './page-composition-renderer-shared.mjs';
import {
    ROUTE_VALUE,
    jsonReads,
    routeBound,
} from './angular-page-composition-route.mjs';
import {
    ABSENT_TEXT_ROOT,
    COMMAND_MEMBER_KINDS,
    externalCompositionApi,
    nodeMembers,
    queryMemberKinds,
} from './angular-page-composition-api.mjs';
import { rereadBy } from './page-rereads.mjs';
import {
    PERMISSION_CONTRACT,
    PERMISSION_DENIAL,
    reactAbsentTextRoot,
    renderReactCompositionApiAssertion,
} from './react-page-composition-api.mjs';
import {
    renderReactCompositionContractSpec,
    renderReactCompositionQuerySpec,
} from './react-page-composition-spec.mjs';

export const REACT_PAGE_COMPOSITION_CAPABILITIES =
    REACT_SESSION_PAGE_CAPABILITIES;

// Liaisons d'hôte du profil React : le hook du socle et celui de la
// connectivité (module de session, comme l'Angular).
export const REACT_PAGE_HOST_BINDINGS_KIND = 'react-page-host-bindings';
export const REACT_SESSION_TOKEN = 'useSocle';
export const REACT_CONNECTIVITY_TOKEN = 'useOnline';

// La seule navigation : la destination rendue par la session, en
// remplacement de l'entrée d'historique (G-A6).
const NAVIGATION = 'navigate(destination, { replace: true });';
const EMPTY_INPUT = 'Readonly<Record<string, never>>';
const RELATIVE_MODULE = /^(?:\.\/|(?:\.\.\/){1,8})[A-Za-z0-9][A-Za-z0-9._/-]*$/;

function fail(message) {
    throw new Error(`react page composition renderer: ${message}`);
}

function assertTarget(node, target, kind) {
    if (!target || typeof target !== 'object')
        fail(`${node.id} has no rendered primitive target`);
    const targetId = kind === 'query' ? target.queryId : target.actionId;
    if (targetId !== node.primitive_ref.operation_id)
        fail(
            `${node.id} target operation differs from its primitive reference`
        );
    if (!target.files || !Array.isArray(target.artifacts))
        fail(`${node.id} target is incomplete`);
}

// Primitive déjà publiée hors de la composition (profil extérieur seulement) :
// ses fichiers sont matérialisés à `root` pour le contrôle des artefacts, et
// la composition l'importe depuis `module`.
function nodeDescriptor(kind, node, target, external) {
    assertTarget(node, target, kind);
    if (!external) fail(`${node.id} is not a published primitive`);
    const operationName = pascalCase(node.primitive_ref.operation_id);
    return {
        kind,
        node,
        target,
        facadeName: `${operationName}Facade`,
        sourceName: `${operationName}Source`,
        facadeAlias: `${pascalCase(node.id)}NodeFacade`,
        sourceAlias: `${pascalCase(node.id)}NodeSource`,
        propertyName: camelCase(node.id),
        root: external.root,
        module: external.module,
        sampleInput: external.sampleInput,
        serviceToken: external.serviceToken,
        // Contrat et service de la primitive : les specs rendues lient leur
        // point d'accès factice (le résolveur React juge `contract_id` et
        // `service_id`).
        serviceContract: external.serviceContract,
        queryInput: external.queryInput === true,
        responseSample: external.responseSample,
        protectedRead: external.protectedRead === true,
    };
}

const facadeModule = ({ module, node }) =>
    `${module}/${node.primitive_ref.operation_id}.facade`;
const sourceModule = ({ module, node }) =>
    `${module}/${node.primitive_ref.operation_id}.source`;

function assertHostBindings(hostBindings) {
    if (
        hostBindings?.schema_version !== '1.1.0' ||
        hostBindings.kind !== REACT_PAGE_HOST_BINDINGS_KIND ||
        hostBindings.session?.token !== REACT_SESSION_TOKEN ||
        !RELATIVE_MODULE.test(hostBindings.session?.module ?? '')
    )
        fail('PAGE_SESSION_HOST_BINDING');
    if (
        hostBindings.connectivity?.token !== REACT_CONNECTIVITY_TOKEN ||
        !RELATIVE_MODULE.test(hostBindings.connectivity?.module ?? '')
    )
        fail('PAGE_CONNECTIVITY_HOST_BINDING');
}

// Lectures initiales liées à la route (lot 2, commit 10, L-10-4) : même
// règle que l'Angular. Toutes les liaisons d'une lecture `page-enter` liée
// sont de route et visent un paramètre de chemin ; la valeur convertie
// (`routeValue`, entier sûr) est jugée par `requestPath` de la source de la
// lecture : refusée, le nœud vaut `not-found` et aucune requête ne part.
function routeReads(queries) {
    const bound = queries.filter(
        ({ node }) => node.trigger === 'page-enter' && routeBound(node)
    );
    for (const { node } of bound)
        for (const binding of node.input_bindings)
            if (binding.source.kind !== 'route' || binding.target.in !== 'path')
                fail(
                    `PAGE_ROUTE_BINDING: ${node.id} binds ${binding.target.in}:${binding.target.name} from ${binding.source.kind}; an initial read binds route parameters to path parameters only`
                );
    return bound.map((descriptor) => ({
        descriptor,
        validate: `${descriptor.facadeAlias}RequestPath`,
        values: descriptor.node.input_bindings.map((binding, index) => ({
            binding,
            variable: `${descriptor.propertyName}Route${index}`,
        })),
    }));
}

// Patron fermé d'un membre de lecture : LIRE l'instantané ou DÉLÉGUER à la
// façade (G3) ; aucune adresse, aucun appel HTTP, aucun gel (la donnée naît
// gelée dans la façade, F-d).
function queryMember(descriptor, member, kind, route) {
    const name = descriptor.propertyName;
    const facade = `state.facades.${name}`;
    const command = (parameter, call, used) =>
        `(${parameter}): Promise<undefined> => { ${used ? '' : 'void input; '}${call}; return Promise.resolve(undefined); }`;
    const patterns = {
        items: `snapshot.${name}.items`,
        record: `snapshot.${name}.record`,
        state: route
            ? `snapshot.${name}NotFound ? 'not-found' : snapshot.${name}.state`
            : `snapshot.${name}.state`,
        // Statut numérique seul : aucun message du serveur n'atteint la page.
        error: `snapshot.${name}.error?.statusCode`,
        pagination: `snapshot.${name}.pagination`,
        load: descriptor.queryInput
            ? command(
                  `input: Parameters<${descriptor.facadeAlias}['load']>[0]`,
                  `${facade}.load(input)`,
                  true
              )
            : command(`input: ${EMPTY_INPUT}`, `${facade}.load()`, false),
        reload: command(`input: ${EMPTY_INPUT}`, `${facade}.reload()`, false),
    };
    if (
        !Object.hasOwn(patterns, member) ||
        queryMemberKinds(descriptor.node)[member] !== kind
    )
        fail(`${descriptor.node.id}.${member} is outside the closed pattern`);
    const expression = patterns[member];
    if (kind === 'signal' && !expression.startsWith(`snapshot.${name}`))
        fail(`${descriptor.node.id}.${member} is not a snapshot read`);
    if (
        kind === 'command' &&
        !/^\(input: [^)]*\): Promise<undefined> => \{ (?:void input; )?state\.facades\.[a-zA-Z0-9]+\.(?:load|reload)\((?:input)?\); return Promise\.resolve\(undefined\); \}$/.test(
            expression
        )
    )
        fail(`${descriptor.node.id}.${member} is not a plain delegation`);
    return `            ${member}: ${expression},`;
}

// Patron fermé d'un membre de commande. Une commande productrice de session
// (`effect`) ne publie aucun résultat ; son erreur de session prime.
function commandMember(descriptor, effect, member, kind) {
    const name = descriptor.propertyName;
    const required = descriptor.node.authorization.mode === 'required';
    const permissions = required
        ? JSON.stringify(requiredPermissions(descriptor.node))
        : '';
    const missing = required
        ? `, ${permissions}.filter((permission) => !permissions.has(permission))`
        : '';
    const patterns = {
        state: effect
            ? `snapshot.${name}SessionError ? 'error' : snapshot.${name}.state`
            : `snapshot.${name}.state`,
        result: effect ? 'undefined' : `snapshot.${name}.result`,
        error: effect
            ? `snapshot.${name}SessionError ?? snapshot.${name}.error`
            : `snapshot.${name}.error`,
        fieldErrors: `snapshot.${name}.error?.fields ?? NO_FIELDS`,
        authorized: required
            ? `${permissions}.every((permission) => permissions.has(permission))`
            : 'true',
        deniedBehavior: JSON.stringify(
            descriptor.node.authorization.denied_behavior ?? null
        ),
        submit: effect
            ? `async (input: Parameters<${descriptor.facadeAlias}['submit']>[0]): Promise<void> => {
                const destination = await state.submit${pascalCase(name)}(input${missing});
                ${NAVIGATION}
            }`
            : `(input: Parameters<${descriptor.facadeAlias}['submit']>[0]): ReturnType<${descriptor.facadeAlias}['submit']> =>
                state.submit${pascalCase(name)}(input${missing})`,
    };
    if (
        !Object.hasOwn(patterns, member) ||
        COMMAND_MEMBER_KINDS[member] !== kind
    )
        fail(`${descriptor.node.id}.${member} is outside the closed pattern`);
    return `            ${member}: ${patterns[member]},`;
}

// Méthode d'envoi de l'état : l'époque de la session est relue après la
// réponse ; une commande productrice décode les champs canoniques de son
// résultat, puis établit ou complète la session, qui rend la destination.
function submitMethod(descriptor, effect, rereads) {
    const name = descriptor.propertyName;
    const method = `submit${pascalCase(name)}`;
    const required = descriptor.node.authorization.mode === 'required';
    const parameters = `input: Parameters<${descriptor.facadeAlias}['submit']>[0]${required ? ', missing: readonly string[]' : ''}`;
    const permission = required
        ? '            if (missing.length > 0) throw new PageActionPermissionDeniedError(missing);\n'
        : '';
    if (!effect)
        return `    async ${method}(${parameters}): Promise<Awaited<ReturnType<${descriptor.facadeAlias}['submit']>>> {
${permission.replace(/^ {12}/, '        ')}        const epoch = this.socle.session.epoch();
        const result = await this.facades.${name}.submit(input);
        if (this.socle.session.epoch() !== epoch) throw new Error('PAGE_SESSION_CHANGED');
${rereads.map(({ propertyName }) => `        this.facades.${propertyName}.reload();\n`).join('')}        return result;
    }`;
    const canonical = effect.canonical_fields
        .map(
            (field) =>
                `            if (result[${JSON.stringify(field.name)}] !== undefined) Object.defineProperty(canonical, ${JSON.stringify(field.source_field)}, { value: result[${JSON.stringify(field.name)}], enumerable: true });`
        )
        .join('\n');
    const transition =
        effect.kind === 'establish'
            ? `this.socle.session.establish(${JSON.stringify(effect.producer)}, canonical, epoch)`
            : `this.socle.session.complete(${JSON.stringify(effect.stage_id)}, ${JSON.stringify(effect.producer)}, canonical, epoch)`;
    return `    async ${method}(${parameters}): Promise<string> {
        const epoch = this.socle.session.epoch();
        this.${name}SessionError = undefined;
        this.publish();
        try {
${permission}            const result = await this.facades.${name}.submit(input);
            if (this.socle.session.epoch() !== epoch) throw new Error('PAGE_SESSION_CHANGED');
            const canonical: Record<string, unknown> = Object.create(null);
${canonical}
            return ${transition};
        } catch {
            if (this.facades.${name}.getSnapshot().state === 'success') {
                this.${name}SessionError = Object.freeze({ kind: 'invalid-response', status: 200, message: 'La session ne peut pas être établie.', fields: NO_FIELDS });
                this.publish();
            }
            throw new Error('PAGE_SESSION_ACTION_FAILED');
        }
    }`;
}

// Garde fermée des imports et des noms de la composition rendue (G-A4, G-A6) :
// React, React Router, le hook du socle, celui de la connectivité, les
// TYPES des façades des nœuds, la liaison d'exécution de la page et, pour une
// lecture liée à la route, la seule `requestPath` de sa source.
export function assertReactCompositionImports(
    source,
    descriptors,
    hostBindings
) {
    const allowed = new Map([
        [
            'react',
            new Set([
                'createContext',
                'useContext',
                'useEffect',
                'useMemo',
                'useState',
                'useSyncExternalStore',
            ]),
        ],
        ['react-router', new Set(['useNavigate', 'useParams'])],
        [
            hostBindings.session.module,
            new Set([REACT_SESSION_TOKEN, 'type Socle']),
        ],
        [hostBindings.connectivity.module, new Set([REACT_CONNECTIVITY_TOKEN])],
        ['./page-composition.providers', new Set(['providePageFacades'])],
    ]);
    const typeOnly = new Map();
    for (const descriptor of descriptors) {
        typeOnly.set(
            facadeModule(descriptor),
            new Set([`${descriptor.facadeName} as ${descriptor.facadeAlias}`])
        );
        if (descriptor.kind === 'query' && routeBound(descriptor.node))
            allowed.set(
                sourceModule(descriptor),
                new Set([`requestPath as ${descriptor.facadeAlias}RequestPath`])
            );
    }
    const imports = [
        ...source.matchAll(/^import (type )?\{ ([^}]+) \} from '([^']+)';$/gm),
    ];
    // repli justifié : String.match rend null sans correspondance : aucune instruction import.
    const statements = source.match(/^import\b.*$/gm) ?? [];
    if (statements.length !== imports.length)
        fail('external composition import outside the closed list');
    for (const [, type, names, module] of imports) {
        const admitted = (type ? typeOnly : allowed).get(module);
        if (!admitted)
            fail(
                `external composition imports ${type ? 'type ' : ''}${module}`
            );
        for (const name of names.split(', '))
            if (!admitted.has(name))
                fail(`external composition imports ${name} from ${module}`);
    }
    const navigations = source.split('navigate(').length - 1;
    const bounded = source.split(NAVIGATION).length - 1;
    if (navigations !== bounded)
        fail('external composition navigates outside the session destination');
    if (
        /\b(?:window|document|location|navigator|localStorage|sessionStorage|globalThis|fetch|XMLHttpRequest|WebSocket|EventSource)\b/.test(
            source
        )
    )
        fail('external composition names a browser global');
}

function renderReactComposition(descriptors, plan, hostBindings) {
    if (descriptors.some(({ kind }) => !['command', 'query'].includes(kind)))
        fail('external composition publishes command and query nodes only');
    const api = externalCompositionApi(plan);
    const effects = new Map(
        sessionEffects(plan).map((effect) => [effect.node_id, effect])
    );
    const commands = descriptors.filter(({ kind }) => kind === 'command');
    const queries = descriptors.filter(({ kind }) => kind === 'query');
    const route = routeReads(queries);
    const routed = new Set(route.map(({ descriptor }) => descriptor.node.id));
    const hasAuthorization = commands.some(
        ({ node }) => node.authorization.mode === 'required'
    );
    const byName = new Map(
        descriptors.map((descriptor) => [descriptor.propertyName, descriptor])
    );
    const roots = [...new Set(api.map((entry) => entry.path.split('.')[0]))];
    const menu = hasAuthorization && plan.session?.menu_actions;
    const reactNames = [
        ...(hasAuthorization && !menu ? ['createContext', 'useContext'] : []),
        'useEffect',
        'useMemo',
        'useState',
        'useSyncExternalStore',
    ];
    const routerNames = [
        ...(effects.size ? ['useNavigate'] : []),
        ...(route.length ? ['useParams'] : []),
    ];
    const snapshotFields = descriptors.flatMap(
        ({ propertyName, facadeAlias, node, kind }) => [
            `    readonly ${propertyName}: ReturnType<${facadeAlias}['getSnapshot']>;`,
            ...(routed.has(node.id)
                ? [`    readonly ${propertyName}NotFound: boolean;`]
                : []),
            ...(kind === 'command' && effects.has(node.id)
                ? [
                      `    readonly ${propertyName}SessionError: PageSessionError | undefined;`,
                  ]
                : []),
        ]
    );
    const snapshotValues = descriptors.flatMap(
        ({ propertyName, node, kind }) => [
            `            ${propertyName}: this.facades.${propertyName}.getSnapshot(),`,
            ...(routed.has(node.id)
                ? [
                      `            ${propertyName}NotFound: this.${propertyName}NotFound,`,
                  ]
                : []),
            ...(kind === 'command' && effects.has(node.id)
                ? [
                      `            ${propertyName}SessionError: this.${propertyName}SessionError,`,
                  ]
                : []),
        ]
    );
    const fields = [
        ...route.map(
            ({ descriptor }) =>
                `    private ${descriptor.propertyName}NotFound = false;`
        ),
        ...commands
            .filter(({ node }) => effects.has(node.id))
            .map(
                ({ propertyName }) =>
                    `    private ${propertyName}SessionError: PageSessionError | undefined = undefined;`
            ),
    ];
    const resets = [
        ...commands.map(
            ({ propertyName }) =>
                `        this.facades.${propertyName}.reset();`
        ),
        ...commands
            .filter(({ node }) => effects.has(node.id))
            .map(
                ({ propertyName }) =>
                    `        this.${propertyName}SessionError = undefined;`
            ),
    ];
    // X5 C4 : une lecture `page-enter` est lue une fois au montage, par sa
    // façade ; une lecture liée à la route l'est à chaque valeur admise.
    const initialReads = queries
        .filter(
            ({ node }) => node.trigger === 'page-enter' && !routed.has(node.id)
        )
        .map(({ node, propertyName, queryInput }) => {
            if (node.input_bindings.length > 0)
                fail(
                    `${node.id} initial read with input bindings is not supported in the external composition`
                );
            return `        this.facades.${propertyName}.load(${queryInput ? '{}' : ''});`;
        });
    const routeMethods = route.map(({ descriptor, validate, values }) => {
        const name = descriptor.propertyName;
        const input = values
            .map(
                ({ binding }) =>
                    `${JSON.stringify(binding.input_field)}: routeValue(params[${JSON.stringify(binding.source.ref)}] ?? null, ${JSON.stringify(binding.type.name)})`
            )
            .join(', ');
        return `    // Valeur de route jugée par la lecture elle-même : refusée, \`not-found\`
    // sans requête ; admise, la lecture remplace l'appel en cours.
    route${pascalCase(name)}(params: Readonly<Record<string, string | null>>): void {
        const input = { ${input} } as unknown as Parameters<typeof ${validate}>[0];
        try { ${validate}(input); } catch { this.${name}NotFound = true; this.publish(); return; }
        this.${name}NotFound = false;
        this.publish();
        this.facades.${name}.load(input);
    }`;
    });
    const routeHooks = route.flatMap(({ descriptor, values }) => [
        ...values.map(
            ({ binding, variable }) =>
                `    const ${variable} = params[${JSON.stringify(binding.source.ref)}] ?? null;`
        ),
        `    useEffect(() => {
        state.route${pascalCase(descriptor.propertyName)}({ ${values.map(({ binding, variable }) => `${JSON.stringify(binding.source.ref)}: ${variable}`).join(', ')} });
    }, [state, ${values.map(({ variable }) => variable).join(', ')}]);`,
    ]);
    const members = roots
        .map((root) => {
            if (root === 'online') return '        online,';
            if (root === ABSENT_TEXT_ROOT)
                return reactAbsentTextRoot(api, plan);
            const descriptor = byName.get(root);
            if (!descriptor) fail(`api member ${root} has no node`);
            const effect = effects.get(descriptor.node.id);
            const render = ({ member, kind }) =>
                descriptor.kind === 'query'
                    ? queryMember(
                          descriptor,
                          member,
                          kind,
                          routed.has(descriptor.node.id)
                      )
                    : commandMember(descriptor, effect, member, kind);
            return `        ${root}: Object.freeze({
${nodeMembers(api, root).map(render).join('\n')}
        }),`;
        })
        .join('\n');
    const deps = [
        'online',
        'snapshot',
        'state',
        ...(effects.size ? ['navigate'] : []),
        ...(hasAuthorization ? ['permissions'] : []),
    ];
    const subscriptions = descriptors.map(
        ({ propertyName }) =>
            `                this.facades.${propertyName}.subscribe(this.publish),`
    );
    const source = `import { ${reactNames.join(', ')} } from 'react';
${routerNames.length ? `import { ${routerNames.join(', ')} } from 'react-router';\n` : ''}import { ${REACT_SESSION_TOKEN}, type Socle } from '${hostBindings.session.module}';
import { ${REACT_CONNECTIVITY_TOKEN} } from '${hostBindings.connectivity.module}';
${descriptors
    .map(
        (descriptor) =>
            `import type { ${descriptor.facadeName} as ${descriptor.facadeAlias} } from '${facadeModule(descriptor)}';`
    )
    .join('\n')}
${route
    .map(
        ({ descriptor, validate }) =>
            `import { requestPath as ${validate} } from '${sourceModule(descriptor)}';\n`
    )
    .join('')}import { providePageFacades } from './page-composition.providers';
${menu ? PERMISSION_DENIAL : hasAuthorization ? PERMISSION_CONTRACT : ''}${route.length ? `\n${ROUTE_VALUE}` : ''}${effects.size ? "\ntype PageSessionError = { readonly kind: 'invalid-response'; readonly status: number; readonly message: string; readonly fields: Readonly<Record<string, readonly string[]>> };" : ''}${commands.length ? '\nconst NO_FIELDS: Readonly<Record<string, readonly string[]>> = Object.freeze({});' : ''}

interface PageCompositionSnapshot {
${snapshotFields.join('\n')}
}

// État de la composition, sans framework : les façades des nœuds (une par
// nœud, sur le socle de la page), les refus de route et les erreurs de
// session des commandes productrices. Il suit les façades et l'époque de la
// session tant qu'un composant le lit.
class PageCompositionState {
    readonly facades: ReturnType<typeof providePageFacades>;
    private readonly listeners = new Set<() => void>();
    private stops: readonly (() => void)[] = [];
    private epoch: number;
${fields.join('\n')}${fields.length ? '\n' : ''}    private current: PageCompositionSnapshot;

    constructor(private readonly socle: Socle) {
        this.facades = providePageFacades(socle);
        this.epoch = socle.session.epoch();
        this.current = this.snapshot();
    }

    private snapshot(): PageCompositionSnapshot {
        return Object.freeze({
${snapshotValues.join('\n')}
        });
    }

    private readonly publish = (): void => {
        this.current = this.snapshot();
        for (const listener of [...this.listeners]) listener();
    };

    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        if (this.listeners.size === 1) {
            this.stops = [
${subscriptions.join('\n')}
                // Une autre session (autre époque) remet les commandes à zéro.
                this.socle.session.subscribe(() => {
                    const epoch = this.socle.session.epoch();
                    if (epoch === this.epoch) return;
                    this.epoch = epoch;
                    this.reset();
                }),
            ];
            this.current = this.snapshot();
        }
        return () => {
            this.listeners.delete(listener);
            if (this.listeners.size > 0) return;
            for (const stop of this.stops) stop();
            this.stops = [];
        };
    };

    readonly getSnapshot = (): PageCompositionSnapshot => this.current;

    private reset(): void {
${resets.join('\n')}${resets.length ? '\n' : ''}        this.publish();
    }

    // Montage : les lectures \`page-enter\` ; démontage : remise à zéro des
    // commandes et annulation des appels en cours (les façades restent
    // utilisables : un nouveau montage les relance).
    attach(): () => void {
${initialReads.join('\n')}${initialReads.length ? '\n' : ''}        return () => {
            this.reset();
${descriptors.map(({ propertyName }) => `            this.facades.${propertyName}.dispose();`).join('\n')}
        };
    }
${routeMethods.length ? `\n${routeMethods.join('\n\n')}\n` : ''}${commands.length ? `\n${commands.map((descriptor) => submitMethod(descriptor, effects.get(descriptor.node.id), rereadBy(descriptor.node, descriptors))).join('\n\n')}\n` : ''}}

// Composition de la page : exactement la table \`api\` (\`page-composition.api.ts\`),
// des Données lisibles et des commandes qui rendent une \`Promise\`.
export function usePageComposition() {
    const socle = ${REACT_SESSION_TOKEN}();
${effects.size ? '    const navigate = useNavigate();\n' : ''}${route.length ? '    const params = useParams();\n' : ''}${menu ? '    const permissions = useMemo(() => ({has: (name: string) => socle.session.hasPermission?.(name) === true}), [socle]);\n' : hasAuthorization ? '    const permissions = usePageActionPermissions();\n' : ''}    const [state] = useState(() => new PageCompositionState(socle));
    const snapshot = useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot);
    const online = ${REACT_CONNECTIVITY_TOKEN}(socle.connectivity);
    useEffect(() => state.attach(), [state]);
${routeHooks.join('\n')}${routeHooks.length ? '\n' : ''}    return useMemo(() => Object.freeze({
${members}
    }), [${deps.join(', ')}]);
}

export type PageComposition = ReturnType<typeof usePageComposition>;
`;
    assertReactCompositionImports(source, descriptors, hostBindings);
    return { source, api };
}

// Liaison d'exécution de la page (rôle `runtime-binding`) : une façade par
// nœud, construite sur le socle du document ; même chemin que la liste des
// fournisseurs Angular.
function renderProviders(descriptors, hostBindings) {
    return `import type { Socle } from '${hostBindings.session.module}';
${descriptors
    .map(
        (descriptor) =>
            `import { ${descriptor.facadeName} as ${descriptor.facadeAlias} } from '${facadeModule(descriptor)}';`
    )
    .join('\n')}

export function providePageFacades(socle: Socle) {
    return Object.freeze({
${descriptors.map(({ propertyName, facadeAlias }) => `        ${propertyName}: new ${facadeAlias}(socle),`).join('\n')}
    });
}
`;
}

function renderPublicApi(descriptors) {
    return `export * from './page-composition';
export * from './page-composition.providers';
${descriptors
    .map(
        ({ node, module }) =>
            `export * as ${pascalCase(node.id)}Node from '${module}/index';`
    )
    .join('\n')}
`;
}

export function renderReactPageComposition(
    plan,
    renderedNodes,
    hostBindings,
    { externalNodes = {} } = {}
) {
    // Le profil React n'a que la composition EXTÉRIEURE (plan de session et
    // liaison de connectivité) : aucun rendu historique interne à garder.
    if (plan?.schema_version !== '1.1.0' || !hostBindings?.connectivity)
        fail('PAGE_REACT_EXTERNAL_ONLY');
    assertHostBindings(hostBindings);
    const expected = [
        ...plan.query_nodes.map((node) => ({ kind: 'query', node })),
        ...plan.command_nodes.map((node) => ({ kind: 'command', node })),
    ].sort((left, right) => left.node.id.localeCompare(right.node.id));
    const byId = new Map();
    for (const rendered of renderedNodes) {
        if (byId.has(rendered.nodeId))
            fail(`duplicate rendered node ${rendered.nodeId}`);
        byId.set(rendered.nodeId, rendered);
    }
    if (byId.size !== expected.length)
        fail('rendered nodes must cover the plan exactly');
    const descriptors = expected.map(({ kind, node }) => {
        const rendered = byId.get(node.id);
        if (!rendered || rendered.kind !== kind)
            fail(`${node.id} has no matching ${kind} target`);
        return nodeDescriptor(
            kind,
            node,
            rendered.target,
            Object.hasOwn(externalNodes, node.id)
                ? externalNodes[node.id]
                : undefined
        );
    });
    const files = {};
    const bindings = {};
    for (const { root, target } of descriptors) {
        const artifactByPath = new Map(
            target.artifacts.map(({ path, artifact_id: artifactId }) => [
                path,
                artifactId,
            ])
        );
        for (const [path, content] of Object.entries(target.files)) {
            if (!path.startsWith('src/')) fail(`${path} is outside src`);
            const outputPath = `${root}/${path.slice(4)}`;
            if (files[outputPath]) fail(`output collision at ${outputPath}`);
            const artifactId = artifactByPath.get(path);
            if (!artifactId) fail(`${path} has no primitive artifact binding`);
            files[outputPath] = content;
            bindings[outputPath] = artifactId;
        }
    }
    const composition = renderReactComposition(descriptors, plan, hostBindings);
    files['src/page-composition.ts'] = composition.source;
    bindings['src/page-composition.ts'] = 'execution-controller';
    files['src/page-composition.api.ts'] = renderReactCompositionApiAssertion(
        composition.api,
        jsonReads(descriptors)
    );
    bindings['src/page-composition.api.ts'] = 'execution-controller';
    const effects = new Set(
        sessionEffects(plan).map((effect) => effect.node_id)
    );
    const commandDescriptors = descriptors.filter(
        ({ kind }) => kind === 'command'
    );
    // Même règle que l'Angular : la spec des commandes n'existe que pour une
    // page à commandes, celle des lectures que pour une page à lectures.
    if (commandDescriptors.length > 0) {
        files['src/page-composition.contract.spec.ts'] =
            renderReactCompositionContractSpec(
                commandDescriptors.map((descriptor) => ({
                    ...descriptor,
                    menuActions: plan.session?.menu_actions,
                    effect: effects.has(descriptor.node.id),
                })),
                hostBindings,
                descriptors
            );
        bindings['src/page-composition.contract.spec.ts'] =
            'execution-controller';
    }
    if (descriptors.some(({ kind }) => kind === 'query')) {
        files['src/page-composition.queries.spec.ts'] =
            renderReactCompositionQuerySpec(descriptors, hostBindings);
        bindings['src/page-composition.queries.spec.ts'] =
            'execution-controller';
    }
    files['src/page-composition.providers.ts'] = renderProviders(
        descriptors,
        hostBindings
    );
    bindings['src/page-composition.providers.ts'] = 'runtime-binding';
    files['src/index.ts'] = renderPublicApi(descriptors);
    bindings['src/index.ts'] = 'public-api';
    return { files, bindings };
}
