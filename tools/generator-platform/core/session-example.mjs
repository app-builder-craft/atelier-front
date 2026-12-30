// Réponses fictives du cadre, du banc et des essais de navigation générés.
export const tokens = (pointer) =>
    pointer
        .split('/')
        .slice(1)
        .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));

// Pose une valeur, en créant ce qui manque sur le chemin.
export function put(document, pointer, value) {
    const path = tokens(pointer);
    let node = document;
    const set = (key, entry) =>
        Object.defineProperty(node, key, {
            value: entry,
            writable: true,
            enumerable: true,
            configurable: true,
        });
    for (const name of path.slice(0, -1)) {
        if (
            !Object.hasOwn(node, name) ||
            node[name] === null ||
            typeof node[name] !== 'object'
        )
            set(name, {});
        node = node[name];
    }
    set(path.at(-1), value);
}
export const at = (document, pointer) =>
    tokens(pointer).reduce((node, name) => node?.[name], document);

// Le chemin est celui du droit, même quand la page hérite de celui de sa liste.
export function exampleRights(session, pages) {
    const { actions_pointer, path_pointer, label_pointer, children_pointer } =
        session.menu;
    if (!actions_pointer) return undefined;
    const permissions = new Set();
    const byPath = new Map();
    for (const page of pages) {
        const commands = (page.actions ?? []).flatMap(
            (action) => action.authorization?.permissions ?? []
        );
        for (const name of [...page.access.permissions, ...commands]) {
            const pair = /^(\/[^#]*)#([^#\s]+)$/.exec(name);
            if (!pair) permissions.add(name);
            else {
                const [, path, action] = pair;
                if (!byPath.has(path)) byPath.set(path, new Set());
                byPath.get(path).add(action);
            }
        }
    }
    function fill(menu, paths, removed = new Set()) {
        const missing = new Set(
            [...byPath.keys()].filter((path) => paths.includes(path))
        );
        function visit(item) {
            const path = at(item, path_pointer);
            if (byPath.has(path)) {
                missing.delete(path);
                put(
                    item,
                    actions_pointer,
                    [...byPath.get(path)].filter(
                        (action) => !removed.has(path + '#' + action)
                    )
                );
            }
            if (children_pointer) at(item, children_pointer)?.forEach(visit);
        }
        menu.forEach(visit);
        for (const path of [...missing]) {
            const item = {};
            put(item, label_pointer, path);
            put(item, path_pointer, path);
            visit(item);
            menu.push(item);
        }
        return menu;
    }
    return { permissions: [...permissions], paths: [...byPath.keys()], fill };
}
