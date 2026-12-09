const dependencyFields = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
];

function keySegments(key) {
    return key.match(/@[^/]+\/[^/]+|[^/]+/g) ?? [];
}

function packageName(identifier) {
    return typeof identifier === 'string'
        ? identifier.match(/^(@[^/@]+\/[^/@]+|[^/@]+)@.+$/)?.[1]
        : undefined;
}

function visibleKey(packages, parent, name) {
    const context = keySegments(parent);
    while (context.length) {
        const key = [...context, name].join('/');
        if (Object.hasOwn(packages, key)) return key;
        context.pop();
    }
    return Object.hasOwn(packages, name) ? name : undefined;
}

function aliasTarget(lock, name, spec) {
    if (typeof spec !== 'string') return;
    if (spec === 'catalog:' || spec === 'catalog:default')
        spec = lock.catalog?.[name];
    else if (spec.startsWith('catalog:'))
        spec = lock.catalogs?.[spec.slice('catalog:'.length)]?.[name];
    if (typeof spec === 'string' && spec.startsWith('npm:'))
        return packageName(spec.slice('npm:'.length));
}

export function lockIdentityPolicyErrors(pkg, lock) {
    const packages = lock?.packages;
    if (!packages || typeof packages !== 'object' || Array.isArray(packages))
        return [
            'bun.lock : packages doit être un objet pour vérifier les identités',
        ];

    const mismatches = new Map();
    for (const [key, record] of Object.entries(packages)) {
        const identity = Array.isArray(record) ? record[0] : undefined;
        const name = packageName(identity);
        if (!name || name !== keySegments(key).at(-1))
            mismatches.set(key, {
                identity,
                name,
                aliased: false,
                conflict: false,
            });
    }
    if (!mismatches.size) return [];

    const checkDeclarations = (parent, manifest, fields) => {
        for (const field of fields) {
            for (const [name, spec] of Object.entries(
                manifest?.[field] ?? {}
            )) {
                const mismatch = mismatches.get(
                    visibleKey(packages, parent, name)
                );
                if (!mismatch) continue;
                const target = aliasTarget(lock, name, spec);
                if (target && mismatch.name === target) mismatch.aliased = true;
                else mismatch.conflict = true;
            }
        }
    };
    checkDeclarations('', pkg, dependencyFields);
    for (const [path, workspace] of Object.entries(lock.workspaces ?? {}))
        if (path)
            checkDeclarations(
                workspace.name ?? '',
                workspace,
                dependencyFields
            );

    const transitiveFields = dependencyFields.filter(
        (field) => field !== 'devDependencies'
    );
    for (const [key, record] of Object.entries(packages))
        if (Array.isArray(record))
            checkDeclarations(key, record[2], transitiveFields);

    return [...mismatches]
        .filter(([, { aliased, conflict }]) => !aliased || conflict)
        .map(
            ([key, { identity }]) =>
                `bun.lock packages[${JSON.stringify(key)}] : identité incohérente (${String(identity)})`
        );
}
