// Lot 2, étape D, commit 12 : specs de contrat RENDUES de la composition React
// extérieure, sœurs de `page-composition.contract.spec.ts` (commandes, P-A3)
// et de `page-composition.queries.spec.ts` (lectures, X5 C4, lot 2 commit 10).
// Exécutées par la cible `test` du socle du produit : vitest sous jsdom, React
// DOM et `act` de React, routeur en mémoire de React Router, socle FACTICE
// (session pilotable, transport qui garde chaque requête en attente et note
// son annulation) ; aucune bibliothèque de test. Mêmes cas que l'Angular ; une
// commande rend une `Promise` au lieu d'un `Observable`.
import { sampleSource } from './angular-page-composition-api.mjs';
import { rereadSpec } from './page-rereads.mjs';
import { routeBound } from './angular-page-composition-route.mjs';

// Base fictive des points d'accès des specs (domaine réservé, RFC 2606).
const SPEC_BASE_URL = 'https://contrat.example.test';

function serviceContracts(descriptors) {
    const seen = new Map();
    for (const { node, serviceContract } of descriptors) {
        if (
            typeof serviceContract?.contract_id !== 'string' ||
            typeof serviceContract?.service_id !== 'string'
        )
            throw new Error(
                `react page composition spec: ${node.id} has no service contract`
            );
        seen.set(
            `${serviceContract.contract_id}\0${serviceContract.service_id}`,
            {
                contract_id: serviceContract.contract_id,
                service_id: serviceContract.service_id,
            }
        );
    }
    return [...seen.values()].sort((left, right) =>
        `${left.contract_id}\0${left.service_id}` <
        `${right.contract_id}\0${right.service_id}`
            ? -1
            : 1
    );
}

// Paramètres de route de la page (lectures liées), et leurs valeurs d'exemple.
function routeParameters(descriptors) {
    const params = {};
    for (const { kind, node, sampleInput } of descriptors) {
        if (kind !== 'query' || !routeBound(node)) continue;
        for (const binding of node.input_bindings)
            params[binding.source.ref] = String(
                (sampleInput ?? {})[binding.input_field]
            );
    }
    return params;
}

