// Relie chaque composant brut aux opérations qui le référencent, même
// indirectement. Les schémas communs sont parcourus une seule fois.
import { METHODS } from './project-variants.mjs';

function references(node) {
    const found = new Set();
    const stack = [node];
    while (stack.length) {
        const current = stack.pop();
        if (!current || typeof current !== 'object') continue;
        if (
            typeof current.$ref === 'string' &&
            current.$ref.startsWith('#/components/')
        )
            found.add(current.$ref.split('/').slice(0, 4).join('/'));
        for (const value of Object.values(current)) stack.push(value);
    }
    return found;
}

export function operationOrigins(document) {
    const users = new Map();
    const edges = new Map();
    for (const [group, components] of Object.entries(document.components ?? {}))
        for (const [name, component] of Object.entries(components)) {
            const escaped = name.replaceAll('~', '~0').replaceAll('/', '~1');
            edges.set(
                '#/components/' + group + '/' + escaped,
                references(component)
            );
        }
    function add(location, operation) {
        if (!users.has(location)) users.set(location, new Set());
        users.get(location).add(operation);
    }
    for (const [path, item] of Object.entries(document.paths ?? {})) {
        for (const method of METHODS) {
            if (!item[method]) continue;
            const id = method.toUpperCase() + ' ' + path;
            for (const place of [id, path, '#']) add(place, id);
            const pending = [...references([item.parameters, item[method]])];
            for (const requirement of item[method].security ??
                document.security ??
                [])
                for (const key of Object.keys(requirement))
                    pending.push('#/components/securitySchemes/' + key);
            const seen = new Set();
            while (pending.length) {
                const key = pending.pop();
                if (seen.has(key)) continue;
                seen.add(key);
                add(key, id);
                for (const next of edges.get(key) ?? []) pending.push(next);
            }
        }
    }
    return (locations) => {
        const result = new Set();
        for (const location of locations)
            for (const id of users.get(location) ?? []) result.add(id);
        return [...result].sort();
    };
}
