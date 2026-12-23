import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SESSION_NATIVE_SOURCES } from '../renderers/angular-application-session-renderer.mjs';
import { REACT_SESSION_NATIVE_SOURCES } from '../renderers/react-application-session-renderer.mjs';
import angular from 'angular-eslint';
import ts from 'typescript';
import { sessionMessages, SOCLE_MESSAGES } from '../core/socle-messages.mjs';

const messages = { ...SOCLE_MESSAGES, ...sessionMessages };

const fieldName = (node) =>
    ts.isComputedPropertyName(node) ? node.expression.text : node.text;

// Ce que chaque règle de restriction nomme à côté de son message.
const restricted = {
    'no-restricted-syntax': 'selector',
    'no-restricted-properties': 'property',
};

// Les diagnostics des restrictions ESLint s’adressent au développeur.
// Continuer à parcourir le fichier et les autres propriétés de la règle.
function lintDiagnostic(path, node) {
    if (
        !/^(?:apps\/[^/]+|libs\/[^/]+-interface)\/eslint(?:\.advice)?\.config\.mjs$/.test(
            path
        ) ||
        !ts.isPropertyAssignment(node) ||
        !ts.isStringLiteral(node.initializer)
    )
        return false;
    const entry = node.parent;
    const list = entry.parent;
    if (!ts.isArrayLiteralExpression(list) || !ts.isSpreadElement(list.parent))
        return false;
    const rule = list.parent.parent;
    if (
        !ts.isArrayLiteralExpression(rule) ||
        !ts.isPropertyAssignment(rule.parent)
    )
        return false;
    const named = restricted[fieldName(rule.parent.name)];
    return (
        named !== undefined &&
        entry.properties.some(
            (p) =>
                ts.isPropertyAssignment(p) &&
                fieldName(p.name) === named &&
                ts.isStringLiteral(p.initializer)
        )
    );
}

// Les fichiers scellés de l'interface portent aussi ceux de Stylelint et du
// rapport de conseils. Chacun se reconnaît à ses voisins dans la même ligne.
const sealedRows = [
    [/\/stylelint(?:\.compiled)?\.config\.mjs$/, ['id', 'primary', 'severity']],
    [/\/lint-advice\.mjs$/, ['id', 'rule', 'motif', 'solution']],
];
const named = (node, name) =>
    ts.isPropertyAssignment(node) && fieldName(node.name) === name;
function sealedDiagnostic(path, node) {
    if (
        !/^libs\/[^/]+-interface\/[^/]+$/.test(path) ||
        !ts.isPropertyAssignment(node) ||
        !ts.isStringLiteral(node.initializer)
    )
        return false;
    const entry = node.parent;
    const row = sealedRows.find(([file]) => file.test(path));
    if (row)
        return row[1].every((name) =>
            entry.properties.some((item) => named(item, name))
        );
    // Forme native de Stylelint : rules: { règle: [option, { message }] }.
    const options = entry.parent;
    return (
        path.endsWith('/stylelint.advice.config.mjs') &&
        ts.isArrayLiteralExpression(options) &&
        options.elements[1] === entry &&
        ts.isPropertyAssignment(options.parent) &&
        named(options.parent.parent.parent, 'rules')
    );
}

