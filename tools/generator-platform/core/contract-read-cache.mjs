import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';

const active = new AsyncLocalStorage();
const validations = new WeakMap();
export function withContractReads(work) {
    if (active.getStore()) return work(active.getStore());
    const scope = { trees: new Map(), parses: 0 };
    return active.run(scope, () => work(scope));
}

function freezeTree(tree) {
    const pending = [tree];
    while (pending.length) {
        const node = pending.pop();
        if (!node || typeof node !== 'object') continue;
        Object.freeze(node);
        for (const value of Object.values(node)) pending.push(value);
    }
    return tree;
}

export function cachedContract(bytes, root, limits, parse) {
    const scope = active.getStore();
    if (!scope) return parse();
    const digest = createHash('sha256').update(bytes).digest('hex');
    const key = JSON.stringify([
        'v1',
        realpathSync(root),
        digest,
        Object.entries(limits).sort(([a], [b]) => a.localeCompare(b)),
    ]);
    if (!scope.trees.has(key)) {
        scope.parses++;
        const tree = freezeTree(parse());
        if (tree && typeof tree === 'object') validations.set(tree, new Map());
        scope.trees.set(key, tree);
    }
    return scope.trees.get(key);
}

export function memoizeContractValidation(validate) {
    return function validateContract(contract, schema) {
        const cache = validations.get(contract);
        if (!cache) return validate(contract, schema);
        const key = createHash('sha256')
            .update(JSON.stringify(schema) ?? 'undefined')
            .digest('hex');
        if (!cache.has(key)) cache.set(key, [...validate(contract, schema)]);
        return [...cache.get(key)];
    };
}
