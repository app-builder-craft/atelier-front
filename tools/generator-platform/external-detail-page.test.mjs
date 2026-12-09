// Lot 2, commit 10 (conception v1 § 4.5 ; remise de l'étape C, L-10-4 et
// L-10-5) : page PARAMÉTRÉE d'un produit extérieur (deux produits fictifs).
// La fiche publiée par `generate:list-query` est liée au paramètre de route
// de la page ; le plan la marque `record`, la composition la lit à chaque
// valeur de route admise par la validation de la lecture elle-même, et rend
// `not-found` sans requête sinon. Le runner injecté ne compile rien : la
// chaîne native est prouvée par `page-route-native.test.mjs`.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import ts from 'typescript';

import {
    planExternalListQuery,
    publishExternalListQuery,
} from './core/external-list-query.mjs';
import { planExternalPageComposition } from './core/external-page-composition.mjs';
import {
    planExternalPagePlan,
    publishExternalPagePlan,
} from './core/external-page-plan.mjs';
import { validatePageExecutionPlan } from './core/page-execution-plan.mjs';
import {
    renderCompositionApiAssertion,
    RECORD_MEMBER_KINDS,
} from './renderers/angular-page-composition-api.mjs';
import {
    jsonReads,
    renderRouteReads,
} from './renderers/angular-page-composition-route.mjs';
import { renderTypedRequestPath } from './renderers/list-query-entity-renderer.mjs';
import { hash } from './test-support/external-application-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import { compositionFile } from './test-support/external-query-page.mjs';
import {
    addDetailPage,
    DETAIL_PAGES,
    detailPageId,
} from './test-support/session-detail-page.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';
import { loadJson } from './validate-ir.mjs';

const native = () => ({ run: () => undefined });

// Produit à page paramétrée, fiche publiée ; `edit` retouche la conception.
async function detailProduct(t, domain, edit) {
    const product = await sessionApp(t, domain, (context) => {
        addDetailPage(context, domain);
        edit?.(context);
    });
    const base = `descriptions/session-${domain}`;
    const uri = `${base}/backend.json`;
    const document = await readFile(join(product.root, uri));
    const backend = {
        contract: JSON.parse(document.toString('utf8')),
        document,
        uri,
        sha256: hash(document),
    };
    const definitionPath = `${base}/queries/${domain}-inspect.json`;
    await mkdir(dirname(join(product.root, definitionPath)), {
        recursive: true,
    });
    await writeFile(
        join(product.root, definitionPath),
        `${JSON.stringify(entityReadDefinitions(backend, domain).inspect, null, 2)}\n`
    );
    const read = { ...product.base, definitionPath };
    const plan = await planExternalListQuery(read);
    await publishExternalListQuery(
        { ...read, expectedPlanId: plan.plan_id },
        native()
    );
    return {
        product,
        options: { ...product.base, pageId: detailPageId(domain) },
    };
}