export function inventory(files, catalog) {
    const ids = new Set();
    function register(id, source, where) {
        if (!id?.startsWith('socle.')) return;
        assert.ok(Object.hasOwn(messages, id), where + ' ' + id);
        if (source !== undefined)
            assert.equal(source.trim(), messages[id].source, where + ' ' + id);
        ids.add(id);
    }
    function literal(value, where) {
        if (
            typeof value === 'string' &&
            /\p{L}/u.test(value) &&
            /\s/u.test(value.trim())
        )
            assert.fail('SOCLE_TEXTE_EN_DUR ' + where + ' ' + value.trim());
    }

    function template(path, source) {
        const { ast, visitorKeys } = angular.templateParser.parseForESLint(
            source,
            { filePath: path }
        );
        function visit(node, translated = false, noScript = false, locale) {
            const where = path + ':' + node.loc?.start.line;
            const key = node.i18n?.customId;
            if (key) register(key, node.value, where);
            if (noScript && node.name === 'p') {
                locale = node.attributes.find((a) => a.name === 'lang')?.value;
                assert.ok(locale, where);
            }
            if (node.type === 'Text' && node.value.trim()) {
                if (noScript) {
                    const id = 'socle.noscript';
                    const message = catalog.messages[id];
                    assert.equal(
                        node.value.trim(),
                        locale === catalog.source_locale
                            ? message.source
                            : message.translations[locale]?.message,
                        where
                    );
                    register(id, message.source, where);
                } else if (!translated) literal(node.value, where);
                else register(translated, node.value, where);
            }
            if (!translated && node.type === 'Interpolation')
                for (const part of node.strings) literal(part, where);
            if (!translated && node.type === 'LiteralPrimitive')
                literal(node.value, where);
            if (
                node.type === 'TextAttribute' &&
                !key &&
                node.name === 'aria-label'
            )
                literal(node.value, where);
            for (const field of visitorKeys[node.type] ?? [])
                for (const child of [node[field]].flat())
                    if (child)
                        visit(
                            child,
                            field === 'children'
                                ? (key ?? translated)
                                : translated,
                            noScript || node.name === 'noscript',
                            locale
                        );
        }
        for (const node of ast.templateNodes) visit(node);
    }

    function script(path, source) {
        // B7 : le diagnostic technique paramétré du domaine est recopié
        // tel quel. Une retouche du rendu perd cette provenance.
        const native = Object.entries({
            ...SESSION_NATIVE_SOURCES,
            ...REACT_SESSION_NATIVE_SOURCES,
        }).find(([name]) => path.endsWith('/session/' + name))?.[1];
        const inherited =
            native &&
            source ===
                readFileSync(
                    new URL('../../../' + native, import.meta.url),
                    'utf8'
                );
        const ast = ts.createSourceFile(
            path,
            source,
            ts.ScriptTarget.Latest,
            true
        );
        assert.equal(ast.parseDiagnostics.length, 0, path);
        function visit(node, display = false) {
            const where = () =>
                path +
                ':' +
                (ast.getLineAndCharacterOfPosition(node.getStart(ast)).line +
                    1);
            if (
                ts.isTaggedTemplateExpression(node) &&
                node.tag.getText(ast) === '$localize'
            ) {
                const value = node.template.head?.text ?? node.template.text;
                const metadata = value.split(':')[1];
                const id = metadata?.split('@@')[1];
                assert.ok(id, where());
                register(id, value.slice(metadata.length + 2), where());
                return;
            }
            if (
                ts.isElementAccessExpression(node) &&
                node.expression.getText(ast) === 'm'
            ) {
                assert.ok(
                    ts.isStringLiteralLike(node.argumentExpression),
                    where()
                );
                register(node.argumentExpression.text, undefined, where());
            }
            if (
                ts.isPropertyAssignment(node) &&
                fieldName(node.name) === 'template'
            ) {
                assert.ok(ts.isStringLiteralLike(node.initializer), where());
                template(where() + '.html', node.initializer.text);
                return;
            }
            if (
                ts.isJsxText(node) ||
                (display &&
                    (ts.isStringLiteralLike(node) ||
                        ts.isTemplateHead(node) ||
                        ts.isTemplateMiddle(node) ||
                        ts.isTemplateTail(node)))
            )
                literal(node.text, where());
            const property =
                ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node);
            const assignment =
                ts.isBinaryExpression(node) &&
                node.operatorToken.kind === ts.SyntaxKind.EqualsToken;
            const target = assignment
                ? (node.left.name?.text ?? node.left.argumentExpression?.text)
                : property
                  ? fieldName(node.name)
                  : undefined;
            const sink =
                (target === 'message' &&
                    !lintDiagnostic(path, node) &&
                    !sealedDiagnostic(path, node)) ||
                target === 'textContent' ||
                (ts.isCallExpression(node) &&
                    node.expression.kind === ts.SyntaxKind.SuperKeyword &&
                    !(
                        inherited &&
                        ts.isTemplateExpression(node.arguments[0]) &&
                        node.arguments.length === 2
                    )) ||
                (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) ||
                (ts.isJsxAttribute(node) && node.name.text === 'aria-label');
            ts.forEachChild(node, (child) => visit(child, sink || display));
        }
        visit(ast);
    }

    for (const [path, source] of Object.entries(files)) {
        if (path.includes('.spec.')) continue;
        if (path.endsWith('.html')) template(path, source);
        else if (/\.[cm]?[jt]sx?$/.test(path)) script(path, source);
    }
    return ids;
}