// Prélude commun : Données gelées, session et transport factices, montage de
// la composition sous le socle et un routeur en mémoire.
function prelude(descriptors, hostBindings, extraImports) {
    const gated = descriptors.some((d) => d.menuActions);
    const params = routeParameters(descriptors);
    const names = Object.keys(params).sort();
    return `import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it${extraImports.vitest ?? ''} } from 'vitest';

import { ApplicationConnectivity, SESSION_CONFIGURATION, SocleProvider, type SessionEndpoint, type Socle } from '${hostBindings.session.module}';
${extraImports.sources ?? ''}import { usePageComposition, type PageComposition } from './page-composition';
import { PAGE_COMPOSITION_API } from './page-composition.api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ROUTES: readonly string[] = SESSION_CONFIGURATION.routes.map((route) => route.path);
const SERVICES: readonly { readonly contract_id: string; readonly service_id: string }[] = ${JSON.stringify(serviceContracts(descriptors))};
const ENDPOINTS: readonly SessionEndpoint[] = SERVICES.map((service) => ({ ...service, base_url: ${JSON.stringify(SPEC_BASE_URL)} }));
const PARAMS: Readonly<Record<string, string>> = ${JSON.stringify(params)};
const NAMES: readonly string[] = ${JSON.stringify(names)};
const PATTERN = '/composition' + NAMES.map((name) => '/:' + name).join('');

function isData(value: unknown, seen: Set<unknown> = new Set()): boolean {
    if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'string') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if (!Object.isFrozen(value)) return false;
    if (Array.isArray(value)) return value.every((item) => isData(item, seen));
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    return Reflect.ownKeys(value).every((key) => {
        const entry = Object.getOwnPropertyDescriptor(value, key);
        return typeof key === 'string' && entry !== undefined && Object.hasOwn(entry, 'value') && isData(entry.value, seen);
    });
}

// Session de l'hôte, factice : époque pilotable, connexion choisie, transitions
// vers des routes déclarées.
class FakeSession {
    private value = 0;
    private current: { readonly epoch: number; readonly session: null } = Object.freeze({ epoch: 0, session: null });
    private readonly listeners = new Set<() => void>();
    constructor(readonly endpoints: readonly SessionEndpoint[], private readonly isConnected: boolean) {}
    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };
    readonly getSnapshot = (): { readonly epoch: number; readonly session: null } => this.current;
    epoch(): number { return this.value; }
    connected(): boolean { return this.isConnected; }${gated ? '\n    permitted = true;\n    hasPermission(): boolean { return this.permitted; }' : ''}
    establish(): string { return ROUTES[0]; }
    complete(): string { return ROUTES[ROUTES.length - 1]; }
    bump(): void {
        this.value += 1;
        this.current = Object.freeze({ epoch: this.value, session: null });
        for (const listener of [...this.listeners]) listener();
    }
}

interface Pending {
    readonly url: string;
    cancelled: boolean;
    settle(outcome: Response | Error): void;
}

// Transport factice du socle : chaque requête attend sa réponse ; son
// annulation (\`AbortSignal\`) est notée.
class FakeTransport {
    readonly requests: Pending[] = [];
    async requestJson(url: string, init: { readonly signal?: AbortSignal | null } = {}) {
        const response = await this.request(url, init);
        const text = await response.text();
        let payload: unknown = null;
        if (text) {
            try { payload = JSON.parse(text); } catch { payload = undefined; }
        }
        return { response, payload };
    }
    request(url: string, init: { readonly signal?: AbortSignal | null } = {}): Promise<Response> {
        return new Promise<Response>((resolve, reject) => {
            const entry: Pending = {
                url,
                cancelled: false,
                settle: (outcome) => (outcome instanceof Error ? reject(outcome) : resolve(outcome)),
            };
            const signal = init.signal;
            if (signal) {
                const abort = (): void => {
                    entry.cancelled = true;
                    reject(new DOMException('Requête annulée.', 'AbortError'));
                };
                if (signal.aborted) abort();
                else signal.addEventListener('abort', abort, { once: true });
            }
            this.requests.push(entry);
        });
    }
    respond(entry: Pending, status: number, body: unknown): void {
        entry.settle(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    }
    unreachable(entry: Pending): void {
        entry.settle(new TypeError('Serveur injoignable.'));
    }
}

function Probe({ onRender }: { readonly onRender: (composition: PageComposition) => void }) {
    const composition = usePageComposition();
    useEffect(() => {
        onRender(composition);
    });
    return null;
}

interface Context {
    readonly session: FakeSession;
    readonly transport: FakeTransport;
    readonly navigations: { readonly path: string; readonly action: string }[];
    composition(): PageComposition;
    at(path: string): unknown;
    unmount(): void;
}

let mounted: Root | null = null;

function setup(options: { readonly address?: boolean; readonly connected?: boolean; readonly params?: Readonly<Record<string, string>> } = {}): Context {
    const session = new FakeSession(options.address === false ? [] : ENDPOINTS, options.connected ?? true);
    const transport = new FakeTransport();
    const socle = Object.freeze({ session, transport, connectivity: new ApplicationConnectivity(null) }) as unknown as Socle;
    const values = options.params ?? PARAMS;
    let latest: PageComposition | undefined;
    const router = createMemoryRouter(
        [
            { path: PATTERN, element: createElement(Probe, { onRender: (composition) => (latest = composition) }) },
            { path: '*', element: null },
        ],
        { initialEntries: ['/composition' + NAMES.map((name) => '/' + values[name]).join('')] }
    );
    const navigations: { readonly path: string; readonly action: string }[] = [];
    router.subscribe((state) => navigations.push({ path: state.location.pathname, action: state.historyAction }));
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    mounted = root;
    act(() => root.render(createElement(SocleProvider, { socle, children: createElement(RouterProvider, { router }) })));
    const composition = (): PageComposition => {
        if (!latest) throw new Error('composition absente');
        return latest;
    };
    return {
        session,
        transport,
        navigations,
        composition,
        at: (path) => path.split('.').reduce<unknown>((value, key) => (value as Readonly<Record<string, unknown>>)[key], composition()),
        unmount: () => {
            act(() => root.unmount());
            mounted = null;
        },
    };
}

// Laisse passer les promesses et les rendus en attente.
async function settle(): Promise<void> {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

afterEach(() => {
    if (mounted) {
        const root = mounted;
        act(() => root.unmount());
        mounted = null;
    }
    document.body.replaceChildren();${extraImports.vitest ? '\n    vi.restoreAllMocks();' : ''}
});

// Chaque membre de la table, en Donnée lisible ou en commande.
function expectContract(context: Context): void {
    const published = PAGE_COMPOSITION_API.map((entry) => entry.path.split('.')[0]);
    expect(Object.keys(context.composition()).sort()).toEqual([...new Set(published)].sort());
    for (const entry of PAGE_COMPOSITION_API) {
        const path: string = entry.path;
        const kind: string = entry.kind;
        const member = context.at(path);
        if (kind === 'command') expect(typeof member).toBe('function');
        else expect(isData(member), path).toBe(true);
    }
}
`;
}