test('L-10-4, L-10-5 : fiche liée à la route, plan et composition, deux produits', async (t) => {
    const schema = await loadJson(
        new URL('./schemas/page-execution-plan.schema.json', import.meta.url)
    );
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { options } = await detailProduct(t, domain);
        const form = DETAIL_PAGES[domain];
        const pagePlan = await planExternalPagePlan(options);
        const plan = JSON.parse(
            Object.entries(pagePlan.files).find(
                ([path]) => path.endsWith('.json') && path.includes('/plan/')
            )[1]
        );
        const [node] = plan.query_nodes;
        assert.equal(node.read, 'record');
        assert.deepEqual(node.input_bindings[0].source, {
            kind: 'route',
            ref: form.parameter.name,
        });
        assert.equal(node.input_bindings[0].target.in, 'path');
        assert.equal(plan.output_bindings[0].output.kind, 'record');
        assert.equal(plan.output_bindings[0].absent_text, 'Non renseigné');
        assert.deepEqual(validatePageExecutionPlan(plan, schema), []);
        const listed = structuredClone(plan);
        listed.output_bindings[0].output.kind = 'list';
        assert.ok(
            validatePageExecutionPlan(listed, schema).some((error) =>
                /output\.kind: expected record/.test(error)
            ),
            domain
        );
        await publishExternalPagePlan(
            { ...options, expectedPlanId: pagePlan.plan_id },
            native()
        );
        const composition = await planExternalPageComposition(options);
        const source = compositionFile(composition, 'page-composition.ts');
        assert.match(
            source,
            /import \{ requestPath as RecordNodeFacadeRequestPath \} from '[^']+\/[a-z-]+-inspect\.source';/
        );
        assert.match(
            source,
            /this\.route\.paramMap\.pipe\(takeUntilDestroyed\(\)\)\.subscribe/
        );
        assert.match(
            source,
            new RegExp(
                `routeValue\\(\\s*params\\.get\\('${form.parameter.name}'\\),\\s*'${form.parameter.type}'\\s*\\)`
            )
        );
        assert.match(source, /this\.recordNotFound\.set\(true\);\s*return;/);
        assert.match(
            source,
            /state: computed\(\(\) =>\s*this\.recordNotFound\(\) \? 'not-found' : this\.recordFacade\.state\(\)\s*\)/
        );
        assert.match(
            source,
            /record: computed\(\(\) => this\.recordFacade\.record\(\)\)/
        );
        assert.doesNotMatch(
            source,
            /recordFacade\.items|recordFacade\.pagination/
        );
        // Aucune lecture initiale sans valeur de route.
        assert.doesNotMatch(
            source,
            /onDestroy\(reset\);\s*this\.recordFacade\.load/
        );
        const api = compositionFile(composition, 'page-composition.api.ts');
        for (const [member, kind] of Object.entries(RECORD_MEMBER_KINDS))
            assert.match(
                api,
                new RegExp(`path: 'record\\.${member}',\\s*kind: '${kind}'`)
            );
        assert.doesNotMatch(api, /record\.items|record\.pagination/);
        // La fiche d'observatory lit un champ `json` ; celle d'equipment-hire
        // ne lit pas le sien (projection du fil).
        (domain === 'observatory' ? assert.match : assert.doesNotMatch)(
            api,
            /type PageJsonData =/
        );
        const spec = compositionFile(
            composition,
            'page-composition.queries.spec.ts'
        );
        assert.match(
            spec,
            /valeur de route refusée, not-found et aucune requête/
        );
        // Valeur de route d'exemple : celle que la lecture admet.
        assert.match(
            spec,
            new RegExp(
                `'?${form.parameter.name}'?: '${form.parameter.type === 'uuid' ? '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' : '1'}'`
            )
        );
        // La source de la fiche exporte sa validation de chemin.
        const readSource = await readFile(
            join(
                options.targetRoot,
                `libs/${options.appName}-socle/src/queries/${domain}-inspect/src/${domain}-inspect.source.ts`
            ),
            'utf8'
        );
        assert.match(readSource, /^export function requestPath\(/m);
        assert.match(spec, /record: true,\s*route: true,/);
    }
});

test('L-10-4 : plan refusé sans texte d’absence pour une fiche à champ facultatif', async (t) => {
    const domain = 'observatory';
    const { options } = await detailProduct(t, domain, ({ design }) => {
        const page = design.pages.find(
            (entry) => entry.id === detailPageId(domain)
        );
        delete page.data_bindings[0].absent_text;
    });
    await assert.rejects(
        planExternalPagePlan(options),
        /PAGE_ABSENT_TEXT_MISSING: data binding record-fields needs absent_text/
    );
});

test('L-10-4 : liaison de lecture initiale autre que de route vers un chemin, refusée', () => {
    const node = (bindings) => ({
        id: 'record',
        trigger: 'page-enter',
        primitive_ref: { operation_id: 'op' },
        input_bindings: bindings,
    });
    const route = {
        input_field: 'id',
        source: { kind: 'route', ref: 'id' },
        target: { kind: 'backend-parameter', in: 'path', name: 'id' },
        type: { kind: 'primitive', name: 'uuid' },
    };
    const descriptor = (bindings) => ({
        node: node(bindings),
        propertyName: 'record',
        facadeAlias: 'RecordNodeFacade',
        module: './queries/op/src',
    });
    assert.equal(renderRouteReads([descriptor([route])]).active, true);
    for (const [label, binding] of [
        [
            'source constante',
            {
                ...route,
                input_field: 'x',
                source: { kind: 'constant', ref: 'x' },
            },
        ],
        [
            'paramètre de requête',
            {
                ...route,
                input_field: 'q',
                target: { kind: 'backend-parameter', in: 'query', name: 'q' },
            },
        ],
    ])
        assert.throws(
            () => renderRouteReads([descriptor([route, binding])]),
            /PAGE_ROUTE_BINDING: record binds/,
            label
        );
    assert.equal(renderRouteReads([descriptor([])]).active, false);
});

