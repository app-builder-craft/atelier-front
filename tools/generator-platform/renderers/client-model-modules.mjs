import { posix } from 'node:path';
import ts from 'typescript';
import { clientFileName } from '../core/client-domains.mjs';
import { pascalCase } from './shared.mjs';

// Les fichiers TypeScript rendus sont des modules ES. Seules les déclarations
// de premier niveau changent de fichier. Les chaînes du contrat restent intactes.

export function groupDeclarations(files, destination, locate) {
    const imports = new Map();
    const exports = new Set();
    const declarations = new Map();
    function register(source, name, local, typeOnly) {
        if (!imports.has(source)) imports.set(source, new Map());
        const names = imports.get(source);
        const previous = names.get(local);
        if (previous && previous.name !== name)
            throw new Error('CLIENT_IMPORT_COLLISION ' + local);
        names.set(local, {
            name,
            typeOnly: typeOnly && previous?.typeOnly !== false,
        });
    }
    for (const [path, source] of files) {
        const tree = ts.createSourceFile(
            path,
            source,
            ts.ScriptTarget.Latest,
            true
        );
        if (tree.parseDiagnostics.length)
            throw new Error('CLIENT_INVALID_SOURCE ' + path);
        for (const node of tree.statements) {
            if (ts.isImportDeclaration(node)) {
                const clause = node.importClause;
                if (!clause)
                    throw new Error('CLIENT_SIDE_EFFECT_IMPORT ' + path);
                const ref = node.moduleSpecifier.text;
                const add = (name, local, typeOnly) => {
                    const target = locate(path, ref, name);
                    if (target !== destination)
                        register(target, name, local, typeOnly);
                    else if (local !== name)
                        throw new Error('CLIENT_LOCAL_ALIAS ' + local);
                };
                if (clause.name)
                    add('default', clause.name.text, clause.isTypeOnly);
                const bindings = clause.namedBindings;
                if (bindings && ts.isNamespaceImport(bindings))
                    add('*', bindings.name.text, clause.isTypeOnly);
                else
                    for (const item of bindings?.elements ?? [])
                        add(
                            item.propertyName?.text ?? item.name.text,
                            item.name.text,
                            clause.isTypeOnly || item.isTypeOnly
                        );
                continue;
            }
            if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
                const ref = node.moduleSpecifier.text;
                if (!node.exportClause)
                    throw new Error('CLIENT_STAR_EXPORT ' + path);
                for (const item of node.exportClause.elements) {
                    const name = item.propertyName?.text ?? item.name.text;
                    const target = locate(path, ref, name);
                    if (target !== destination)
                        exports.add(
                            'export ' +
                                (node.isTypeOnly ? 'type ' : '') +
                                '{' +
                                item.getText(tree) +
                                '} from ' +
                                JSON.stringify(target) +
                                ';'
                        );
                }
                continue;
            }
            const text = node.getText(tree);
            const key =
                node.name?.text ??
                node.declarationList?.declarations[0]?.name?.getText(tree) ??
                text;
            if (declarations.has(key) && declarations.get(key) !== text)
                throw new Error('CLIENT_SYMBOL_COLLISION ' + key);
            declarations.set(key, text);
        }
    }
    const lines = [];
    for (const [source, names] of imports) {
        const list = [];
        for (const [local, { name, typeOnly }] of names) {
            const prefix = typeOnly ? 'type ' : '';
            if (name === '*')
                lines.push(
                    'import ' +
                        prefix +
                        '* as ' +
                        local +
                        ' from ' +
                        JSON.stringify(source) +
                        ';'
                );
            else
                list.push(
                    prefix + name + (name === local ? '' : ' as ' + local)
                );
        }
        if (list.length)
            lines.push(
                'import { ' +
                    list.join(', ') +
                    ' } from ' +
                    JSON.stringify(source) +
                    ';'
            );
    }
    return [...lines, ...exports, ...declarations.values(), ''].join('\n');
}

const nameOf = (id) => pascalCase(id.replaceAll('.', '-'));
const relative = (from, to) => {
    const result = posix.relative(posix.dirname(from), to);
    return result.startsWith('.') ? result : './' + result;
};

// Après extraction de JsonValue, sa définition récursive ne compte pas
// comme usage dans les types qui restent dans le module de l’opération.
function referencesJsonValue(node) {
    return (
        (ts.isTypeReferenceNode(node) && node.typeName.text === 'JsonValue') ||
        ts.forEachChild(node, referencesJsonValue)
    );
}