// P-A3 : contrat des commandes de la composition. Le succès est rendu par un
// espion sur la méthode `submit` de la SOURCE de la commande (le serveur, lui,
// ne rend jamais un résultat valide sans échantillon) ; les échecs passent par
// le transport factice.
export function renderReactCompositionContractSpec(
    descriptors,
    hostBindings,
    nodes = descriptors
) {
    const gated = descriptors.findIndex(
        (d) => d.menuActions && d.node.authorization.mode === 'required'
    );
    const rereads = rereadSpec(descriptors, nodes, {
        async: true,
        failure: (
            command
        ) => `            const source = sourceSubmit(${command}).mockRejectedValue(new Error('refus'));
            const context = setup();
            const refused = submit(context, ${command});
            await settle();
            expectFailure(refused);`,
        success: (command) => `            source.mockResolvedValue(RESULT);
            const accepted = submit(context, ${command});
            await settle();
            expect(accepted.failure).toBeUndefined();`,
    });
    const sources = descriptors
        .map(
            ({ sourceName, sourceAlias, node, module }) =>
                `import { ${sourceName} as ${sourceAlias} } from '${module}/${node.primitive_ref.operation_id}.source';\n`
        )
        .join('');
    const commands = descriptors
        .map(
            ({ propertyName, sourceAlias, sampleInput, effect }) =>
                `    { name: ${JSON.stringify(propertyName)}, source: ${sourceAlias}, input: ${sampleSource(sampleInput)}, effect: ${effect ? 'true' : 'false'} },`
        )
        .join('\n');
    return `${prelude(descriptors, hostBindings, { vitest: ', vi', sources: sources + rereads.imports })}
const COMMANDS = [
${commands}
] as const;
type Command = (typeof COMMANDS)[number];
type Submit = (input: unknown) => Promise<unknown>;
const RESULT = Object.freeze(Object.create(null) as Record<string, never>);

// Méthode d'envoi de la source, espionnée (les sources de la page ont la
// même forme : \`submit(entrée, signal)\`).
function sourceSubmit(command: Command) {
    const prototype = command.source.prototype as unknown as { submit(input: unknown, signal?: AbortSignal): Promise<unknown> };
    return vi.spyOn(prototype, 'submit');
}

// Envoi : aucune levée synchrone ; l'issue est relevée.
function submit(context: Context, command: Command) {
    const call = context.at(command.name + '.submit') as Submit;
    const outcome: { value?: unknown; failure?: unknown; settled: boolean } = { settled: false };
    let promise: Promise<unknown> | undefined;
    expect(() => {
        promise = call(command.input);
    }).not.toThrow();
    void promise?.then(
        (value) => {
            outcome.value = value;
            outcome.settled = true;
        },
        (failure: unknown) => {
            outcome.failure = failure;
            outcome.settled = true;
        }
    );
    return outcome;
}

// Envoi suivi jusqu'à SA requête : une page qui lit à l'entrée en a déjà émis.
async function sent(context: Context, command: Command) {
    await settle();
    const before = context.transport.requests.length;
    const outcome = submit(context, command);
    await settle();
    expect(context.transport.requests.length).toBe(before + 1);
    return { outcome, request: context.transport.requests[before] };
}

function expectFailure(outcome: { failure?: unknown; settled: boolean }): void {
    expect(outcome.settled).toBe(true);
    expect(outcome.failure).toBeInstanceOf(Error);
}

function expectNavigations(context: Context, count: number): void {
    expect(context.navigations.length).toBe(count);
    for (const { path, action } of context.navigations) {
        expect(ROUTES).toContain(path);
        expect(action).toBe('REPLACE');
    }
}

describe('usePageComposition : contrat de capacité (O-A)', () => {
    it('expose exactement la table api, en Données lisibles', () => {
        expectContract(setup());
    });

${
    gated >= 0
        ? `    it('sans droit, la commande est interdite avant le transport', async () => {
        const command = COMMANDS[${gated}];
        const context = setup();
        await settle();
        expect(context.at(command.name + '.authorized')).toBe(true);
        act(() => {
            context.session.permitted = false;
            context.session.bump();
        });
        await settle();
        expect(context.at(command.name + '.authorized')).toBe(false);
        const before = context.transport.requests.length;
        const outcome = submit(context, command);
        await settle();
        expect(outcome.failure).toMatchObject({ code: 'permission_denied' });
        expect(context.transport.requests.length).toBe(before);
    });
`
        : ''
}    for (const command of COMMANDS) {
        it(command.name + ' : adresse de service absente, erreur sans requête', async () => {
            const context = setup({ address: false });
            const outcome = submit(context, command);
            await settle();
            expect(context.transport.requests).toEqual([]);
            expectFailure(outcome);
            expectNavigations(context, 0);
            expectContract(context);
        });

        for (const [label, status, body] of [
            ['réponse 4xx', 400, {}],
            ['réponse 5xx', 500, {}],
            ['réponse invalide', 200, 'pas un objet'],
        ] as const) {
            it(command.name + ' : ' + label + ', erreur sans navigation', async () => {
                const context = setup();
                const { outcome, request } = await sent(context, command);
                context.transport.respond(request, status, body);
                await settle();
                expectFailure(outcome);
                expectNavigations(context, 0);
                expectContract(context);
            });
        }

        it(command.name + ' : serveur injoignable, erreur sans navigation', async () => {
            const context = setup();
            const { outcome, request } = await sent(context, command);
            context.transport.unreachable(request);
            await settle();
            expectFailure(outcome);
            expectNavigations(context, 0);
            expectContract(context);
        });

        it(command.name + ' : succès, au plus une navigation vers une route déclarée', async () => {
            sourceSubmit(command).mockResolvedValue(RESULT);
            const context = setup();
            const outcome = submit(context, command);
            await settle();
            expect(outcome.settled).toBe(true);
            expect(outcome.failure).toBeUndefined();
            expectNavigations(context, command.effect ? 1 : 0);
        });

        it(command.name + ' : session changée pendant l’envoi, erreur sans navigation', async () => {
            const holder: { context?: Context } = {};
            sourceSubmit(command).mockImplementation(() => {
                holder.context?.session.bump();
                return Promise.resolve(RESULT);
            });
            const context = setup();
            holder.context = context;
            const outcome = submit(context, command);
            await settle();
            expectFailure(outcome);
            expectNavigations(context, 0);
            expectContract(context);
        });

        it(command.name + ' : requête déjà en cours, erreur sans levée synchrone', async () => {
            sourceSubmit(command).mockImplementation(() => new Promise<unknown>(() => undefined));
            const context = setup();
            submit(context, command);
            await settle();
            const outcome = submit(context, command);
            await settle();
            expectFailure(outcome);
            expectContract(context);
        });
    }
${rereads.tests}});
`;
}

