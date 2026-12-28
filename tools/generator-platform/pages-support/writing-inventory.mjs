import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

import { productRoot } from './product.mjs';
import { idOf, readClientReport } from './read-plan.mjs';

export async function interfaceOperations(subject) {
    const { app, session, pages } = subject;
    const access = [
        session?.producer,
        session?.challenge?.verification?.producer,
        session?.challenge?.resend?.producer,
    ].filter(Boolean);
    const sessionIds = new Set([
        ...access.flatMap(({ page_id, action_id }) =>
            pages
                .find(({ id }) => id === page_id)
                .actions.filter(({ id }) => id === action_id)
                .map(({ operation_ref }) => idOf(operation_ref))
        ),
        ...(session?.logout_operation_ref
            ? [idOf(session.logout_operation_ref)]
            : []),
    ]);
    const used = new Set(
        pages.flatMap(({ actions, loads }) =>
            [...actions, ...loads]
                .filter(({ operation_ref }) => operation_ref)
                .map(({ operation_ref }) => idOf(operation_ref))
        )
    );
    const entries = (await readClientReport(subject)).filter(
        ({ status }) => status === 'rendered'
    );
    const ui = join(productRoot, 'libs', app + '-interface', 'src');
    const client = join(productRoot, 'libs', app + '-socle', 'src/client');
    const alias = '@socle-client/' + app + '/';
    const known = new Map(
        entries.map((entry) => [resolve(client, entry.module), idOf(entry)])
    );
    const files = await readdir(ui, { recursive: true, withFileTypes: true });
    const parsed = new Map();
    async function scan(path, names) {
        const base = path.replace(/\.ts$/, '');
        if (known.has(base)) {
            used.add(known.get(base));
            return;
        }
        const key = JSON.stringify([base, names]);
        if (parsed.has(key)) return;
        parsed.set(key, true);
        for (const file of [base + '.ts', join(base, 'index.ts')]) {
            const code = await readFile(file, 'utf8').catch((error) => {
                if (error.code === 'ENOENT' || error.code === 'ENOTDIR')
                    return undefined;
                throw error;
            });
            if (code !== undefined) await readImports(code, file, names, true);
        }
    }
    async function readImports(code, path, names, barrel) {
        const tree = ts.createSourceFile(path, code, ts.ScriptTarget.Latest);
        for (const node of tree.statements) {
            if (
                !(
                    ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
                ) ||
                !node.moduleSpecifier ||
                node.isTypeOnly ||
                node.importClause?.isTypeOnly
            )
                continue;
            if (barrel && !ts.isExportDeclaration(node)) continue;
            const ref = node.moduleSpecifier.text;
            const target = ref.startsWith(alias)
                ? resolve(client, ref.slice(alias.length))
                : barrel && ref.startsWith('.')
                  ? resolve(dirname(path), ref)
                  : undefined;
            if (!target?.startsWith(client + '/')) continue;
            const binding =
                node.importClause?.namedBindings ?? node.exportClause;
            if (
                binding &&
                ts.isNamespaceExport(binding) &&
                names &&
                !names.includes(binding.name.text)
            )
                continue;
            const selected =
                (binding && ts.isNamedImports(binding)) ||
                (binding && ts.isNamedExports(binding))
                    ? binding.elements
                          .filter(
                              (entry) =>
                                  !entry.isTypeOnly &&
                                  (!names || names.includes(entry.name.text))
                          )
                          .map(
                              (entry) => (entry.propertyName ?? entry.name).text
                          )
                    : names;
            if (!selected || selected.length) await scan(target, selected);
        }
    }
    for (const file of files.filter(
        ({ name }) =>
            /\.tsx?$/.test(name) && !/\.(?:spec|e2e|test|d)\.tsx?$/.test(name)
    )) {
        const path = join(file.parentPath, file.name);
        if (file.isFile())
            await readImports(await readFile(path, 'utf8'), path);
    }
    for (const id of sessionIds) used.delete(id);
    return used;
}
