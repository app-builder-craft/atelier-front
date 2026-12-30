// X5 C3b : test de conformité de contrat généré dans le produit (D-X5-2,
// mécanisme 1 ; option (a) : synthèse depuis les types, refus nommé de ce qui
// ne se synthétise pas). La spec générée est EXÉCUTÉE ici (TypeScript
// transpilé, substitut minimal de vitest) contre le décodeur généré.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

import { EXTERNAL_LIST_QUERY_EXECUTION } from './core/list-query-external-profile.mjs';
import { compileListQueryV2ExecutionModel } from './core/list-query-v2-compiler.mjs';
import {
    conformanceFixture,
    sampleQueryInput,
    synthesizeObject,
} from './core/list-query-conformance.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderListQueryConformanceSpec } from './renderers/angular-list-query-conformance-spec.mjs';
import { typecheckGenerated } from './core/typecheck-generated.mjs';
import { computeExternalAngularListQueryTarget } from './list-query-v2-targets.mjs';
import { repositoryRoot } from './validate-ir.mjs';
import { fixtureParent } from './test-support/external-application-fixture.mjs';

const ITEM = 'users-list-item-wire';
const BINDING = Object.freeze({ module: '../session', token: 'USERS_API_URL' });
const fixture = (name) =>
    readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8').then(
        JSON.parse
    );
const field = (name, type, extra = {}) => ({
    name,
    description: 'Champ fictif.',
    required: true,
    nullable: false,
    type,
    evidence: [],
    ...extra,
});
const model = (id, fields) => ({
    id,
    kind: 'object',
    status: 'implemented',
    description: 'Modèle fictif.',
    fields,
    evidence: [],
});

// Contrat fictif : créateur imbriqué NULLABLE dont l'id est
// un uuid, objet-valeur SANS champ, booléen et horodatage non lus.
async function contract() {
    const data = await fixture('users-list.backend-contract.json');
    data.models.push(
        model('fictive-creator', [
            field('id', { kind: 'primitive', name: 'uuid' }),
            field('label', { kind: 'primitive', name: 'string' }),
        ]),
        model('fictive-contact', [])
    );
    data.models
        .find((entry) => entry.id === ITEM)
        .fields.push(
            field(
                'created_by',
                { kind: 'model', model_id: 'fictive-creator' },
                { nullable: true }
            ),
            field('contact', { kind: 'model', model_id: 'fictive-contact' }),
            field('is_active', { kind: 'primitive', name: 'boolean' }),
            field('seen_at', { kind: 'primitive', name: 'datetime' })
        );
    return data;
}

async function external(data, extraFields = []) {
    const definition = await fixture('users-list.v2.definition.json');
    definition.operations[0].read_model.fields.push(...extraFields);
    definition.operations[0].execution = structuredClone(
        EXTERNAL_LIST_QUERY_EXECUTION
    );
    const document = Buffer.from(JSON.stringify(data));
    definition.backend_contract.sha256 = createHash('sha256')
        .update(document)
        .digest('hex');
    return compileListQueryV2ExecutionModel({
        definition,
        backendContractDocument: document,
        backendContractUri: definition.backend_contract.uri,
        profile: 'external',
    });
}

function generated(compiled, data) {
    const query = compiled.queries[0];
    const resolveModel = (id) => data.models.find((entry) => entry.id === id);
    const page = resolveModel(query.transport.result.page_model_id);
    const item = resolveModel(ITEM);
    return {
        query,
        decoder: renderAngularExternalListQuery(compiled, BINDING).files[
            `src/${query.id}.decoder.ts`
        ],
        spec: renderListQueryConformanceSpec(
            query,
            conformanceFixture({
                item,
                page,
                itemsField: query.transport.result.items_field,
                resolveModel,
            })
        ),
    };
}

const url = (source) =>
    'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const js = (source) =>
    ts.transpileModule(source, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
        },
    }).outputText;

// Substitut minimal de vitest : `describe`, `it`, `expect(…).toEqual` et
// `toThrow`, résultats collectés.
const VITEST = `
export const results = [];
export function describe(_name, body) { body(); }
export function it(name, body) {
    try { body(); results.push([name, 'pass']); }
    catch (error) { results.push([name, 'fail: ' + error.message]); }
}
const same = (a, b) => JSON.stringify(sort(a)) === JSON.stringify(sort(b));
function sort(value) {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === 'object')
        return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sort(value[k])]));
    return value;
}
export function expect(actual) {
    return {
        toEqual(expected) { if (!same(actual, expected)) throw new Error('toEqual ' + JSON.stringify(actual)); },
        toThrow() { let thrown = false; try { actual(); } catch { thrown = true; } if (!thrown) throw new Error('toThrow'); },
    };
}`;
const ERRORS = `export class InvalidPayloadError extends Error { constructor(path, expected) { super(path + ': ' + expected); } }
export class ServerResponseError extends Error {}`;