// Le dossier de modèles est propre à un contrat. Les entrées de commande
// synthétiques, qui dépendent de l’opération, restent dans son fichier.
export function clientModules(contract) {
    const folder = 'models/' + clientFileName(contract.contract.id);
    const models = new Map(
        contract.models.map(({ id }) => [
            id,
            folder + '/' + clientFileName(id, '.ts').slice(0, -3),
        ])
    );

    const common = folder + '/_runtime';
    const reads = new Map();
    const commonTypes = new Map();
    const runtime = new Map();
    const result = {};
    function add(id, group, files, itemId) {
        const stem = clientFileName(id, '.contract.spec.ts').slice(
            0,
            -'.contract.spec.ts'.length
        );
        const operation = group + '/' + stem;
        if (itemId) {
            const target = models.get(itemId);
            const content = extractRead(
                files,
                id,
                relative(operation, target),
                target
            );
            if (reads.has(target) && reads.get(target) !== content)
                throw new Error('CLIENT_READ_COLLISION ' + target);
            reads.set(target, content);
        }
        const parts = new Map();
        const owners = new Map();
        const paths = new Map();
        for (const [file, source] of Object.entries(files)) {
            const name = posix.basename(file, '.ts');
            if (name === 'index') continue;
            if (file.endsWith('.spec.ts')) {
                result[operation + '.contract.spec.ts'] = source.replaceAll(
                    "'./" + id + ".decoder'",
                    "'./" + stem + "'"
                );
                continue;
            }
            if (name === 'response-runtime') {
                runtime.set(id, source);
                continue;
            }
            const model =
                /^(?:response|request)\.(.+)\.(?:decoder|types|field\d+)$/.exec(
                    name
                )?.[1];
            const target = models.get(model) ?? operation;
            if (model && models.has(model)) owners.set(nameOf(model), target);
            paths.set('./' + name, target);
            if (!parts.has(target)) parts.set(target, []);
            if (
                name === 'models' &&
                Object.hasOwn(files, 'src/response-runtime.ts')
            ) {
                const tree = ts.createSourceFile(
                    file,
                    source,
                    ts.ScriptTarget.Latest,
                    true
                );
                const declarations = [];
                for (const node of tree.statements) {
                    const key = node.name?.text;
                    if (
                        ['ActionRequestDiagnostic', 'JsonValue'].includes(key)
                    ) {
                        commonTypes.set(key, node.getText(tree));
                        if (
                            key !== 'JsonValue' ||
                            tree.statements.some(
                                (other) =>
                                    other !== node && referencesJsonValue(other)
                            )
                        )
                            declarations.push(
                                'import type { ' +
                                    key +
                                    ' } from "./response-runtime";'
                            );
                        declarations.push(
                            'export type { ' +
                                key +
                                ' } from "./response-runtime";'
                        );
                    } else declarations.push(node.getText(tree));
                }
                parts.get(target).push([file, declarations.join('\n')]);
            } else parts.get(target).push([file, source]);
        }
        for (const [target, units] of parts) {
            const content = groupDeclarations(
                units,
                target,
                (_path, ref, name) => {
                    if (!ref.startsWith('.') || ref.startsWith('../models/'))
                        return ref;
                    if (ref.startsWith('../'))
                        return relative(
                            target,
                            posix.normalize('group/src/' + ref)
                        );
                    let to = paths.get(ref);
                    if (ref === './models')
                        to =
                            owners.get(name) ??
                            (commonTypes.has(name) && runtime.has(id)
                                ? common
                                : operation);
                    if (
                        ref === './response-runtime' ||
                        (runtime.has(id) &&
                            ['ActionRequestFailure', 'diagnostic'].includes(
                                name
                            ))
                    )
                        to = common;
                    if (!to) throw new Error('CLIENT_MODULE_UNKNOWN ' + ref);
                    return target === to ? target : relative(target, to);
                }
            );
            if (
                Object.hasOwn(result, target + '.ts') &&
                result[target + '.ts'] !== content
            )
                throw new Error('CLIENT_MODEL_COLLISION ' + target);
            result[target + '.ts'] = content;
        }
        const spec = operation + '.contract.spec.ts';
        if (!Object.hasOwn(result, spec)) {
            const fn = 'decode' + nameOf(id) + 'Failure';
            result[spec] = `import { expect,it } from 'vitest';
import { ${fn} } from './${stem}';
it('${id} refuse un statut hors protocole',()=>{
 expect(${fn}(600,null)).toMatchObject({kind:'invalid-response',status:0});
});
`;
        }
        return operation;
    }
    function finish() {
        if (runtime.size) {
            result[common + '.ts'] = groupDeclarations(
                [
                    ...[...new Set(runtime.values())].map((source) => [
                        'runtime.ts',
                        source,
                    ]),
                    ['models.ts', [...commonTypes.values()].join('\n')],
                ],
                common,
                (_path, ref) => {
                    if (ref === './models') return common;
                    if (ref.startsWith('../'))
                        return relative(
                            common,
                            posix.normalize('group/src/' + ref)
                        );
                    return ref;
                }
            );
        }
        for (const [target, content] of reads) {
            const file = target + '.ts';
            result[file] = (result[file] ?? '') + content;
        }
        return result;
    }
    return { add, finish };
}

