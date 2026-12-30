import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import ts from 'typescript';

const forbidden = new Set([
    'skip',
    'only',
    'fixme',
    'fail',
    'failIf',
    'route',
    'goto',
    'pause',
    'getPrototypeOf',
    'constructor',
    'unroute',
    'routeFromHAR',
    'routeWebSocket',
    'evaluate',
    'evaluateHandle',
    '$eval',
    '$$eval',
    'evaluateAll',
    'addInitScript',
    'exposeBinding',
    'exposeFunction',
    'addScriptTag',
    'addStyleTag',
    'context',
    'newContext',
    'newPage',
    'request',
    'APIRequestContext',
    'launch',
    'newCDPSession',
    'extend',
    'info',
    'attach',
    'attachments',
    'mock',
    'stub',
    'spyOn',
    'setContent',
    'setStorageState',
]);

const titleOf = (node) =>
    ts.isStringLiteralLike(node) ? node.text : undefined;

export function inspectJourney(source, app, path, { piece, local } = {}) {
    const tree = ts.createSourceFile(
        path,
        source,
        ts.ScriptTarget.Latest,
        true
    );
    const fail = (reason) => {
        throw new Error(reason + ' ' + path);
    };
    const fixtures = new Set(['test', 'expect']);
    const comments = ts.createScanner(
        ts.ScriptTarget.Latest,
        false,
        ts.LanguageVariant.Standard,
        source
    );
    for (
        let token = comments.scan();
        token !== ts.SyntaxKind.EndOfFileToken;
        token = comments.scan()
    )
        if (
            [
                ts.SyntaxKind.SingleLineCommentTrivia,
                ts.SyntaxKind.MultiLineCommentTrivia,
            ].includes(token) &&
            /eslint-(?:disable|enable)|eslint\s+playwright/.test(
                comments.getTokenText()
            )
        )
            fail('DIRECTIVE_PARCOURS');

    const cases = [];
    function visit(node) {
        ts.forEachChild(node, visit);
        if (ts.isImportDeclaration(node)) {
            const name = node.moduleSpecifier.text;
            if (local && /^\.\.?\//.test(name)) {
                local(name);
                return;
            }
            if (
                name !== '@socle-testing/' + app ||
                !node.importClause?.namedBindings ||
                !ts.isNamedImports(node.importClause.namedBindings) ||
                node.importClause.name ||
                node.importClause.namedBindings.elements.some(
                    (item) => item.propertyName || !fixtures.has(item.name.text)
                )
            )
                fail('IMPORT_PARCOURS');
            if (
                piece &&
                !node.importClause.isTypeOnly &&
                node.importClause.namedBindings.elements.some(
                    (item) => !item.isTypeOnly && item.name.text === 'test'
                )
            )
                fail('TEST_PIECE_PARCOURS');
        }
        if (
            [
                ts.SyntaxKind.ImportKeyword,
                ts.SyntaxKind.ImportType,
                ts.SyntaxKind.ImportEqualsDeclaration,
                ts.SyntaxKind.ExportDeclaration,
                ts.SyntaxKind.ExportAssignment,
            ].includes(node.kind) ||
            (ts.isIdentifier(node) &&
                [
                    'require',
                    'fetch',
                    'XMLHttpRequest',
                    'WebSocket',
                    'process',
                    'Reflect',
                    'Function',
                    'eval',
                    'globalThis',
                    'window',
                ].includes(node.text))
        )
            fail('IMPORT_PARCOURS');
        if (
            (ts.isPropertyAccessExpression(node) &&
                forbidden.has(node.name.text)) ||
            (ts.isElementAccessExpression(node) &&
                ((!ts.isStringLiteralLike(node.argumentExpression) &&
                    !ts.isNumericLiteral(node.argumentExpression)) ||
                    forbidden.has(node.argumentExpression.text))) ||
            (ts.isBindingElement(node) &&
                (ts.isComputedPropertyName(node.propertyName ?? node.name) ||
                    forbidden.has(
                        node.propertyName?.text ?? node.name.getText(tree)
                    )))
        )
            fail('API_PARCOURS_INTERDITE');

        if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'test'
        ) {
            if (piece) fail('TEST_PIECE_PARCOURS');
            const title = node.arguments[0] && titleOf(node.arguments[0]);
            if (!title?.trim()) fail('TITRE_PARCOURS_REQUIS');
            let assertion = false;
            function detect(child) {
                if (ts.isIdentifier(child) && child.text === 'expect')
                    assertion = true;
                ts.forEachChild(child, detect);
            }
            if (node.arguments.length > 1) detect(node.arguments.at(-1));
            if (!assertion) fail('ASSERTION_PARCOURS_ABSENTE');
            cases.push(title);
        }
    }
    visit(tree);
    if (!piece) assert.ok(cases.length, 'FICHIER_PARCOURS_VIDE ' + path);
    return cases;
}

