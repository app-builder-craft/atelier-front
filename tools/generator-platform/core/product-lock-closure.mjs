// La fermeture du verrou d'un produit qui a ajouté des bibliothèques : ce que
// l'atelier a scellé reste identique, et chaque nouveau paquet vient d'un ajout.
import {
    dependencyEdges,
    resolveLockKey,
} from '../../library-setup/dependency-resolution.mjs';
import { sha256, stableStringify } from './generation-manifest.mjs';
import { externalFailure } from './external-application-paths.mjs';

export function packageIdentityFields(record) {
    if (!Array.isArray(record)) externalFailure('invalid locked package');
    const identity = record[0]?.match(/^(@[^/]+\/[^@]+|[^@]+)@(.+)$/);
    if (!identity) externalFailure('package integrity or identity missing');
    return { name: identity[1], version: identity[2] };
}

export function packageIdentity(record) {
    const identity = packageIdentityFields(record);
    const integrity = record.find(
        (part) => typeof part === 'string' && part.startsWith('sha512-')
    );
    if (!integrity) externalFailure('package integrity or identity missing');
    return { ...identity, integrity };
}

// Un alias npm (`string-width-cjs` → `npm:string-width@4`) porte le nom du
// paquet visé dans le verrou. Le présenter sous son alias au résolveur commun.
function resolveEdge(packages, parent, name, range) {
    if (!range?.startsWith('npm:'))
        return resolveLockKey(packages, parent, name, range);
    const target = range.slice(4);
    const at = target.lastIndexOf('@');
    const real = (at > 0 ? target.slice(0, at) : target) + '@';
    const view = Object.fromEntries(
        Object.entries(packages).map(([key, record]) => [
            key,
            (key === name || key.endsWith('/' + name)) &&
            record[0].startsWith(real)
                ? [
                      name + '@' + record[0].slice(real.length),
                      ...record.slice(1),
                  ]
                : record,
        ])
    );
    return resolveLockKey(
        view,
        parent,
        name,
        at > 0 ? target.slice(at + 1) : '*'
    );
}

function lockGraph(packages, { overrides, dependency_deviations: deviations }) {
    const records = Object.fromEntries(
        Object.entries(packages).map(([key, record]) => [
            key,
            sha256(stableStringify(record)),
        ])
    );
    const edges = new Map();
    function children(key) {
        if (!edges.has(key)) {
            const links = dependencyEdges(packages[key]).flatMap(
                ({ name, spec, optional, kind }) => {
                    let range = Object.hasOwn(overrides, name)
                        ? overrides[name]
                        : spec;
                    if (optional && kind === 'peerDependencies') {
                        const exception = deviations.find(
                            (edge) =>
                                edge.reason === 'optional-peer' &&
                                edge.name === name &&
                                edge.requested === spec &&
                                edge.parent_sha256 === records[key]
                        );
                        if (
                            exception &&
                            records[
                                resolveLockKey(packages, key, name, undefined)
                            ] === exception.child_sha256
                        )
                            range = exception.effective_requested;
                    }
                    const child = resolveEdge(packages, key, name, range);
                    if (!child && !optional)
                        externalFailure(
                            `bun.lock : ${key} exige ${name}@${range}`
                        );
                    return child ? [{ child, kind, name }] : [];
                }
            );
            edges.set(key, links);
        }
        return edges.get(key);
    }
    return { records, children };
}

function reachableLockKeys(roots, children, stop = () => false) {
    const reached = new Set(roots);
    const queue = [...roots];
    for (const key of queue) {
        if (stop(key)) continue;
        for (const { child } of children(key)) {
            if (reached.has(child)) continue;
            reached.add(child);
            queue.push(child);
        }
    }
    return reached;
}

export function checkOpenProductLock(lock, extra, manifest, sealed) {
    const baseline = lockGraph(sealed, manifest);
    const actual = lockGraph(lock.packages, manifest);
    const approved = new Set(Object.values(baseline.records));
    const integrities = new Map(
        Object.values(sealed).map((record) => [
            record[0],
            packageIdentity(record).integrity,
        ])
    );
    const reached = reachableLockKeys(
        [...Object.keys(manifest.packages), ...extra],
        actual.children
    );
    // An added package can bring fresh dependencies. Once it enters a sealed
    // record, that record's own dependencies still belong to the sealed graph.
    const additions = reachableLockKeys(extra, actual.children, (key) =>
        approved.has(actual.records[key])
    );
    const edge = (graph, key, { child, name, kind }) =>
        JSON.stringify([graph.records[key], name, kind, graph.records[child]]);
    const sealedEdges = new Set(
        Object.keys(sealed).flatMap((key) =>
            baseline.children(key).map((link) => edge(baseline, key, link))
        )
    );
    for (const [key, record] of Object.entries(lock.packages)) {
        if (!reached.has(key))
            externalFailure(
                `product lock contains an unreachable package: ${key}`
            );
        if (
            (integrities.has(record[0]) &&
                integrities.get(record[0]) !==
                    packageIdentity(record).integrity) ||
            (!approved.has(actual.records[key]) && !additions.has(key))
        )
            externalFailure(`product dependency snapshot differs: ${key}`);
    }
    for (const key of reached) {
        if (!approved.has(actual.records[key])) continue;
        for (const link of actual.children(key)) {
            // Bun may rebind a peer to a different already sealed record.
            if (link.kind === 'peerDependencies' || additions.has(link.child))
                continue;
            if (!sealedEdges.has(edge(actual, key, link)))
                externalFailure(
                    `product dependency snapshot differs: ${key} → ${link.name}`
                );
        }
    }
}
