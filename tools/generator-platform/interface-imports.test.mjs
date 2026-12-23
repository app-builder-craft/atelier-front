import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Linter } from 'eslint';
import { importRestrictions } from './renderers/product-import-policy.mjs';

const linter = new Linter();
function diagnostic(source, restrictions) {
    const messages = linter.verify(source, {
        rules: { 'no-restricted-syntax': ['error', ...restrictions] },
    });
    for (const message of messages) {
        assert.equal(message.ruleId, 'no-restricted-syntax');
        assert.equal(message.severity, 2);
        assert.equal(message.line, 1);
    }
    return messages.map(({ message }) => message);
}

test('L2 conserve les imports existants et distingue la proposition A-4', () => {
    const dynamic = importRestrictions('interface', 'dynamic');
    const meta = importRestrictions('interface', 'meta');
    const a4 = [
        {
            selector: "ImportExpression[source.type!='Literal']",
            message: 'A-4',
        },
    ];
    for (const [source, existing, proposed] of [
        ["import('./detail')", [], []],
        ['import(`./detail`)', [], ['A-4']],
        ['import(nom)', [dynamic[0].message], ['A-4']],
        ['import(`./${nom}`)', [dynamic[0].message], ['A-4']],
        ['import.meta.url', [meta[0].message], []],
    ]) {
        assert.deepEqual(
            diagnostic(source, [...dynamic, ...meta]),
            existing,
            source
        );
        assert.deepEqual(diagnostic(source, a4), proposed, source);
    }
});