export async function journeysIn(root, app) {
    const directory = join(root, 'libs', app + '-interface', 'src');
    const found = await readdir(directory, {
        withFileTypes: true,
        recursive: true,
    });
    const entries = new Map(
        found.map((file) => [join(file.parentPath, file.name), file])
    );
    const essais = join(directory, 'essais') + sep;
    const label = (path) => path.slice(root.length + 1);
    const visited = new Set();
    const journeys = new Map();
    function piecePath(path, name) {
        const target = resolve(dirname(path), name);
        const refuse = (code) =>
            new Error(code + ' ' + label(path) + ' : ' + name);
        if (!path.startsWith(essais) || !target.startsWith(essais))
            throw refuse('PIECE_PARCOURS_HORS_ESSAIS');
        for (
            let parent = dirname(target);
            parent !== directory;
            parent = dirname(parent)
        )
            if (entries.get(parent)?.isSymbolicLink())
                throw refuse('LIEN_PIECE_PARCOURS');
        if (/\.[cm]?jsx?$/.test(name)) throw refuse('TYPE_PIECE_PARCOURS');
        const candidates = name.endsWith('.ts')
            ? [target]
            : [target, target + '.js', target + '.ts'];
        const file = candidates.find((candidate) => {
            const entry = entries.get(candidate);
            return entry && !entry.isDirectory();
        });
        if (!file) throw refuse('PIECE_PARCOURS_ABSENTE');
        const entry = entries.get(file);
        if (entry.isSymbolicLink()) throw refuse('LIEN_PIECE_PARCOURS');
        if (
            !entry.isFile() ||
            !file.endsWith('.ts') ||
            /\.(?:d|test|spec|e2e|pw)\.ts$/.test(file)
        )
            throw refuse('TYPE_PIECE_PARCOURS');
        return file;
    }
    async function inspect(path, piece) {
        if (visited.has(path)) return;
        visited.add(path);
        const read = [];
        const cases = inspectJourney(
            await readFile(path, 'utf8'),
            app,
            label(path),
            {
                piece,
                local: (name) => read.push(piecePath(path, name)),
            }
        );
        if (!piece) journeys.set(path, cases);
        for (const dependency of read) await inspect(dependency, true);
    }
    for (const [path, file] of entries) {
        if (!path.endsWith('.e2e.ts')) continue;
        assert.ok(file.isFile(), 'LIEN_PARCOURS ' + file.name);
        await inspect(path, false);
    }
    return journeys;
}

export function executedExpect(steps, file, after = -Infinity) {
    return steps.some(
        (step) =>
            !step.error &&
            step.category !== 'hook' &&
            ((step.category === 'expect' &&
                step.location?.file === file &&
                (after === -Infinity ||
                    (step.startTime?.getTime() ?? -Infinity) +
                        (step.duration ?? 0) >=
                        after)) ||
                executedExpect(step.steps, file, after))
    );
}
