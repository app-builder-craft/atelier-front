import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

import { routeValue } from './matrix.mjs';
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

const jsonPointer = (path) =>
    '/' +
    path
        .map((name) => name.replaceAll('~', '~0').replaceAll('/', '~1'))
        .join('/');

export function operationsOf(subject) {
    const bindings =
        subject.pages?.flatMap(({ data_bindings }) => data_bindings ?? []) ??
        [];
    const outcomes = new Map();
    for (const { completion } of subject.stages ?? []) {
        if (!completion?.result_condition) continue;
        const { page_id, action_id } = completion.producer;
        const action = subject.pages
            .find(({ id }) => id === page_id)
            ?.actions.find(({ id }) => id === action_id);
        if (!action?.operation_ref) continue;
        const id = idOf(action.operation_ref);
        outcomes.set(id, [
            ...(outcomes.get(id) ?? []),
            completion.result_condition,
        ]);
    }
    return [...subject.contracts].flatMap(([contract, reference]) =>
        reference.contract.operations.map((operation) => {
            const response = operation.responses.find(
                ({ outcome }) => outcome === 'success'
            );
            const model = reference.contract.models.find(
                ({ id }) => id === response?.body?.model_id
            );
            const ref = contract + '/' + operation.id;
            const path = bindings.find(
                ({ operation_ref, source_path }) =>
                    source_path?.length && idOf(operation_ref) === ref
            )?.source_path;
            const items =
                path &&
                modelAt(reference.contract.models, model, path)?.kind ===
                    'array'
                    ? jsonPointer(path)
                    : undefined;
            return {
                ...operation,
                id: ref,
                path: '/api/' + operation.service_id + operation.path,
                contract: reference.contract,
                list: items !== undefined || model?.kind === 'array',
                items,
                conditions: outcomes.get(ref),
            };
        })
    );
}

function modelAt(models, model, path) {
    const field = path.reduce((entry, name) => {
        const current =
            entry?.kind === 'model'
                ? models.find(({ id }) => id === entry.model_id)
                : entry;
        return current?.fields?.find((item) => item.name === name)?.type;
    }, model);
    return field?.kind === 'model'
        ? models.find(({ id }) => id === field.model_id)
        : field;
}

const operationsCache = new WeakMap();
export function readOperations(subject) {
    if (!operationsCache.has(subject))
        operationsCache.set(subject, boundOperations(subject));
    return operationsCache.get(subject);
}

async function boundOperations(subject) {
    const operations = operationsOf(subject);
    const byId = new Map(
        operations.map((operation) => [operation.id, operation])
    );
    for (const { path } of subject.manifest.generated_files) {
        if (
            !path.startsWith(socle(subject.app) + 'queries/') ||
            !path.endsWith('/execution-model.json')
        )
            continue;
        const model = JSON.parse(await generated(subject, path));
        for (const { transport } of model.queries) {
            const operation = byId.get(
                model.backend_contract.id + '/' + transport.operation_id
            );
            if (operation) applyResult(operation, transport.result);
        }
    }
    return operations;
}

export function applyResult(operation, result) {
    if (result.kind === 'object') operation.record ??= result.record_pointer;
    if (!['list', 'page'].includes(result.kind)) return;
    operation.list = true;
    operation.items =
        result.items_pointer ??
        (result.items_field
            ? jsonPointer([result.items_field])
            : operation.items);
}

export function validateSelectors(
    subject,
    target,
    { screen, params, pathParams, request },
    label
) {
    const valid = (keys, isValid, kind) => {
        if (keys === undefined) return;
        assert.ok(
            keys &&
                Object.getPrototypeOf(keys) === Object.prototype &&
                Object.entries(keys).every(([name, value]) =>
                    isValid(name, value)
                ),
            'EXEMPLE_SELECTEUR_INCONNU ' + label + ' ' + kind
        );
    };
    const pages =
        screen !== undefined
            ? subject.pages.filter(({ id }) => id === screen)
            : subject.pages.filter(({ loads }) =>
                  loads.some(
                      ({ operation_ref }) => idOf(operation_ref) === target.id
                  )
              );
    assert.ok(
        screen === undefined || pages.length,
        'EXEMPLE_SELECTEUR_INCONNU ' + label + ' page'
    );
    valid(
        params,
        (name, value) =>
            pages.some((page) =>
                page.parameters?.some(
                    (entry) =>
                        entry.name === name && routeValue(entry.type, value)
                )
            ),
        'parametres'
    );
    const allows = (location) => (name, value) =>
        target.request?.parameters?.some(
            (entry) =>
                entry.in === location &&
                entry.name === name &&
                (['number', 'string', 'boolean'].includes(typeof value) ||
                    (location === 'query' &&
                        Array.isArray(value) &&
                        value.every((item) =>
                            ['number', 'string', 'boolean'].includes(
                                typeof item
                            )
                        )))
        );
    valid(pathParams, allows('path'), 'chemin');
    valid(request, allows('query'), 'requete');
    const translated = { ...pathParams };
    for (const page of pages) {
        for (const load of page.loads ?? []) {
            if (idOf(load.operation_ref) !== target.id) continue;
            for (const binding of load.parameter_bindings ?? []) {
                const {
                    source_kind,
                    parameter_in,
                    source_ref,
                    parameter_name,
                } = binding;
                if (
                    source_kind !== 'route' ||
                    parameter_in !== 'path' ||
                    !Object.hasOwn(params ?? {}, source_ref)
                )
                    continue;
                const value = params[source_ref];
                assert.ok(
                    !Object.hasOwn(translated, parameter_name) ||
                        String(translated[parameter_name]) === String(value),
                    'EXEMPLE_SELECTEUR_INCONNU ' +
                        label +
                        ' chemin/' +
                        parameter_name
                );
                translated[parameter_name] = value;
            }
        }
    }
    return translated;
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
    const operations = operationsOf(subject);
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
                const target = operations.find((entry) => entry.id === id);
                assert.ok(
                    target?.responses.some(({ status }) => status === statut) &&
                        (rejet === undefined ||
                            (typeof rejet === 'string' && rejet.length)) &&
                        !(rejet && projection !== undefined),
                    'EXEMPLE_INVALIDE ' + path
                );
                const pathParams = validateSelectors(
                    subject,
                    target,
                    {
                        screen: page,
                        params: parametres,
                        pathParams: chemin,
                        request: requete,
                    },
                    path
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
                    pathParams,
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
        decoder = await operationDecoder(subject, example.id).catch((error) => {
            if (
                !example.reject &&
                !Object.hasOwn(example, 'decoded') &&
                error.message.startsWith('DECODEUR_OPERATION_ABSENT ')
            )
                return undefined;
            throw error;
        });
    }
    if (!decoder) return undefined;
    if (example.status < 400) return decoder.response;
    // Le diagnostic de refus peut être déterminé par le seul statut.
    if (!example.reject && !Object.hasOwn(example, 'decoded')) return undefined;
    if (!decoder.failure) return undefined;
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
    for (const group of ['actions', 'queries']) {
        for (const { path } of subject.manifest.generated_files) {
            if (
                !path.startsWith(root + group + '/') ||
                !path.endsWith('/execution-model.json')
            )
                continue;
            const model = JSON.parse(await generated(subject, path));
            const binding = model[group].find(
                ({ transport }) =>
                    model.backend_contract.id + '/' + transport.operation_id ===
                    id
            );
            if (binding)
                return decoderExports(
                    subject,
                    dirname(path) + '/src/' + binding.id + '.decoder.ts',
                    binding.id
                );
        }
    }
    throw new Error('DECODEUR_OPERATION_ABSENT ' + id);
}
