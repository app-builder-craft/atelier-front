// Première application réelle (F10) : les lignes rangées sous un objet se
// lisent SANS pagination (`{ kind: 'list', items_pointer }`), et le client par
// opération les lit dès que la conception dit où elles sont. Rien n'est
// deviné : sans liaison, l'opération reste une fiche. Contrats fictifs.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { renderApplicationClient } from './core/application-client.mjs';
import { sampleResponse } from './core/list-query-conformance.mjs';
import {
    compileListQueryV2ExecutionModel,
    validateListQueryV2ExecutionModel,
} from './core/list-query-v2-compiler.mjs';
import { bindSessionProtocols } from './core/session-protocol.mjs';
import { externalConformanceFixture } from './list-query-v2-targets.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderListQueryConformanceSpec } from './renderers/angular-list-query-conformance-spec.mjs';
import { renderReactExternalListQuery } from './renderers/react-external-list-query.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import {
    ENVELOPED_PAGES,
    envelopedPage,
} from './test-support/enveloped-page.mjs';
import { prepareFixture } from './test-support/external-application-fixture.mjs';
import { writeExternalSessionDesign } from './test-support/external-session-fixture.mjs';
import { entityCommandContract } from './test-support/session-command-fixture.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';
import { sourceText } from './renderers/shared.mjs';

const POINTERS = { observatory: '/entries', 'equipment-hire': '/data' };
const definitionOf = (backend, domain, pointer = POINTERS[domain]) => {
    const { history } = entityReadDefinitions(backend, domain);
    history.operations[0].result = { kind: 'list', items_pointer: pointer };
    return history;
};
const compile = (backend, definition, profile = 'external') =>
    compileListQueryV2ExecutionModel({
        definition,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
        profile,
    });

test('liste désignée : compilée au profil extérieur, sortie de liste, refus nommés', () => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = entityCommandContract(domain);
        const model = compile(backend, definitionOf(backend, domain));
        assert.deepEqual(validateListQueryV2ExecutionModel(model), [], domain);
        const [query] = model.queries;
        assert.equal(query.transport.result.kind, 'list');
        assert.equal(
            query.transport.result.items_pointer,
            POINTERS[domain],
            domain
        );
        assert.deepEqual(query.port.output, {
            kind: 'list',
            item_model_id: query.read_model.id,
        });
        for (const [change, label] of [
            [(result) => (result.items_pointer = 'rows'), 'pointeur'],
            [(result) => (result.extra = 1), 'clé inconnue'],
            [(result) => (result.kind = 'page'), 'genre de page'],
            [(result) => delete result.page_model_id, 'modèle de réponse'],
        ]) {
            const broken = structuredClone(model);
            change(broken.queries[0].transport.result);
            assert.ok(
                validateListQueryV2ExecutionModel(broken).some((error) =>
                    error.includes('port.output: does not match')
                ),
                label
            );
        }
        for (const [pointer, reason] of [
            ['/absent', 'items field is not declared'],
            ['/absent/rows', 'crosses absent, not a required object field'],
        ])
            assert.throws(
                () => compile(backend, definitionOf(backend, domain, pointer)),
                (error) =>
                    error.message.includes(
                        `LIST_QUERY_EXTERNAL_LIST_POINTER: items pointer ${pointer}: ${reason}`
                    ),
                pointer
            );
    }
    const domain = 'equipment-hire';
    const backend = entityCommandContract(domain);
    assert.throws(
        () => compile(backend, definitionOf(backend, domain), 'internal'),
        /requires the external profile for its result/
    );
});

// Décodeur rendu, transpilé puis exécuté avec les erreurs de la session.
async function decoder(t, files, query) {
    const dir = await mkdtemp(join(tmpdir(), 'pointer-list-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const [, source] = Object.entries(files).find(([path]) =>
        path.endsWith('.decoder.ts')
    );
    const output = ts
        .transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ES2022,
            },
        })
        .outputText.replace(
            /^import .*InvalidPayloadError.*$/m,
            'class InvalidPayloadError extends Error {} class ServerResponseError extends Error {}'
        );
    const path = join(dir, `${query.id}.mjs`);
    await writeFile(path, output);
    const module = await import(pathToFileURL(path).href);
    return Object.values(module).find((value) => typeof value === 'function');
}