// Correction après les relecteurs A et B (A-2, B-1 ; mutant B10-01) : valeur
// de route ENTIÈRE, code RENDU exécuté (`routeValue` de la composition,
// `requestPath` exportée par la lecture, TypeScript transpilé). Forme
// décimale stricte et entier SÛR : sinon aucune requête (`not-found`), jamais
// une AUTRE fiche ni une adresse forgée. Chaque couche est jugée seule.
async function renderedIntegerRouteRead() {
    const binding = {
        input_field: 'itemId',
        source: { kind: 'route', ref: 'itemId' },
        target: { kind: 'backend-parameter', in: 'path', name: 'item_id' },
        type: { kind: 'primitive', name: 'integer' },
    };
    const { helpers } = renderRouteReads([
        {
            node: {
                id: 'record',
                trigger: 'page-enter',
                primitive_ref: { operation_id: 'op' },
                input_bindings: [binding],
            },
            propertyName: 'record',
            facadeAlias: 'RecordNodeFacade',
            module: './queries/op/src',
        },
    ]);
    const query = {
        transport: {
            path: '/items/{item_id}',
            parameters: [
                {
                    in: 'path',
                    name: 'item_id',
                    source_field: 'itemId',
                    type: { kind: 'primitive', name: 'integer' },
                },
            ],
        },
    };
    const source = `class InvalidPayloadError extends Error {
    constructor(readonly path: string, readonly expected: string) { super(path + ' ' + expected); this.name = 'InvalidPayloadError'; }
}
type ItemInput = { itemId: number };
${renderTypedRequestPath(query, 'ItemInput', true)}
${helpers}
export { routeValue };
`;
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
    });
    return import(
        `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
    );
}

test('A-2, B-1 : valeur de route entière, forme décimale stricte et entier sûr (code rendu exécuté)', async () => {
    const { routeValue, requestPath } = await renderedIntegerRouteRead();
    // Chaîne de la composition : la valeur convertie, puis jugée par la
    // lecture ; `null` : refusée, donc `not-found` et aucune requête.
    const load = (route) => {
        const input = { itemId: routeValue(route, 'integer') };
        try {
            return requestPath(input);
        } catch (error) {
            assert.equal(error.name, 'InvalidPayloadError', route);
            return null;
        }
    };
    for (const [route, path] of [
        ['42', '/items/42'],
        ['0', '/items/0'],
        ['-7', '/items/-7'],
        ['9007199254740991', '/items/9007199254740991'],
        ['-9007199254740991', '/items/-9007199254740991'],
    ])
        assert.equal(load(route), path, `route ${route} admise`);
    for (const route of [
        '007',
        '-0',
        '+42',
        '1.5',
        '1e3',
        ' 42',
        '0x2A',
        '',
        '9007199254740992',
        '9007199254740993',
        '12345678901234567890',
        '1000000000000000000000',
        '1e21',
        '-9007199254740992',
        '-9007199254740993',
    ])
        assert.equal(load(route), null, `route ${route} refusée`);
    // Couche de la composition seule : un entier non sûr reste un TEXTE.
    // Étape D, reprise D-0 (mutant O1 du validateur de l'étape C : borne
    // haute seule, `integer <= MAX_SAFE_INTEGER`) : un entier NÉGATIF non sûr
    // reste lui aussi un texte, sans compter sur la lecture.
    for (const route of [
        '9007199254740993',
        '1000000000000000000000',
        '-9007199254740993',
        '-1000000000000000000000',
    ])
        assert.equal(
            routeValue(route, 'integer'),
            route,
            `routeValue garde le texte d’un entier non sûr : ${route}`
        );
    assert.equal(
        routeValue(String(Number.MAX_SAFE_INTEGER), 'integer'),
        Number.MAX_SAFE_INTEGER
    );
    assert.equal(routeValue('42', 'uuid'), '42');
    assert.equal(routeValue(null, 'integer'), null);
    // Couche de la lecture seule : un nombre non sûr est refusé, sans adresse.
    for (const value of [2 ** 53, 2 ** 53 + 2, 1e21, -(2 ** 53)])
        assert.throws(
            () => requestPath({ itemId: value }),
            (error) => error?.name === 'InvalidPayloadError',
            `requestPath refuse un entier non sûr : ${value}`
        );
    assert.equal(
        requestPath({ itemId: Number.MAX_SAFE_INTEGER }),
        '/items/9007199254740991'
    );
});

test('assertion de type de la table api : valeur JSON jugée d’un bloc seulement si une lecture en porte', () => {
    const api = [{ path: 'online', kind: 'signal' }];
    assert.doesNotMatch(renderCompositionApiAssertion(api), /PageJsonData/);
    assert.match(
        renderCompositionApiAssertion(api, true),
        /\[T\] extends \[PageJsonData \| undefined\]\s*\? true/
    );
    const query = (models) => ({
        kind: 'query',
        target: { files: { 'src/models.ts': models } },
    });
    assert.equal(jsonReads([query('export interface A {}')]), false);
    assert.equal(jsonReads([query('export type JsonValue = null;\n')]), true);
    assert.equal(
        jsonReads([{ kind: 'command', target: { files: {} } }]),
        false
    );
});