// Un module de substitut par exécution : les modules importés restent en cache,
// les résultats ne doivent pas se cumuler d'une exécution à l'autre.
let runs = 0;
async function runSpec({ query, decoder, spec }) {
    const vitest = url(`${VITEST}\n// exécution ${(runs += 1)}`);
    const decoderUrl = url(
        js(decoder).replace(`from '${BINDING.module}'`, `from '${url(ERRORS)}'`)
    );
    await import(
        url(
            js(spec)
                .replace("from 'vitest'", `from '${vitest}'`)
                .replace(`from './${query.id}.decoder'`, `from '${decoderUrl}'`)
        )
    );
    return (await import(vitest)).results;
}

test('C3b : la spec de conformité générée passe contre le décodeur projeté', async () => {
    const data = await contract();
    const rendered = generated(await external(data), data);
    const results = await runSpec(rendered);
    assert.equal(results.length, 3);
    assert.deepEqual(
        results.map(([, verdict]) => verdict),
        ['pass', 'pass', 'pass'],
        JSON.stringify(results)
    );
    // Fixture complète : uuid canonique dans l'imbriqué nullable, `{}` pour
    // l'objet sans champ, champs non lus tous présents.
    assert.match(
        rendered.spec,
        /"created_by":\{"id":"00000000-0000-4000-8000-000000000000","label":"x"\}/
    );
    assert.match(rendered.spec, /"contact":\{\}/);
    assert.match(rendered.spec, /"seen_at":"2000-01-01T00:00:00Z"/);
    assert.match(
        rendered.spec,
        /UNREAD: readonly string\[\] = \["created_at","created_by","contact","is_active","seen_at"\]/
    );
});

test('C3b : la fixture remplit un tableau énuméré de longueur minimale', async () => {
    const data = await contract();
    data.models
        .find((entry) => entry.id === ITEM)
        .fields.push(
            field(
                'states',
                { kind: 'array', items: { kind: 'primitive', name: 'string' } },
                {
                    constraints: { min_items: 2 },
                    allowed_values: ['pending', 'done'],
                }
            )
        );
    const compiled = await external(data, [
        { name: 'states', source_field: 'states' },
    ]);
    const rendered = generated(compiled, data);
    const results = await runSpec(rendered);
    assert.deepEqual(
        results.map(([, verdict]) => verdict),
        ['pass', 'pass', 'pass'],
        JSON.stringify(results)
    );
    assert.match(rendered.spec, /"states":\["pending","pending"\]/);
});

test('C3b : la spec rougit si le décodeur refuse un champ non lu ou accepte un lu faux', async () => {
    const data = await contract();
    const rendered = generated(await external(data), data);
    const strict = {
        ...rendered,
        decoder: rendered.decoder.replace(
            '    return {\n',
            "    for (const key of Object.keys(record)) if (!['id'].includes(key) && !(key in ({} as Record<string, unknown>))) invalid(`${path}.${key}`, 'declared field');\n    return {\n"
        ),
    };
    assert.notEqual(strict.decoder, rendered.decoder);
    const strictResults = await runSpec(strict);
    assert.match(strictResults[0][1], /^fail/);
    const lax = {
        ...rendered,
        decoder: rendered.decoder.replaceAll(
            /if \(!\((typeof value === '[a-z]+'[^)]*)\)\) invalid/g,
            'if (false) invalid'
        ),
    };
    assert.notEqual(lax.decoder, rendered.decoder);
    const laxResults = await runSpec(lax);
    assert.match(laxResults[2][1], /^fail/);
    // O-C3b-1 : un décodeur qui exigerait un champ NON lu (ici seen_at, que la
    // fixture porte) rougit au 2e test, par le cas « supprimé ».
    const requiresUnread = {
        ...rendered,
        decoder: rendered.decoder.replace(
            '    return {\n',
            "    if (record['seen_at'] === undefined) invalid(`${path}.seen_at`, 'present');\n    return {\n"
        ),
    };
    assert.notEqual(requiresUnread.decoder, rendered.decoder);
    const requiresResults = await runSpec(requiresUnread);
    assert.equal(requiresResults[0][1], 'pass');
    assert.match(requiresResults[1][1], /^fail/);
});