test('liste désignée : le décodeur rendu lit les lignes et elles seules, deux piles', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const backend = entityCommandContract(domain);
        const model = compile(backend, definitionOf(backend, domain));
        const [query] = model.queries;
        const sample = sampleResponse(query);
        const body =
            query.transport.envelope.kind === 'object'
                ? sample[query.transport.envelope.data_field]
                : sample;
        const field = POINTERS[domain].slice(1);
        assert.deepEqual(Object.keys(body), [field], 'aucune pagination');
        for (const render of [
            renderAngularExternalListQuery,
            renderReactExternalListQuery,
        ]) {
            const { files } = render(model, {
                module: '@fixture/session',
                token: 'FIXTURE_SERVICE',
            });
            const decode = await decoder(t, files, query);
            const rows = decode(sample);
            assert.ok(Array.isArray(rows) && Object.isFrozen(rows), domain);
            assert.equal(rows.length, 1);
            assert.deepEqual(
                Object.keys(rows[0]),
                query.read_model.fields.map(({ name }) => name)
            );
            const other = structuredClone(sample);
            if (query.transport.envelope.kind === 'object')
                other[query.transport.envelope.data_field] = { [field]: {} };
            else other[field] = {};
            assert.throws(() => decode(other), /array|Error/);
        }
        // La spec de conformité pose la ligne au pointeur du contrat complet.
        const spec = renderListQueryConformanceSpec(
            query,
            externalConformanceFixture(query, backend.contract)
        );
        assert.match(spec, /const PAGE = \{/);
        assert.ok(
            spec.includes(`atPointer(PAGE, "${POINTERS[domain]}", [item])`)
        );
        assert.match(spec, /\)\[0\];/);
    }
});

async function client(t, domain, edit, profile) {
    const { root } = await prepareFixture(t);
    const input = await writeExternalSessionDesign(root, domain, edit);
    await bindSessionProtocols(input.design, (path) =>
        readFile(join(root, path))
    );
    const { files, report } = await renderApplicationClient({
        productRoot: root,
        appName: `session-${domain}`,
        design: input.design,
        experienceId: input.experienceId,
        profile,
    });
    const entry = report.operations.find(
        ({ operation_id: id }) => id === `${domain}-catalogue`
    );
    return { entry, source: files[entry.module + '.ts'] };
}

test('client : la liste que la conception désigne est lue, le reste nommé, deux piles', async (t) => {
    for (const [domain, profile] of [
        ['observatory', 'angular-pwa'],
        ['equipment-hire', 'react-spa'],
    ]) {
        const [outer, inner] = ENVELOPED_PAGES[domain].path;
        const { page } = ENVELOPED_PAGES[domain];
        const bound = await client(
            t,
            domain,
            envelopedPage(domain, 'Non renseigné'),
            profile
        );
        assert.equal(bound.entry.status, 'rendered', bound.entry.reason);
        assert.deepEqual(bound.entry.unread_fields, [
            '/refused',
            '/comment',
            ...Object.values(page).map((name) => `/${outer}/${name}`),
        ]);
        assert.match(
            bound.source,
            new RegExp(`'\\$\\.${outer}\\.${inner}', 'array'`)
        );
        // Le chemin d'un objet désigne une fiche, sous la même enveloppe.
        const record = await client(
            t,
            domain,
            envelopedPage(domain, 'Non renseigné', (binding) => {
                binding.source_path = [outer];
                binding.model_id = `${domain}-sheet`;
            }),
            profile
        );
        assert.equal(record.entry.status, 'rendered', record.entry.reason);
        assert.deepEqual(record.entry.unread_fields, [
            '/refused',
            '/comment',
            inner,
        ]);
        assert.match(record.source, new RegExp(`decodeWireRecord\\(asRecord`));
        // Sans liaison, rien n'est deviné : une fiche, et le champ nommé.
        const unbound = await client(
            t,
            domain,
            (input) => {
                envelopedPage(domain, 'Non renseigné')(input);
                for (const entry of input.design.pages) {
                    entry.data_bindings = [];
                    for (const region of entry.regions)
                        region.elements = region.elements.filter(
                            ({ id }) => id !== 'catalogue-list'
                        );
                }
            },
            profile
        );
        assert.deepEqual(unbound.entry.unread_fields, [outer]);
    }
});

test('une valeur écrite dans une source reste un littéral, sans balise ni saut de ligne', () => {
    for (const value of [
        '</script><script>',
        'a\u2028b\u2029c',
        `"'\\\n\t\${x}`,
        '$.data.lignes',
    ]) {
        const text = sourceText(value);
        assert.equal(JSON.parse(text), value);
        assert.doesNotMatch(text, /[<>\n\u2028\u2029]/);
    }
    // Une valeur ordinaire garde ses octets.
    assert.equal(sourceText('/api/{id}'), '"/api/{id}"');
});
