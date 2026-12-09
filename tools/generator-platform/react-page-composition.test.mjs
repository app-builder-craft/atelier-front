// Lot 2, étape D, commit 12 : composition de page React extérieure
// (`renderers/react-page-composition-renderer.mjs`), rendue pour les pages à
// plan de la fixture de session (deux domaines aux structures différentes) et
// pour une page PARAMÉTRÉE (forme de `test-support/session-detail-page.mjs` :
// fiche liée au paramètre de route). Les primitives sont des cibles minimales :
// ce test juge la COMPOSITION (table `api`, imports fermés, navigation bornée,
// capacités, liaisons d'hôte, rendu stable) ; son exécution native (specs
// rendues sous jsdom) est prouvée par le banc et la preuve native du socle
// React.
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';

import ts from 'typescript';

import { validatePageExecutionCapabilities } from './core/page-execution-plan.mjs';
import {
    externalCompositionApi,
    nodeMembers,
} from './renderers/angular-page-composition-api.mjs';
import { ROUTE_VALUE } from './renderers/angular-page-composition-route.mjs';
import { ANGULAR_SESSION_PAGE_CAPABILITIES } from './renderers/page-composition-renderer-shared.mjs';
import {
    assertReactCompositionImports,
    REACT_PAGE_COMPOSITION_CAPABILITIES,
    renderReactPageComposition,
} from './renderers/react-page-composition-renderer.mjs';
import { camelCase, pascalCase } from './renderers/shared.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';
import { DETAIL_PAGES } from './test-support/session-detail-page.mjs';

const SESSION = '../../../../session';
const HOST = Object.freeze({
    schema_version: '1.1.0',
    kind: 'react-page-host-bindings',
    session: { module: SESSION, token: 'useSocle' },
    connectivity: { module: `${SESSION}/connectivity`, token: 'useOnline' },
    services: {},
});
const COMPOSITION = 'src/page-composition.ts';
const API = 'src/page-composition.api.ts';
const UUID = '00000000-0000-4000-8000-000000000000';

// Cibles minimales des primitives et nœuds extérieurs (chemins du socle).
function nodes(plan, sampleInput = {}) {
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

function rendered(plan, host = HOST, sampleInput = {}) {
    const { rendered: targets, externalNodes } = nodes(plan, sampleInput);
    return renderReactPageComposition(plan, targets, host, { externalNodes });
}
const render = (plan, host, sampleInput) =>
    rendered(plan, host, sampleInput).files;

// Pages à plan de la fixture d'un domaine (fixture effacée à la fin).
async function fixturePlans(t, domain) {
    const fixture = await createApplicationSessionFixture({ domain });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    return [...fixture.pages.values()]
        .filter(({ plan }) => plan)
        .map(({ page, plan }) => ({ path: page.path, plan }));
}

// Page paramétrée : la lecture de la page à lecture devient une FICHE liée
// au paramètre de route du domaine (forme de `session-detail-page.mjs`).
function detailPlan(plan, domain, target = 'path') {
    const form = DETAIL_PAGES[domain];
    const detail = structuredClone(plan);
    const [node] = detail.query_nodes;
    node.read = 'record';
    node.input_bindings = [
        {
            input_field: form.parameter.name,
            source: { kind: 'route', ref: form.parameter.name },
            target: {
                kind: 'backend-parameter',
                in: target,
                name: form.operationParameter,
            },
            type: { kind: 'primitive', name: form.parameter.type },
        },
    ];
    return {
        plan: detail,
        sample: {
            [form.parameter.name]: form.parameter.type === 'integer' ? 7 : UUID,
        },
    };
}

// Membres rendus de `usePageComposition` : clés de l'objet gelé que rend son
// `useMemo`, et clés de chaque racine gelée.
function renderedMembers(source) {
    const file = ts.createSourceFile(
        'page-composition.ts',
        source,
        ts.ScriptTarget.Latest,
        true
    );
    const hook = file.statements.find(
        (statement) =>
            ts.isFunctionDeclaration(statement) &&
            statement.name?.text === 'usePageComposition'
    );
    assert.ok(hook, 'usePageComposition absente');
    const returned = hook.body.statements.find(ts.isReturnStatement);
    const memo = returned.expression;
    assert.equal(
        memo.expression.text,
        'useMemo',
        'la composition rend un useMemo'
    );
    const frozen = memo.arguments[0].body;
    assert.equal(
        frozen.expression.getText(file),
        'Object.freeze',
        'composition gelée'
    );
    const roots = {};
    for (const property of frozen.arguments[0].properties) {
        const name = property.name.text;
        roots[name] = ts.isShorthandPropertyAssignment(property)
            ? null
            : (property.initializer.arguments?.[0]?.properties?.map(
                  (member) => member.name.text
              ) ?? null);
    }
    return roots;
}

function apiTable(source) {
    const match = /export const PAGE_COMPOSITION_API = (.*) as const;/.exec(
        source
    );
    assert.ok(match, 'table api absente');
    return JSON.parse(match[1]);
}

function assertSyntax(files, label) {
    for (const [path, text] of Object.entries(files)) {
        if (!path.endsWith('.ts')) continue;
        const { diagnostics } = ts.transpileModule(text, {
            reportDiagnostics: true,
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ES2022,
            },
        });
        assert.deepEqual(
            diagnostics.map(({ messageText }) =>
                ts.flattenDiagnosticMessageText(messageText, ' ')
            ),
            [],
            `${label} ${path} : TypeScript rendu sans erreur de syntaxe`
        );
    }
}