test('C3b : synthèse depuis les types, bornes et valeurs permises', () => {
    const resolve = () => undefined;
    const { value } = synthesizeObject(
        'item',
        model('m', [
            field(
                'count',
                { kind: 'primitive', name: 'integer' },
                {
                    constraints: { minimum: 2.5, maximum: 9 },
                }
            ),
            field(
                'ratio',
                { kind: 'primitive', name: 'number' },
                {
                    constraints: { maximum: -3 },
                }
            ),
            field(
                'label',
                { kind: 'primitive', name: 'string' },
                {
                    constraints: { min_length: 3, max_length: 5 },
                }
            ),
            field(
                'state',
                { kind: 'primitive', name: 'string' },
                {
                    allowed_values: ['open', 'closed'],
                }
            ),
            field('day', { kind: 'primitive', name: 'date' }),
            field('nothing', { kind: 'primitive', name: 'null' }),
            field(
                'tags',
                {
                    kind: 'array',
                    items: { kind: 'primitive', name: 'string' },
                },
                { constraints: { min_items: 2 } }
            ),
            field(
                'note',
                { kind: 'primitive', name: 'string' },
                {
                    required: false,
                    nullable: true,
                }
            ),
        ]),
        resolve
    );
    assert.deepEqual(value, {
        count: 3,
        ratio: -3,
        label: 'xxx',
        state: 'open',
        day: '2000-01-01',
        nothing: null,
        tags: ['x', 'x'],
        note: 'x',
    });
});

test('C3b : refus nommés de ce que l’atelier ne sait pas synthétiser', () => {
    const resolve = (id) =>
        id === 'loop'
            ? model('loop', [
                  field('self', { kind: 'model', model_id: 'loop' }),
              ])
            : undefined;
    for (const [label, entry, message] of [
        [
            'pattern',
            field(
                'code',
                { kind: 'primitive', name: 'string' },
                {
                    constraints: { pattern: '^[A-Z]{2}$' },
                }
            ),
            /field item\.code has constraint pattern/,
        ],
        [
            'binary',
            field('blob', { kind: 'primitive', name: 'binary' }),
            /field item\.blob has type binary without a canonical form/,
        ],
        [
            'intervalle numérique vide',
            field(
                'n',
                { kind: 'primitive', name: 'integer' },
                {
                    constraints: { minimum: 5, maximum: 4 },
                }
            ),
            /field item\.n has an empty numeric range/,
        ],
        [
            'longueur vide',
            field(
                's',
                { kind: 'primitive', name: 'string' },
                {
                    constraints: { min_length: 4, max_length: 2 },
                }
            ),
            /field item\.s has an empty length range/,
        ],
        [
            'cycle de modèles',
            field('self', { kind: 'model', model_id: 'loop' }),
            /field item\.self\.self forms a model cycle loop/,
        ],
        [
            'modèle non résolu',
            field('ghost', { kind: 'model', model_id: 'ghost' }),
            /field item\.ghost references an unresolved model ghost/,
        ],
    ])
        assert.throws(
            () => synthesizeObject('item', model('item', [entry]), resolve),
            new RegExp(
                `^Error: LIST_QUERY_CONFORMANCE_UNSYNTHESIZABLE: ${message.source}`
            ),
            label
        );
});

// Lot 2, commit 8 (« tous les primitifs lus ») : un champ `json` se
// synthétise à la valeur canonique 0, de type `unknown`.
test('C3b : un champ json se synthétise (lot 2, commit 8)', () => {
    const synthesized = synthesizeObject(
        'item',
        model('item', [field('raw', { kind: 'primitive', name: 'json' })]),
        () => undefined
    );
    assert.deepEqual(synthesized.value, { raw: 0 });
    assert.equal(synthesized.type, '{ readonly "raw": unknown; }');
});

function typedTree(compiled, rendered) {
    const files = renderAngularExternalListQuery(compiled, BINDING).files;
    const session = `export class InvalidPayloadError extends Error {
    constructor(readonly path: string, readonly expected: string) { super(path); }
}
export class ServerResponseError extends Error {}
`;
    return (spec) => ({
        'session.ts': session,
        'src/models.ts': files['src/models.ts'],
        [`src/${rendered.query.id}.decoder.ts`]: rendered.decoder,
        [`src/${rendered.query.id}.contract.spec.ts`]: spec,
    });
}

