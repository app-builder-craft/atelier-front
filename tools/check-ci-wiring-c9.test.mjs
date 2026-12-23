import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

// Contrat des cellules de #1789. Lire le programme comme source, sans
// importer son point d'entrée ni lancer ses commandes.
function faqWiring(source) {
    const tree = ts.createSourceFile(
        'check-external-application-shells.mjs',
        source,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.JS
    );
    assert.deepEqual(tree.parseDiagnostics, []);
    const main = tree.statements.find(
        (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'main'
    );
    const run = main?.body?.statements.find(ts.isTryStatement);
    assert.ok(run, 'C9 : bloc principal de la preuve absent');
    const loops = run.tryBlock.statements.filter(ts.isForOfStatement);

    const literals = (node) => {
        assert.ok(node && ts.isArrayLiteralExpression(node));
        return node.elements.map((element) => {
            if (ts.isArrayLiteralExpression(element)) return literals(element);
            assert.ok(ts.isStringLiteral(element));
            return element.text;
        });
    };
    function checkCall(loop, label) {
        const body = loop.statement;
        const statements = ts.isBlock(body) ? body.statements : [body];
        const call = statements.find(
            (node) =>
                ts.isExpressionStatement(node) &&
                ts.isAwaitExpression(node.expression) &&
                ts.isCallExpression(node.expression.expression) &&
                node.expression.expression.expression.getText() === 'qualifyFaq'
        );
        assert.ok(call, 'C9 : appel FAQ absent dans ' + label.split('/')[0]);
        assert.deepEqual(
            call.expression.expression.arguments.map((node) => node.getText()),
            ['session', 'plan', label]
        );
    }

    const document = loops.find(
        (loop) => loop.initializer.getText() === 'const kind'
    );
    assert.ok(
        document && ts.isBlock(document.statement),
        'C9 : boucle EXT03a absente'
    );
    assert.deepEqual(
        literals(document.expression),
        ['A', 'B'],
        'C9 : produits EXT03a'
    );
    const review = document.statement.statements
        .filter(ts.isForOfStatement)
        .find(
            (loop) =>
                ts.isAwaitExpression(loop.expression) &&
                ts.isCallExpression(loop.expression.expression) &&
                loop.expression.expression.expression.getText() ===
                    'reviewCellShells'
        );
    assert.ok(review, 'C9 : revue EXT03a absente');
    const [root, kind, fixture, profiles, runCell] =
        review.expression.expression.arguments;
    assert.deepEqual(
        [root, kind, fixture].map((node) => node.getText()),
        ['root', 'kind', 'fixture']
    );
    assert.deepEqual(
        literals(profiles),
        ['angular-pwa', 'react-spa'],
        'C9 : profils EXT03a'
    );
    assert.equal(
        runCell.getText(),
        '(profile) => runNativeDocumentCell(session, fixture, profile)'
    );
    checkCall(review, '`EXT03a/${kind}/${plan.profile}`');

    const session = loops.find(
        (loop) => loop.initializer.getText() === 'const [kind, domain]'
    );
    assert.ok(
        session && ts.isBlock(session.statement),
        'C9 : boucle X0 absente'
    );
    assert.deepEqual(
        literals(session.expression),
        [
            ['A', 'observatory'],
            ['B', 'equipment-hire'],
        ],
        'C9 : domaines X0'
    );
    const plans = session.statement.statements
        .filter(ts.isForOfStatement)
        .find((loop) => loop.initializer.getText() === 'const plan');
    assert.ok(
        plans && ts.isArrayLiteralExpression(plans.expression),
        'C9 : boucle des plans X0 absente'
    );
    assert.deepEqual(
        plans.expression.elements.map((node) => node.getText()),
        ['shell.plan', 'shell.react.plan'],
        'C9 : plans X0'
    );
    checkCall(plans, '`X0/${domain}/${plan.profile}`');

    return { profiles, plans };
}

test('C9 : les huit cellules FAQ sont raccordées à la preuve extérieure', () => {
    const source = readFileSync(
        new URL(
            './generator-platform/check-external-application-shells.mjs',
            import.meta.url
        ),
        'utf8'
    );
    const { profiles, plans } = faqWiring(source);
    for (const [array, only, diagnostic] of [
        [profiles, "['angular-pwa']", /C9 : profils EXT03a/],
        [plans.expression, '[shell.plan]', /C9 : plans X0/],
    ]) {
        const removed =
            source.slice(0, array.getStart()) + only + source.slice(array.end);
        assert.throws(() => faqWiring(removed), diagnostic);
    }
});