// La projection de lecture peut ignorer des champs du modèle de commande.
// Elle partage son module avec celui-ci, mais conserve un type distinct.
function extractRead(files, id, ref, target) {
    const file = 'src/' + id + '.decoder.ts';
    const parse = (path) =>
        ts.createSourceFile(path, files[path], ts.ScriptTarget.Latest, true);
    const models = parse('src/models.ts');
    const decoder = parse(file);
    const [wire, read] = models.statements.filter(ts.isInterfaceDeclaration);
    const model = [],
        operation = [],
        types = [];
    const wireName = wire.name.text,
        readName = read.name.text;
    for (const node of models.statements) {
        if (node === wire || node === read) {
            model.push(
                node
                    .getText(models)
                    .replace(
                        'interface ' + node.name.text + ' ',
                        'interface ' +
                            (node === wire ? 'ReadWire' : 'Projection') +
                            ' '
                    )
            );
        } else if (node.name?.text === 'JsonValue') {
            model.push(node.getText(models));
            types.push(
                'export type { JsonValue } from ' + JSON.stringify(ref) + ';'
            );
        } else types.push(node.getText(models));
    }
    const aliases = 'ReadWire as ' + wireName + ', Projection as ' + readName;
    types.push(
        'export type { ' + aliases + ' } from ' + JSON.stringify(ref) + ';'
    );
    if (types.some((line) => line.includes(': readonly ' + readName + '[]')))
        types.unshift(
            'import type { Projection as ' +
                readName +
                ' } from ' +
                JSON.stringify(ref) +
                ';'
        );
    files['src/models.ts'] = types.join('\n');
    const shared = ['mapReadModel', 'decodeWireRecord'];
    for (const node of decoder.statements) {
        const name = node.name?.text;
        const source = node.getText(decoder);
        if (ts.isImportDeclaration(node)) {
            if (node.moduleSpecifier.text === './models') {
                operation.push(
                    'import type { Projection as ' +
                        readName +
                        ' } from ' +
                        JSON.stringify(ref) +
                        ';'
                );
                for (const spec of node.importClause.namedBindings.elements) {
                    if (
                        ![wireName, readName, 'JsonValue'].includes(
                            spec.name.text
                        )
                    )
                        operation.push(
                            'import type { ' +
                                spec.name.text +
                                " } from './models';"
                        );
                }
            } else {
                const session = node.moduleSpecifier.text;
                model.unshift(
                    'import { InvalidPayloadError } from ' +
                        JSON.stringify(
                            relative(
                                target,
                                posix.normalize('group/src/' + session)
                            )
                        ) +
                        ';'
                );
                if (source.includes('ServerResponseError'))
                    operation.push(
                        'import { ServerResponseError } from ' +
                            JSON.stringify(session) +
                            ';'
                    );
            }
        } else if (name === 'mapReadModel') {
            model.push(
                'export function mapReadModel(wire: ReadWire): Projection ' +
                    node.body.getText(decoder)
            );
        } else if (name === 'decodeWireItem' || name === 'decodeWireRecord') {
            const body = node.body.statements;
            const offset = name === 'decodeWireItem' ? 1 : 0;
            if (offset)
                operation.push(
                    'function decodeWireItem(value: unknown,index: number){' +
                        body[0].getText(decoder) +
                        ' return decodeWireRecord(value,path); }'
                );
            model.push(
                'export function decodeWireRecord(value: unknown,path: string): ReadWire {\n' +
                    body
                        .slice(offset)
                        .map((n) => n.getText(decoder))
                        .join('\n') +
                    '\n}'
            );
        } else if (
            node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        ) {
            for (const key of ['asRecord', 'invalid'])
                if (source.includes(key + '(')) shared.push(key);
            operation.push(source);
        } else
            model.push(
                (['invalid', 'asRecord'].includes(name) ? 'export ' : '') +
                    source
            );
    }
    files[file] =
        'import { ' +
        shared.join(', ') +
        ' } from ' +
        JSON.stringify(ref) +
        ';\n' +
        operation.join('\n');
    return model.join('\n') + '\n';
}