test('C3b : une lecture entièrement json refuse un tableau à la place de l’objet', async () => {
    const data = await contract();
    const item = data.models.find((entry) => entry.id === ITEM);
    item.fields = item.fields.map(({ name }) =>
        field(name, { kind: 'primitive', name: 'json' }, { required: false })
    );
    const compiled = await external(data);
    const rendered = generated(compiled, data);
    const tree = typedTree(compiled, rendered);
    typecheckGenerated(tree(rendered.spec), 'c3b-json', repositoryRoot);
    const verdicts = async (decoder) =>
        (await runSpec({ ...rendered, decoder })).map(([, verdict]) => verdict);
    assert.deepEqual(await verdicts(rendered.decoder), [
        'pass',
        'pass',
        'pass',
    ]);
    // Un décodeur qui accepte [] comme objet vide doit faire rougir le
    // troisième test, même sans champ obligatoire ni valeur JSON fautive.
    const lax = rendered.decoder.replace(' || Array.isArray(value)', '');
    assert.notEqual(lax, rendered.decoder);
    const results = await verdicts(lax);
    assert.deepEqual(results.slice(0, 2), ['pass', 'pass']);
    assert.match(results[2], /^fail: toThrow/);
});

test('C3b : une lecture mixte conserve le contrôle des champs typés', async () => {
    const data = await contract();
    const item = data.models.find((entry) => entry.id === ITEM);
    item.fields = item.fields.map(({ name }) =>
        field(name, {
            kind: 'primitive',
            name: name === 'id' ? 'string' : 'json',
        })
    );
    const rendered = generated(await external(data), data);
    const results = await runSpec(rendered);
    assert.deepEqual(
        results.map(([, verdict]) => verdict),
        ['pass', 'pass', 'pass']
    );
    // La vérification du champ id doit détecter un décodeur permissif.
    const decoder = rendered.decoder.replace(
        /if \(!\(typeof value === 'string'\)\) invalid/g,
        'if (false) invalid'
    );
    assert.notEqual(decoder, rendered.decoder);
    const mutated = await runSpec({ ...rendered, decoder });
    assert.match(mutated[2][1], /^fail: toThrow/);
});

test('C3b : la spec générée se type en mode strict ; une fixture incomplète ne se type pas', async () => {
    const data = await contract();
    const compiled = await external(data);
    const rendered = generated(compiled, data);
    const tree = typedTree(compiled, rendered);
    typecheckGenerated(tree(rendered.spec), 'c3b-conformance', repositoryRoot);
    // Forme complète et typée : retirer un champ requis de la fixture (ici
    // l'objet-valeur sans champ) est une erreur de type.
    const incomplete = rendered.spec.replace('"contact":{},', '');
    assert.notEqual(incomplete, rendered.spec);
    assert.throws(
        () =>
            typecheckGenerated(
                tree(incomplete),
                'c3b-conformance',
                repositoryRoot
            ),
        /does not typecheck[\s\S]*contact/
    );
});

test('C4 (limite de E) : câblage de la cible, la fixture d’une PAGE couvre tous les champs du contrat', async () => {
    const definition = await fixture('users-list.v2.definition.json');
    definition.operations[0].execution = structuredClone(
        EXTERNAL_LIST_QUERY_EXECUTION
    );
    const target = await computeExternalAngularListQueryTarget({
        definitionPath: new URL(
            './fixtures/users-list.v2.definition.json',
            import.meta.url
        ).pathname,
        definitionDocument: Buffer.from(JSON.stringify(definition)),
        artifactRoot: repositoryRoot,
        hostBindings: () => BINDING,
    });
    const data = await fixture('users-list.backend-contract.json');
    const item = data.models.find((entry) => entry.id === ITEM);
    const literal = /const COMPLETE_ITEM: CompleteItem = (\{.*\});/.exec(
        target.conformanceSpec.content
    );
    assert.ok(literal, 'fixture brute absente de la spec rendue');
    assert.deepEqual(
        Object.keys(JSON.parse(literal[1])).sort(),
        item.fields.map((entry) => entry.name).sort()
    );
    const page = /const PAGE = (\{.*\});/.exec(target.conformanceSpec.content);
    const pageModel = data.models.find(
        (entry) =>
            entry.id === target.model.queries[0].transport.result.page_model_id
    );
    assert.deepEqual(
        Object.keys(JSON.parse(page[1])).sort(),
        pageModel.fields
            .map((entry) => entry.name)
            .filter(
                (name) =>
                    name !==
                    target.model.queries[0].transport.result.items_field
            )
            .sort()
    );
});

