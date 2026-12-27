import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';
import {
    assertArtifactPlan,
    bindRenderedArtifacts,
    buildArtifactPlan,
} from './core/artifact-plan.mjs';
import { compilePageExecutionPlan } from './core/page-execution-plan.mjs';
import { computeAngularPageCompositionTarget } from './page-composition-targets.mjs';
import { assertListQueryV2RendererModel } from './renderers/list-query-v2-renderer-shared.mjs';
import { ANGULAR_SESSION_PAGE_CAPABILITIES } from './renderers/page-composition-renderer-shared.mjs';
import {
    validateApplicationDesign,
    validateApplicationDesignWithDependencies,
} from './core/application-design.mjs';
import {
    actionGraphTypeAtPointer,
    projectActionResultGraph,
} from './core/action-request-result-graph.mjs';
import {
    canonicalSessionPath,
    resolveApplicationSession,
    validateApplicationSessions,
} from './core/application-design-session.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';

for (const domain of SESSION_FIXTURE_DOMAINS) {
    test(`session déclarative fermée et traçable : ${domain}`, async (t) => {
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        const { design, schemas, contracts, contract } = fixture;
        const query = fixture.queryModel.queries[0];
        assert.deepEqual(query.transport.envelope, {
            kind: 'object',
            error_field: fixture.names.error,
            message_field: fixture.names.message,
            data_field: 'data',
        });
        assert.equal(
            query.wire_model.fields.find((field) => field.name === 'id').type
                .name,
            'string'
        );
        // X5 C2 : une lecture de session est au profil extérieur ; seul le
        // rendu qui déclare ce profil l'accepte.
        const external = { page: true, queryParameters: true, external: true };
        assert.equal(
            assertListQueryV2RendererModel(
                fixture.queryModel,
                'angular',
                external
            ),
            query
        );
        assert.throws(
            () =>
                assertListQueryV2RendererModel(fixture.queryModel, 'angular', {
                    page: true,
                    queryParameters: true,
                }),
            /uses the external profile without its renderer/
        );
        // Lot 2, commit 8 (L-8-5) : l'enveloppe \`none\` est admise au profil
        // extérieur ; une enveloppe à statut reste refusée.
        const withoutEnvelope = structuredClone(fixture.queryModel);
        withoutEnvelope.queries[0].transport.envelope = { kind: 'none' };
        assert.doesNotThrow(() =>
            assertListQueryV2RendererModel(withoutEnvelope, 'angular', external)
        );
        const statusEnvelope = structuredClone(fixture.queryModel);
        statusEnvelope.queries[0].transport.envelope = {
            kind: 'status-object',
        };
        assert.throws(
            // X5 C6 (B) : la lecture d'observatory est paginée ; les capacités
            // déclarées (\`external\`) laissent la validation atteindre
            // l'enveloppe, qui est ce que ce cas refuse.
            () =>
                assertListQueryV2RendererModel(
                    statusEnvelope,
                    'angular',
                    external
                ),
            /requires the proven JSON object envelope/
        );
        // X5 C6 (B) : une lecture paginée sans la capacité \`page\` du rendu
        // est refusée (observatory) ; une liste n'en dépend pas.
        if (domain === 'observatory')
            assert.throws(
                () =>
                    assertListQueryV2RendererModel(
                        fixture.queryModel,
                        'angular',
                        { queryParameters: true, external: true }
                    ),
                /^Error: angular list-query v2 renderer: observatory-catalogue uses pagination without a runtime oracle$/
            );
        else
            assert.equal(
                assertListQueryV2RendererModel(fixture.queryModel, 'angular', {
                    queryParameters: true,
                    external: true,
                }),
                query
            );
        // Lot 2, commit 8 (L-8-6) : tous les primitifs sont lus au profil
        // extérieur, sauf \`binary\` (commit 9), refusé et nommé.
        const uuidWire = structuredClone(fixture.queryModel);
        uuidWire.queries[0].wire_model.fields.find(
            (field) => field.name === 'id'
        ).type.name = 'uuid';
        assert.doesNotThrow(() =>
            assertListQueryV2RendererModel(uuidWire, 'angular', external)
        );
        const unsupportedWire = structuredClone(fixture.queryModel);
        unsupportedWire.queries[0].wire_model.fields.find(
            (field) => field.name === 'id'
        ).type.name = 'binary';
        assert.throws(
            () =>
                assertListQueryV2RendererModel(
                    unsupportedWire,
                    'angular',
                    external
                ),
            /LIST_QUERY_EXTERNAL_READ_TYPE: read field id has type primitive:binary without a socle decoder/
        );
        assert.deepEqual(
            validateApplicationDesign(
                design,
                schemas['application-design'],
                contracts
            ),
            []
        );
        assert.deepEqual(
            await validateApplicationDesignWithDependencies({
                design,
                applicationDesignSchema: schemas['application-design'],
                backendContractSchema: schemas['backend-contract'],
                workspaceRoot: fixture.root,
            }),
            []
        );
        assert.equal(fixture.networkVerified, false);
        assert.ok(
            contract.sources.every((entry) => entry.status === 'planned')
        );
        assert.ok(design.pages.every((entry) => entry.id.startsWith('page_')));
        const resolved = resolveApplicationSession(
            design,
            design.experiences[0],
            contracts
        );
        assert.ok(resolved);
        // Lot 2, commit 4 : la résolution refuse aussi `memory`, schéma
        // contourné (seule `tab` est admise).
        const memory = structuredClone(design);
        memory.experiences[0].session.storage = 'memory';
        assert.throws(
            () =>
                resolveApplicationSession(
                    memory,
                    memory.experiences[0],
                    contracts
                ),
            /APP_SESSION_BINDING/
        );
        // … et le SCHÉMA la refuse lui-même, avant la résolution (deux
        // gardes : le code de refus nomme celle qui parle).
        assert.deepEqual(
            validateApplicationSessions(
                memory,
                schemas['application-design'],
                contracts
            ),
            ['APP_SESSION_SCHEMA']
        );
        const session = design.experiences[0].session;
        const mutations = [
            (value) => {
                value.storage = 'local';
            },
            // Lot 2, commit 4 (§ 22) : `memory` est REMPLACÉE par `tab`, pas
            // admise à côté.
            (value) => {
                value.storage = 'memory';
            },
            (value) => {
                value.projection.token_pointer = '/unresolved';
            },
            (value) => {
                value.projection.token_pointer = '/toString';
            },
            (value) => {
                value.projection.subject_pointer =
                    value.projection.token_pointer;
            },
            (value) => {
                value.stages[0].predicate.operator =
                    value.stages[0].predicate.operator === 'is-true'
                        ? 'is-null'
                        : 'is-true';
            },
            (value) => {
                value.stages[0].predicate.pointer = '/unresolved';
            },
            (value) => {
                value.stages[0].completion.producer.response_status = 401;
            },
            (value) => {
                value.stages[1].completion.result_condition.pointer = '/absent';
            },
            (value) => {
                value.protected_operations[0].path = '/invented';
            },
            (value) => {
                value.protected_operations.pop();
            },
            (value) => {
                value.permissions_from_role = true;
            },
        ];
        for (const mutate of mutations) {
            const changed = structuredClone(design);
            mutate(changed.experiences[0].session);
            assert.notDeepEqual(
                validateApplicationDesign(
                    changed,
                    schemas['application-design'],
                    contracts
                ),
                []
            );
        }
        assert.deepEqual(design.experiences[0].session, session);
        const graph = projectActionResultGraph(contract.models, [
            session.producer.result_model_id,
        ]);
        const token = actionGraphTypeAtPointer(
            graph,
            session.producer.result_model_id,
            session.projection.token_pointer
        );
        assert.equal(token.type.name, 'string');
        assert.throws(() =>
            actionGraphTypeAtPointer(
                graph,
                session.producer.result_model_id,
                '/~2'
            )
        );
        const old = structuredClone(design);
        old.schema_version = '1.0.0';
        assert.notDeepEqual(
            validateApplicationDesign(
                old,
                schemas['application-design'],
                contracts
            ),
            []
        );
    });
}

