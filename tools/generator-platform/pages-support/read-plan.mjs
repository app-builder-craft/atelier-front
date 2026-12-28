import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

import { productRoot } from './product.mjs';

const socle = (app) => 'libs/' + app + '-socle/src/';
const zone = (app) => 'libs/' + app + '-interface/src/';
export const idOf = ({ contract_id, operation_id }) =>
    contract_id + '/' + operation_id;
const owned = (subject, path) =>
    subject.manifest.generated_files.find((file) => file.path === path);

async function bytesAt(path) {
    const absolute = resolve(productRoot, path);
    assert.ok(
        absolute.startsWith(productRoot + sep) &&
            (await realpath(absolute)) === absolute,
        'FICHIER_HORS_PRODUIT'
    );
    return readFile(absolute);
}

async function generated(subject, path, digest) {
    const bytes = await bytesAt(path);
    const sealed = owned(subject, path)?.sha256;
    assert.ok(
        sealed &&
            (!digest || sealed === digest) &&
            createHash('sha256').update(bytes).digest('hex') === sealed,
        'EMPREINTE_ESSAI ' + path
    );
    return bytes;
}

export async function generatedPages(subject) {
    const source = await generated(subject, zone(subject.app) + 'index.ts');
    const ast = ts.createSourceFile(
        'index.ts',
        source.toString(),
        ts.ScriptTarget.Latest
    );
    const map = ast.statements
        .filter(ts.isVariableStatement)
        .flatMap((node) => node.declarationList.declarations)
        .find((node) => node.name.getText(ast) === 'pages')?.initializer;
    assert.ok(map && ts.isObjectLiteralExpression(map), 'CARTE_PAGES_ABSENTE');
    return map.properties.map((node) => node.name?.getText(ast));
}

const decoderName = (id) =>
    'decode' +
    id
        .split(/[-_]/)
        .map((piece) => piece[0]?.toUpperCase() + piece.slice(1))
        .join('') +
    'Response';

export function operationsOf(subject) {
    return [...subject.contracts].flatMap(([contract, reference]) =>
        reference.contract.operations.map((operation) => {
            const response = operation.responses.find(
                ({ outcome }) => outcome === 'success'
            );
            const model = reference.contract.models.find(
                ({ id }) => id === response?.body?.model_id
            );
            return {
                ...operation,
                id: contract + '/' + operation.id,
                path: '/api/' + operation.service_id + operation.path,
                contract: reference.contract,
                list:
                    model?.kind === 'array' ||
                    model?.fields?.some(({ type }) => type.kind === 'array'),
            };
        })
    );
}

async function decoderExports(subject, module, id) {
    await generated(subject, module);
    if (!subject.react) await import('@angular/compiler');
    const exported = await import(
        pathToFileURL(join(productRoot, module)).href
    );
    const name = decoderName(id);
    const response = exported[name] ?? exported.default?.[name];
    const failureName = name.replace(/Response$/, 'Failure');
    const failure = exported[failureName] ?? exported.default?.[failureName];
    assert.equal(typeof response, 'function', 'DECODEUR_ABSENT ' + id);
    return { response, failure };
}

export async function readClientReport(subject) {
    const path = socle(subject.app) + 'client/client-report.json';
    if (!owned(subject, path)) return [];
    const report = JSON.parse(await generated(subject, path));
    return report.operations;
}

const examples = new WeakMap();
export function readExamples(subject) {
    if (!examples.has(subject)) examples.set(subject, loadExamples(subject));
    return examples.get(subject);
}

async function loadExamples(subject) {
    const root = zone(subject.app) + 'essais/';
    const files = await readdir(join(productRoot, root), {
        withFileTypes: true,
    }).catch((error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
    });
    return Promise.all(
        files
            .filter(({ name }) => name.endsWith('.exemple.json'))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(async ({ name }) => {
                const path = root + name;
                const {
                    contrat,
                    operation,
                    statut,
                    corps,
                    projection,
                    rejet,
                    parametres,
                    chemin,
                    requete,
                    decodeur,
                    page,
                } = JSON.parse(await bytesAt(path));
                const id = contrat + '/' + operation;
                const target = operationsOf(subject).find(
                    (entry) => entry.id === id
                );
                assert.ok(
                    target?.responses.some(({ status }) => status === statut) &&
                        (rejet === undefined ||
                            (typeof rejet === 'string' && rejet.length)) &&
                        !(rejet && projection !== undefined),
                    'EXEMPLE_INVALIDE ' + path
                );
                return {
                    id,
                    name,
                    path,
                    status: statut,
                    body: corps,
                    reject: rejet,
                    ...(projection === undefined
                        ? {}
                        : { decoded: projection }),
                    params: parametres,
                    screen: page,
                    pathParams: chemin,
                    request: requete,
                    decoder: decodeur,
                };
            })
    );
}

export async function exampleDecoder(subject, example) {
    const root = socle(subject.app);
    let decoder;
    if (example.decoder) {
        assert.match(example.decoder, /^[a-z][a-z0-9_-]*$/, 'DECODEUR_EXEMPLE');
        const paths = subject.manifest.generated_files.map(({ path }) => path);
        const base = paths.find(
            (path) =>
                path.startsWith(root + 'queries/' + example.decoder + '/') &&
                path.endsWith('/execution-model.json')
        );
        assert.ok(base, 'DECODEUR_EXEMPLE_ABSENT ' + example.decoder);
        const model = JSON.parse(await generated(subject, base));
        assert.ok(
            model.queries.some(
                ({ id, transport }) =>
                    id === example.decoder &&
                    model.backend_contract.id + '/' + transport.operation_id ===
                        example.id
            ),
            'DECODEUR_EXEMPLE_NON_LIE ' + example.path
        );
        decoder = await decoderExports(
            subject,
            dirname(base) + '/src/' + example.decoder + '.decoder.ts',
            example.decoder
        );
    } else {
        decoder = await operationDecoder(subject, example.id);
    }
    if (example.status < 400 || !decoder.failure) return decoder.response;
    return (body) => {
        const diagnostic = decoder.failure(example.status, body);
        if (diagnostic.kind === 'invalid-response')
            throw Object.assign(
                new Error('DIAGNOSTIC_INVALIDE ' + example.id),
                { diagnostic }
            );
        return diagnostic;
    };
}

export async function operationDecoder(subject, id) {
    const root = socle(subject.app);
    const entry = (await readClientReport(subject)).find(
        (item) => idOf(item) === id && item.status === 'rendered'
    );
    if (entry)
        return decoderExports(
            subject,
            root + 'client/' + entry.module + '.ts',
            entry.client_id
        );
    for (const { path } of subject.manifest.generated_files) {
        if (
            !path.startsWith(root + 'actions/') ||
            !path.endsWith('/execution-model.json')
        )
            continue;
        const model = JSON.parse(await generated(subject, path));
        const action = model.actions.find(
            ({ transport }) =>
                model.backend_contract.id + '/' + transport.operation_id === id
        );
        if (action)
            return decoderExports(
                subject,
                dirname(path) + '/src/' + action.id + '.decoder.ts',
                action.id
            );
    }
    throw new Error('DECODEUR_OPERATION_ABSENT ' + id);
}
