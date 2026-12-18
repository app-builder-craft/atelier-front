import assert from 'node:assert/strict';
import { readFile, stat, unlink } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

// Les arcs dynamiques délimitent les chargements différés. Plusieurs entrées
// peuvent importer le même CSS, qui n'est facturé qu'une fois.
export function measureClosures(nodes, roots, bytes) {
    const chunks = new Map();
    const pending = new Set(roots);
    const initial = new Set();
    function collect(keys) {
        const visited = new Set(),
            files = new Set(),
            modules = new Set(),
            queue = [...keys];
        while (queue.length) {
            const key = queue.pop();
            if (visited.has(key)) continue;
            visited.add(key);
            const node = nodes.get(key);
            assert.ok(node, 'BUNDLE_MISSING_CHUNK ' + key);
            files.add(node.file);
            for (const css of node.css ?? []) files.add(css);
            for (const source of node.modules) modules.add(source);
            for (const dep of node.imports ?? []) queue.push(dep);
            for (const lazy of node.dynamicImports ?? []) pending.add(lazy);
        }
        let size = 0;
        for (const file of files) {
            if (initial.has(file)) continue;
            assert.ok(
                Number.isSafeInteger(bytes.get(file)) && bytes.get(file) >= 0,
                'BUNDLE_MISSING_SIZE ' + file
            );
            size += bytes.get(file);
        }
        return { size, files: [...files].sort(), modules: [...modules].sort() };
    }
    assert.ok(roots.length, 'BUNDLE_NO_ENTRY');
    const start = collect(roots);
    assert.deepEqual(start.modules, [], 'BUNDLE_INITIAL_CLIENT');
    for (const file of start.files) initial.add(file);
    for (const key of pending)
        if (!roots.includes(key)) chunks.set(key, collect([key]));
    return { initial: start, deferred: chunks };
}

export function checkPage(result, entry, group) {
    const page = result.deferred.get(entry);
    assert.ok(page, 'BUNDLE_PAGE_MISSING');
    assert.ok(
        page.modules.some((source) => source.startsWith(group + '/')),
        'BUNDLE_GROUP_MISSING'
    );
    for (const source of page.modules)
        assert.ok(
            source.startsWith(group + '/') || source.startsWith('models/'),
            'BUNDLE_OTHER_GROUP ' + source
        );
}

export async function measureVite(dist) {
    const evidence = ['manifest.json', 'modules.json'].map((file) =>
        join(dist, '.vite', file)
    );
    try {
        const [manifest, sources] = await Promise.all(
            evidence.map(async (path) =>
                JSON.parse(await readFile(path, 'utf8'))
            )
        );
        const nodes = new Map(),
            roots = [],
            bytes = new Map();
        for (const [key, node] of Object.entries(manifest)) {
            if (!/\.m?js$/.test(node.file)) continue;
            if (node.isEntry) roots.push(key);
            assert.ok(
                Object.hasOwn(sources, node.file) &&
                    Array.isArray(sources[node.file]),
                'BUNDLE_ATTRIBUTION'
            );
            nodes.set(key, { ...node, modules: sources[node.file] });
            for (const file of [node.file, ...(node.css ?? [])]) {
                const path = resolve(dist, file);
                assert.ok(path.startsWith(resolve(dist) + sep), 'BUNDLE_PATH');
                bytes.set(file, (await stat(path)).size);
            }
        }
        return measureClosures(nodes, roots, bytes);
    } finally {
        await Promise.all(
            evidence.map((path) =>
                unlink(path).catch((error) => {
                    if (error.code !== 'ENOENT') throw error;
                })
            )
        );
    }
}

export function measureAngular(stats, entryFiles) {
    const nodes = new Map(),
        bytes = new Map();
    for (const [file, output] of Object.entries(stats.outputs)) {
        if (!/\.(?:m?js|css)$/.test(file)) continue;
        const modules = [];
        for (const [path, info] of Object.entries(output.inputs)) {
            const parts = path.replaceAll('\\', '/').split('/src/client/');
            if (parts.length > 1 && info.bytesInOutput > 0)
                modules.push(parts.at(-1));
        }
        const imports = [],
            dynamicImports = [];
        for (const edge of output.imports) {
            if (edge.external) continue;
            (edge.kind === 'dynamic-import' ? dynamicImports : imports).push(
                edge.path
            );
        }
        if (output.cssBundle) imports.push(output.cssBundle);
        nodes.set(file, { file, imports, dynamicImports, modules });
        bytes.set(file, output.bytes);
    }
    return measureClosures(nodes, entryFiles, bytes);
}