// X5 C4 et lot 2 commit 10 : contrat des lectures de la composition. Une
// commande de lecture est acceptée (`Promise` résolue à `undefined`) ; la
// lecture part par la façade ; la dernière l'emporte ; le démontage annule.
export function renderReactCompositionQuerySpec(descriptors, hostBindings) {
    const queries = descriptors.filter(({ kind }) => kind === 'query');
    const entries = queries
        .map(
            ({
                propertyName,
                responseSample,
                node,
                protectedRead,
                sampleInput,
            }) => {
                const route = routeBound(node);
                return `    { name: ${JSON.stringify(propertyName)}, initial: ${node.trigger === 'page-enter'}, protected: ${protectedRead === true}, record: ${node.read === 'record'}, route: ${route}, input: ${JSON.stringify(route ? (sampleInput ?? {}) : {})}, response: ${JSON.stringify(responseSample)} },`;
            }
        )
        .join('\n');
    return `${prelude(descriptors, hostBindings, {})}
const QUERIES = [
${entries}
] as const;
type Query = (typeof QUERIES)[number];

// Lectures que la page lance seule à l'ouverture : une page peut en avoir
// plusieurs, et chacune ne répond que d'elle-même.
const opened = (keep: (query: Query) => boolean = () => true): number => QUERIES.filter((query) => query.initial && keep(query)).length;
type Command = (input: unknown) => Promise<unknown>;

// Commande acceptée : elle se résout aussitôt à \`undefined\`.
async function accept(context: Context, path: string, input: unknown): Promise<void> {
    let value: unknown = null;
    await act(async () => {
        value = await (context.at(path) as Command)(input);
    });
    expect(value).toBeUndefined();
}

// Données affichées : les lignes d'une liste, l'enregistrement d'une fiche.
function shown(context: Context, query: Query): unknown {
    return context.at(query.name + (query.record ? '.record' : '.items'));
}
const none = (query: Query): unknown => (query.record ? undefined : []);

// Requête la plus récente : celle que la façade garde (latest-wins).
function latest(context: Context): Pending {
    const entry = context.transport.requests[context.transport.requests.length - 1];
    if (!entry) throw new Error('aucune requête');
    return entry;
}

// Toute écriture sur une Donnée gelée échoue (module strict).
function expectReadOnly(value: unknown): void {
    if (Array.isArray(value)) {
        expect(() => (value as unknown[]).push(undefined)).toThrow();
        for (const item of value) expectReadOnly(item);
    } else if (value !== null && typeof value === 'object') {
        expect(() => {
            (value as Record<string, unknown>)['conformance_write'] = 1;
        }).toThrow();
        for (const item of Object.values(value)) expectReadOnly(item);
    }
}

describe('usePageComposition : contrat des lectures (X5, D-X5-3)', () => {
    it('expose exactement la table api, en Données lisibles', async () => {
        const context = setup();
        await settle();
        expectContract(context);
    });

    for (const query of QUERIES) {
        it(query.name + ' : montage, lecture initiale sans rien appeler', async () => {
            const context = setup();
            await settle();
            expect(context.transport.requests.length).toBe(opened());
            expect(context.at(query.name + '.state')).toBe(query.initial ? 'loading' : 'idle');
        });

        if (query.protected)
            it(query.name + ' : session déconnectée, load accepté, aucune requête et état idle', async () => {
                const context = setup({ connected: false });
                await settle();
                await accept(context, query.name + '.load', query.input);
                await settle();
                expect(context.transport.requests.length).toBe(opened((other) => !other.protected));
                expect(context.at(query.name + '.state')).toBe('idle');
                const items = shown(context, query);
                expect(items).toEqual(none(query));
                expectReadOnly(items);
            });

        it(query.name + ' : load accepté, puis une seule requête de plus', async () => {
            const context = setup();
            await settle();
            const before = context.transport.requests.length;
            await accept(context, query.name + '.load', query.input);
            await settle();
            expect(context.transport.requests.length).toBe(before + 1);
        });

        it(query.name + ' : deux load, ses requêtes précédentes sont annulées, pas les autres', async () => {
            const context = setup();
            await settle();
            await accept(context, query.name + '.load', query.input);
            await accept(context, query.name + '.load', query.input);
            await settle();
            const cancelled = context.transport.requests.map((entry) => entry.cancelled);
            expect(cancelled.slice(0, opened()).filter(Boolean).length).toBe(query.initial ? 1 : 0);
            expect(cancelled.slice(opened())).toEqual([true, false]);
        });

        it(query.name + ' : démontage, la requête en vol est annulée', async () => {
            const context = setup();
            await settle();
            await accept(context, query.name + '.load', query.input);
            await settle();
            const entry = latest(context);
            context.unmount();
            expect(entry.cancelled).toBe(true);
        });

        it(query.name + ' : adresse de service absente, erreur 0 sans requête', async () => {
            const context = setup({ address: false });
            await accept(context, query.name + '.load', query.input);
            await settle();
            expect(context.transport.requests).toEqual([]);
            expect(context.at(query.name + '.state')).toBe('error');
            expect(context.at(query.name + '.error')).toBe(0);
            expect(shown(context, query)).toEqual(none(query));
        });

        it(query.name + ' : succès, lignes et pagination en Données gelées', async () => {
            const context = setup();
            await accept(context, query.name + '.load', query.input);
            await settle();
            context.transport.respond(latest(context), 200, query.response);
            await settle();
            expect(context.at(query.name + '.state')).toBe('success');
            const items = shown(context, query);
            if (query.record) expect(items).toBeDefined();
            else expect((items as readonly unknown[]).length).toBe(1);
            for (const path of query.record ? ['record', 'state', 'error'] : ['items', 'state', 'error', 'pagination'])
                expect(isData(context.at(query.name + '.' + path)), path).toBe(true);
            expectReadOnly(items);
            if (!query.record) expectReadOnly(context.at(query.name + '.pagination'));
        });

        it(query.name + ' : échec après succès, aucune ligne et statut seul', async () => {
            const context = setup();
            await accept(context, query.name + '.load', query.input);
            await settle();
            context.transport.respond(latest(context), 200, query.response);
            await settle();
            await accept(context, query.name + '.reload', {});
            await settle();
            context.transport.respond(latest(context), 500, { message: 'secret serveur' });
            await settle();
            expect(context.at(query.name + '.state')).toBe('error');
            expect(context.at(query.name + '.error')).toBe(500);
            expect(shown(context, query)).toEqual(none(query));
            expect(isData(shown(context, query))).toBe(true);
        });

        // Lot 2, commit 10 (L-10-4) : une valeur de route refusée (règle R0,
        // type) rend le nœud \`not-found\`, sans requête.
        if (query.route)
            it(query.name + ' : valeur de route refusée, not-found et aucune requête pour elle', async () => {
                const context = setup({ params: Object.fromEntries(NAMES.map((name) => [name, 'a;b'])) });
                await settle();
                expect(context.transport.requests.length).toBe(opened((other) => !other.route));
                expect(context.at(query.name + '.state')).toBe('not-found');
            });
    }
});
`;
}