for (const domain of SESSION_FIXTURE_DOMAINS) {
    test(`artefacts de page dérivés des éléments déclarés : ${domain}`, async (t) => {
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        const pages = [...fixture.pages.values()];
        const common = [
            'domain-model',
            'response-decoder',
            'integration-client',
            'execution-controller',
            'runtime-binding',
            'public-api',
        ];
        for (const path of ['/catalogue', '/agree', '/enter']) {
            const { plan } = pages.find(({ page }) => page.path === path);
            const command = path !== '/catalogue';
            assert.equal(plan.query_nodes.length, command ? 0 : 1);
            assert.equal(plan.command_nodes.length, command ? 1 : 0);
            // Lot 2, commit 4 : la capacité de session de l'onglet, exigée
            // par le plan et offerte par la composition (des DEUX côtés).
            assert.ok(plan.required_capabilities.includes('session.tab@1'));
            assert.ok(
                ANGULAR_SESSION_PAGE_CAPABILITIES.includes('session.tab@1')
            );
            for (const capabilities of [
                plan.required_capabilities,
                ANGULAR_SESSION_PAGE_CAPABILITIES,
            ])
                assert.equal(capabilities.includes('session.memory@1'), false);
            const artifactPlan = buildArtifactPlan(plan, 'page-execution-plan');
            const expected = [
                ...common,
                ...(command ? ['input-validator'] : []),
            ].sort();
            assert.deepEqual(
                artifactPlan.artifacts.map(({ id }) => id).sort(),
                expected
            );
            assertArtifactPlan(artifactPlan, plan, 'page-execution-plan');
            for (const artifact of artifactPlan.artifacts)
                for (const dependency of artifact.depends_on)
                    assert.ok(expected.includes(dependency));
            if (command) {
                const incomplete = structuredClone(artifactPlan);
                incomplete.artifacts = incomplete.artifacts.filter(
                    ({ id }) => id !== 'input-validator'
                );
                assert.throws(
                    () =>
                        assertArtifactPlan(
                            incomplete,
                            plan,
                            'page-execution-plan'
                        ),
                    /responsibilities mismatch/
                );
            }
            if (path === '/enter') continue;
            if (command)
                assert.equal(
                    fixture.actions.get(`${domain}-agree`).model.actions[0].port
                        .input.kind,
                    'none'
                );
            const { angular } = await computeAngularPageCompositionTarget({
                plan,
                artifactRoot: fixture.root,
                hostBindings: fixture.hostBindings,
            });
            if (path === '/catalogue') {
                const facade = Object.entries(angular.files).find(([file]) =>
                    file.endsWith(`/${domain}-catalogue.facade.ts`)
                );
                assert.ok(facade, 'façade catalogue compilée');
                assert.match(
                    facade[1],
                    /\$localize`[^\n]*@@socle\.error\.read:/
                );
            }
            const bindings = Object.fromEntries(
                angular.artifacts.map(({ path, artifact_id: id }) => [path, id])
            );
            assert.deepEqual(
                bindRenderedArtifacts(artifactPlan, angular.files, bindings)
                    .artifacts,
                angular.artifacts
            );
            const missingId = command
                ? 'input-validator'
                : 'integration-client';
            const missingPaths = angular.artifacts
                .filter(({ artifact_id: id }) => id === missingId)
                .map(({ path }) => path);
            assert.ok(missingPaths.length > 0);
            const incompleteFiles = { ...angular.files };
            const incompleteBindings = { ...bindings };
            for (const path of missingPaths) {
                delete incompleteFiles[path];
                delete incompleteBindings[path];
            }
            assert.throws(
                () =>
                    bindRenderedArtifacts(
                        artifactPlan,
                        incompleteFiles,
                        incompleteBindings
                    ),
                new RegExp(`artifact plan: ${missingId}: not materialized`)
            );
        }
        const empty = pages.find(({ page }) => page.path === '/dashboard');
        assert.equal(empty.plan, null);
        assert.throws(
            () =>
                compilePageExecutionPlan({
                    pageContract: empty.artifact,
                    applicationDesignSchema:
                        fixture.schemas['application-design'],
                    pageExecutionPlanSchema:
                        fixture.schemas['page-execution-plan'],
                }),
            /a composed plan requires at least one query node and one command node/
        );
    });
}

test('chemins canoniques : aucun protocole, encodage, fragment ou traversée', () => {
    for (const path of [
        '/',
        '/catalogue',
        '/a-b/c_d',
        '/' + 'x'.repeat(513),
        '/s'.repeat(34),
    ])
        assert.equal(canonicalSessionPath(path), path);
    for (const path of [
        '//host',
        'https://host/a',
        '/a?token=x',
        '/a#x',
        '/%61',
        '/a/../b',
        '/a\\b',
        '/a/',
        'javascript:x',
    ])
        assert.equal(canonicalSessionPath(path), null);
});

test('le plan de la page conserve la source explicite du chemin', async (t) => {
    const fixture = await createApplicationSessionFixture({
        editDesign(design) {
            const list = design.pages.find(
                (page) => page.path === '/restricted'
            );
            const child = design.pages.find(
                (page) => page.path === '/catalogue'
            );
            child.access.path_from_page_id = list.id;
        },
    });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const { design, schemas, contracts, pages } = fixture;
    assert.deepEqual(
        validateApplicationDesign(
            design,
            schemas['application-design'],
            contracts
        ),
        []
    );
    const list = design.pages.find((page) => page.path === '/restricted');
    const child = design.pages.find((page) => page.path === '/catalogue');
    assert.equal(
        pages.get(child.id).plan.page.access.path_from_page_id,
        list.id
    );
});