// Limite de E (C4, fermée en C5) : l'élément de la lecture LISTE des produits
// fictifs n'a que des champs lus ; l'assertion de couverture ne départage donc
// pas un filtrage « champs lus seulement ». Ici, une liste dont l'élément porte
// des champs NON lus (dont un modèle imbriqué), par le câblage de la cible.
test('C5 (limite de E) : câblage de la cible, la fixture d’une LISTE couvre aussi les champs non lus', async (t) => {
    const definition = await fixture('store-select.v2.definition.json');
    const contract = await fixture('store-select.backend-contract.json');
    const item = contract.models.find(
        (entry) => entry.id === 'store-select-wire'
    );
    const base = item.fields.find((entry) => entry.name === 'name');
    // Modèle imbriqué copié d'un modèle du contrat, preuves comprises : le
    // câblage de la cible valide le contrat entier.
    contract.models.push({
        ...structuredClone(item),
        id: 'fictive-owner',
        fields: [
            {
                ...structuredClone(base),
                name: 'reference',
                type: { kind: 'primitive', name: 'uuid' },
            },
        ],
    });
    item.fields.push(
        { ...structuredClone(base), name: 'unread_label' },
        {
            ...structuredClone(base),
            name: 'unread_owner',
            type: { kind: 'model', model_id: 'fictive-owner' },
        }
    );
    const directory = await fixtureParent(t);
    // La cible vérifie aussi les empreintes des sources du contrat.
    const snapshot =
        'tools/generator-platform/fixtures/fictional-api.openapi.json';
    const path = join(directory, snapshot);
    await mkdir(dirname(path), { recursive: true });
    await copyFile(join(repositoryRoot, snapshot), path);
    const document = Buffer.from(JSON.stringify(contract));
    await writeFile(join(directory, 'contract.json'), document);
    definition.backend_contract.uri = 'contract.json';
    definition.backend_contract.sha256 = createHash('sha256')
        .update(document)
        .digest('hex');
    definition.operations[0].execution = structuredClone(
        EXTERNAL_LIST_QUERY_EXECUTION
    );
    const target = await computeExternalAngularListQueryTarget({
        definitionPath: join(directory, 'definition.json'),
        definitionDocument: Buffer.from(JSON.stringify(definition)),
        artifactRoot: directory,
        hostBindings: () => BINDING,
    });
    assert.equal(target.model.queries[0].transport.result.kind, 'list');
    const literal = /const COMPLETE_ITEM: CompleteItem = (\{.*\});/.exec(
        target.conformanceSpec.content
    );
    assert.ok(literal, 'fixture brute absente de la spec rendue');
    const published = JSON.parse(literal[1]);
    assert.deepEqual(
        Object.keys(published).sort(),
        item.fields.map((entry) => entry.name).sort()
    );
    assert.deepEqual(Object.keys(published.unread_owner), ['reference']);
});

test('la conformité éprouve la feuille désignée et ne supprime pas son parent', async () => {
    const data = await contract();
    const compiled = await external(data, [
        { name: 'creator', source_pointer: '/created_by/label' },
    ]);
    const rendered = generated(compiled, data);
    typecheckGenerated(
        typedTree(compiled, rendered)(rendered.spec),
        'nested-conformance',
        repositoryRoot
    );
    const results = await runSpec(rendered);
    assert.deepEqual(
        results.map(([, verdict]) => verdict),
        ['pass', 'pass', 'pass']
    );
    const lax = rendered.decoder.replace(
        /if \(!\(typeof value === 'string'\)\) invalid\(path, 'string'\);/g,
        "if (path.endsWith('.label')) return value; if (!(typeof value === 'string')) invalid(path, 'string');"
    );
    assert.match((await runSpec({ ...rendered, decoder: lax }))[2][1], /^fail/);
});

test('les entrées d’exemple d’une fiche gardent le type et les bornes du chemin', () => {
    const parameters = [
        {
            in: 'path',
            source_field: 'recordId',
            type: { kind: 'primitive', name: 'integer' },
            constraints: { minimum: 7 },
        },
        {
            in: 'query',
            source_field: 'page',
            type: { kind: 'primitive', name: 'integer' },
        },
    ];
    assert.deepEqual(sampleQueryInput({ transport: { parameters } }), {
        recordId: 7,
    });
});