for (const domain of SESSION_FIXTURE_DOMAINS) {
    test(`membres exacts de la table api, rendu stable : ${domain}`, async (t) => {
        const pages = await fixturePlans(t, domain);
        assert.ok(
            pages.some(({ plan }) => plan.query_nodes.length > 0) &&
                pages.some(({ plan }) => plan.session.effects.length > 0),
            `${domain} : la fixture a une page à lecture et une page productrice de session`
        );
        for (const { path, plan } of pages) {
            const { files, bindings } = rendered(plan);
            const api = externalCompositionApi(plan);
            assert.deepEqual(
                apiTable(files[API]),
                JSON.parse(JSON.stringify(api)),
                `${domain} ${path} : table api de l'assertion de type`
            );
            const roots = renderedMembers(files[COMPOSITION]);
            const expected = [
                ...new Set(api.map((entry) => entry.path.split('.')[0])),
            ];
            assert.deepEqual(
                Object.keys(roots),
                expected,
                `${domain} ${path} : racines de la composition`
            );
            for (const root of expected)
                if (roots[root] !== null)
                    assert.deepEqual(
                        roots[root],
                        nodeMembers(api, root).map(({ member }) => member),
                        `${domain} ${path} : membres de ${root}`
                    );
            const commands = plan.command_nodes.length > 0;
            const queries = plan.query_nodes.length > 0;
            assert.deepEqual(
                Object.keys(files)
                    .filter(
                        (file) => !file.includes('/') || file.startsWith('src/')
                    )
                    .sort(),
                [
                    'src/index.ts',
                    API,
                    ...(commands
                        ? ['src/page-composition.contract.spec.ts']
                        : []),
                    'src/page-composition.providers.ts',
                    ...(queries
                        ? ['src/page-composition.queries.spec.ts']
                        : []),
                    COMPOSITION,
                ].sort(),
                `${domain} ${path} : fichiers de la composition`
            );
            assert.deepEqual(
                Object.fromEntries(
                    Object.entries(bindings).filter(([file]) =>
                        file.startsWith('src/')
                    )
                ),
                {
                    'src/index.ts': 'public-api',
                    [API]: 'execution-controller',
                    ...(commands
                        ? {
                              'src/page-composition.contract.spec.ts':
                                  'execution-controller',
                          }
                        : {}),
                    'src/page-composition.providers.ts': 'runtime-binding',
                    ...(queries
                        ? {
                              'src/page-composition.queries.spec.ts':
                                  'execution-controller',
                          }
                        : {}),
                    [COMPOSITION]: 'execution-controller',
                },
                `${domain} ${path} : rôles des fichiers de la composition`
            );
            const source = files[COMPOSITION];
            assert.equal(
                source.split(
                    "if (this.socle.session.epoch() !== epoch) throw new Error('PAGE_SESSION_CHANGED');"
                ).length - 1,
                plan.command_nodes.length,
                `${domain} ${path} : époque de session relue après chaque envoi`
            );
            for (const node of plan.query_nodes)
                assert.ok(
                    source.includes(
                        `error: snapshot.${camelCase(node.id)}.error?.statusCode,`
                    ),
                    `${domain} ${path} : erreur de lecture réduite à son statut`
                );
            assert.deepEqual(
                render(plan),
                files,
                `${domain} ${path} : rendu stable à l'octet`
            );
            assertSyntax(files, `${domain} ${path}`);
        }
    });

    test(`navigation bornée à la destination de la session : ${domain}`, async (t) => {
        for (const { path, plan } of await fixturePlans(t, domain)) {
            const source = render(plan)[COMPOSITION];
            const effects = plan.session.effects;
            assert.equal(
                source.split('navigate(').length - 1,
                effects.length,
                `${domain} ${path} : une navigation par commande productrice de session`
            );
            assert.equal(
                source.split('navigate(destination, { replace: true });')
                    .length - 1,
                effects.length,
                `${domain} ${path} : navigation vers la destination rendue seulement`
            );
            assert.equal(
                source.includes('useNavigate'),
                effects.length > 0,
                `${domain} ${path} : routeur appelé seulement pour une session`
            );
            for (const effect of effects)
                assert.ok(
                    source.includes(
                        effect.kind === 'establish'
                            ? `this.socle.session.establish(${JSON.stringify(effect.producer)}, canonical, epoch)`
                            : `this.socle.session.complete(${JSON.stringify(effect.stage_id)}, ${JSON.stringify(effect.producer)}, canonical, epoch)`
                    ),
                    `${domain} ${path} : transition ${effect.kind} de ${effect.node_id}`
                );
        }
    });

    test(`page paramétrée : fiche liée à la route, conversion unique : ${domain}`, async (t) => {
        const [catalogue] = (await fixturePlans(t, domain)).filter(
            ({ plan }) => plan.query_nodes.length > 0
        );
        const { plan, sample } = detailPlan(catalogue.plan, domain);
        const files = render(plan, HOST, sample);
        const source = files[COMPOSITION];
        const [node] = plan.query_nodes;
        const name = camelCase(node.id);
        assert.ok(
            source.includes(ROUTE_VALUE),
            `${domain} : routeValue rendue depuis la source unique`
        );
        assert.ok(
            source.includes(
                `state: snapshot.${name}NotFound ? 'not-found' : snapshot.${name}.state,`
            ),
            `${domain} : valeur refusée → not-found`
        );
        assert.ok(
            source.includes(`record: snapshot.${name}.record,`),
            `${domain} : la fiche publie son enregistrement`
        );
        assert.match(
            source,
            /import \{ requestPath as \w+NodeFacadeRequestPath \} from '[^']+\.source';/,
            `${domain} : la valeur est jugée par la lecture elle-même`
        );
        assert.ok(
            source.includes(
                `params[${JSON.stringify(DETAIL_PAGES[domain].parameter.name)}] ?? null`
            ),
            `${domain} : paramètre de route lu par useParams`
        );
        assert.match(
            files['src/page-composition.queries.spec.ts'],
            /valeur de route refusée, not-found et aucune requête/,
            `${domain} : cas de refus de route dans la spec rendue`
        );
        assertSyntax(files, `${domain} détail`);
        const query = detailPlan(catalogue.plan, domain, 'query');
        assert.throws(
            () => render(query.plan, HOST, query.sample),
            /PAGE_ROUTE_BINDING: .* binds query:/,
            `${domain} : une liaison de route vers un paramètre de requête est refusée`
        );
    });
}

test('capacités React : celles de la session Angular, et chaque plan les trouve', async (t) => {
    assert.deepEqual(
        [...REACT_PAGE_COMPOSITION_CAPABILITIES].sort(),
        [...ANGULAR_SESSION_PAGE_CAPABILITIES].sort(),
        'capacités React égales à celles de la session Angular'
    );
    assert.ok(REACT_PAGE_COMPOSITION_CAPABILITIES.includes('session.tab@1'));
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const { path, plan } of await fixturePlans(t, domain))
            assert.deepEqual(
                validatePageExecutionCapabilities(
                    plan,
                    REACT_PAGE_COMPOSITION_CAPABILITIES
                ),
                [],
                `${domain} ${path} : capacités exigées offertes par React`
            );
});

test('imports fermés : chaque forme hors liste est refusée par la garde', async (t) => {
    const [domain] = SESSION_FIXTURE_DOMAINS;
    const pages = await fixturePlans(t, domain);
    const { plan } = pages.find(({ plan }) => plan.session.effects.length > 0);
    const files = render(plan);
    const source = files[COMPOSITION];
    const { rendered, externalNodes } = nodes(plan);
    const descriptors = rendered.map(({ kind, nodeId, target }) => {
        const node = [...plan.query_nodes, ...plan.command_nodes].find(
            (entry) => entry.id === nodeId
        );
        return {
            kind,
            node,
            target,
            facadeName: `${pascalCase(node.primitive_ref.operation_id)}Facade`,
            facadeAlias: `${pascalCase(node.id)}NodeFacade`,
            module: externalNodes[nodeId].module,
        };
    });
    assert.doesNotThrow(
        () => assertReactCompositionImports(source, descriptors, HOST),
        'la composition rendue passe sa garde'
    );
    const facadeImport =
        /^import type (\{ [^}]+ \} from '[^']+\.facade';)$/m.exec(source);
    assert.ok(facadeImport, 'import de type de la façade rendu');
    const cases = [
        [
            "import { useLayoutEffect } from 'react';",
            /imports useLayoutEffect from react/,
            'nom React hors liste',
        ],
        ["import { pipe } from 'rxjs';", /imports rxjs/, 'module hors liste'],
        [
            "import * as React from 'react';",
            /import outside the closed list/,
            "forme d'import hors liste",
        ],
        [
            `import ${facadeImport[1]}`,
            /imports .*\.facade/,
            'façade importée en valeur (la composition ne la construit pas)',
        ],
        [
            "const away = (navigate: (to: string) => void) => navigate('/ailleurs');",
            /navigates outside the session destination/,
            'navigation hors de la destination de la session',
        ],
        [
            'const host = window.location.host;',
            /names a browser global/,
            'global du navigateur',
        ],
        [
            "const call = () => fetch('/api');",
            /names a browser global/,
            'appel HTTP direct',
        ],
    ];
    for (const [line, refusal, label] of cases)
        assert.throws(
            () =>
                assertReactCompositionImports(
                    `${line}\n${source}`,
                    descriptors,
                    HOST
                ),
            refusal,
            `garde : ${label}`
        );
});

test('liaisons d’hôte et profil : refus nommés', async (t) => {
    const [domain] = SESSION_FIXTURE_DOMAINS;
    const { plan } = (await fixturePlans(t, domain))[0];
    for (const [host, refusal, label] of [
        [
            {
                ...HOST,
                session: { ...HOST.session, token: 'APPLICATION_SESSION' },
            },
            /PAGE_SESSION_HOST_BINDING/,
            'jeton de session Angular',
        ],
        [
            { ...HOST, kind: 'angular-page-host-bindings' },
            /PAGE_SESSION_HOST_BINDING/,
            'genre de liaison Angular',
        ],
        [
            { ...HOST, session: { ...HOST.session, module: '/abs/session' } },
            /PAGE_SESSION_HOST_BINDING/,
            'module de session absolu',
        ],
        [
            {
                ...HOST,
                connectivity: {
                    ...HOST.connectivity,
                    token: 'ApplicationConnectivity',
                },
            },
            /PAGE_CONNECTIVITY_HOST_BINDING/,
            'jeton de connectivité Angular',
        ],
        [
            { ...HOST, connectivity: undefined },
            /PAGE_REACT_EXTERNAL_ONLY/,
            'sans liaison de connectivité (profil interne)',
        ],
    ])
        assert.throws(() => render(plan, host), refusal, `hôte : ${label}`);
    assert.throws(
        () => render({ ...plan, schema_version: '1.0.0' }),
        /PAGE_REACT_EXTERNAL_ONLY/,
        'plan sans session : refusé'
    );
});

test('permissions : port requis, autorisation et permissions manquantes rendues', () => {
    const node = (id, permissions) => ({
        id,
        primitive_ref: {
            uri: `libs/fixture-socle/src/actions/${id}-op/execution-model.json`,
            kind: 'action-request-execution-model',
            schema_version: '1.1.0',
            operation_id: `${id}-op`,
        },
        operation_ref: { contract_id: 'fixture-api', operation_id: `${id}-op` },
        input_bindings: [],
        authorization: permissions
            ? { mode: 'required', permissions, denied_behavior: 'hide' }
            : { mode: 'none' },
        invalidates: [],
    });
    const plan = {
        schema_version: '1.1.0',
        kind: 'page-execution-plan',
        session: { effects: [] },
        query_nodes: [],
        command_nodes: [node('archive', ['archive.write', 'archive.read'])],
    };
    const source = render(plan)[COMPOSITION];
    assert.match(
        source,
        /export const PageActionPermissionContext = createContext<PageActionPermissionPort \| null>\(null\);/,
        'port des permissions rendu'
    );
    assert.ok(
        source.includes(
            'authorized: ["archive.write","archive.read"].every((permission) => permissions.has(permission)),'
        ),
        'autorisation : toutes les permissions'
    );
    assert.ok(
        source.includes(
            '["archive.write","archive.read"].filter((permission) => !permissions.has(permission))'
        ),
        'permissions manquantes passées à l’envoi'
    );
    assert.ok(
        source.includes(
            'if (missing.length > 0) throw new PageActionPermissionDeniedError(missing);'
        ),
        'envoi refusé sans permission'
    );
    assert.throws(
        () =>
            render({
                ...plan,
                command_nodes: [node('archive', [])],
            }),
        /authorization required without permissions/,
        'autorisation requise sans permission : refusée'
    );
});
