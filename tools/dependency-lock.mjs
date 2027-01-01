import semver from 'semver';

import { parseJsonc, parseWithoutDuplicateKeys } from './bun-lock.mjs';

function fail(message) {
    throw new Error(`dependency resolution: ${message}`);
}

function packageNameFromRecord(record) {
    if (!Array.isArray(record) || typeof record[0] !== 'string') return null;
    const match = record[0].match(/^(@[^/]+\/[^@]+|[^@]+)@(.+)$/);
    return match ? { name: match[1], version: match[2] } : null;
}

export function dependencyEdges(record) {
    const metadata = Array.isArray(record) ? record[2] : null;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata))
        return [];
    const optionalPeers = new Set(
        Array.isArray(metadata.optionalPeers) ? metadata.optionalPeers : []
    );
    return [
        ...Object.entries(metadata.dependencies ?? {}).map(([name, spec]) => ({
            name,
            spec,
            optional: false,
            kind: 'dependencies',
        })),
        ...Object.entries(metadata.optionalDependencies ?? {}).map(
            ([name, spec]) => ({
                name,
                spec,
                optional: true,
                kind: 'optionalDependencies',
            })
        ),
        ...Object.entries(metadata.peerDependencies ?? {}).map(
            ([name, spec]) => ({
                name,
                spec,
                optional: optionalPeers.has(name),
                kind: 'peerDependencies',
            })
        ),
    ];
}

/**
 * Résolution trouvée mais hors de la plage demandée : un verrou périmé, à
 * distinguer d'un verrou malformé (Error simple).
 */
export class LockRangeError extends Error {
    constructor(key, version, name, spec) {
        super(
            `library dependency resolution: ${key}@${version} ne satisfait pas ${name}@${spec}`
        );
        this.name = 'LockRangeError';
        this.key = key;
        this.version = version;
        this.dependency = name;
        this.spec = spec;
    }
}

function owningContext(packages, key) {
    const identity = packageNameFromRecord(packages[key]);
    if (!identity) fail(`record de paquet invalide : ${key}`);
    // Une clé du verrou est un chemin de NOMS DE DÉPENDANCE (alias `npm:`
    // compris), pas de noms d'identité : `string-width-cjs/emoji-regex` est
    // sous le record `string-width-cjs`, dont l'identité est `string-width`.
    // Le contexte parent est donc la clé sans son dernier segment, en gardant
    // les portées `@scope/nom` entières.
    const segments = key.match(/@[^/]+\/[^/]+|[^/]+/g) ?? [];
    return segments.slice(0, -1).join('/');
}

export function resolveLockKey(
    packages,
    parentKey,
    name,
    spec,
    { aliases = false } = {}
) {
    let expectedName = name;
    let requested = spec;
    if (aliases && spec?.startsWith('npm:')) {
        const alias = spec.slice(4);
        const at = alias.lastIndexOf('@');
        expectedName = at > 0 ? alias.slice(0, at) : alias;
        requested = at > 0 ? alias.slice(at + 1) : '*';
    }
    const range = semver.validRange(requested);
    let context = parentKey;
    const visited = new Set();
    while (true) {
        if (visited.has(context)) {
            fail(`cycle de contextes dans le lockfile depuis ${parentKey}`);
        }
        visited.add(context);
        const key = context ? `${context}/${name}` : name;
        const record = packages[key];
        if (record) {
            const identity = packageNameFromRecord(record);
            if (!identity || identity.name !== expectedName) {
                fail(`clé de paquet incohérente avec son record : ${key}`);
            }
            // Politique pré-version historique du résolveur partagé :
            // includePrerelease true. La qualification des pairs de l'espace
            // d'application en dépend (#262 ; test « respecte includePrerelease
            // pour une version dans la plage »). Elle est plus souple que Bun
            // (`Bun.semver.satisfies('1.1.0-beta.1', '^1.0.0')` rend false),
            // mais Bun ne produit pas un tel verrou : la différence est
            // documentée et testée, pas corrigée ici (lot SURCHARGES).
            if (
                range &&
                !semver.satisfies(identity.version, range, {
                    includePrerelease: true,
                })
            ) {
                throw new LockRangeError(key, identity.version, name, spec);
            }
            return key;
        }
        if (!context) return null;
        context = owningContext(packages, context);
    }
}

/**
 * État sémantique minimal d'une bibliothèque dans package.json + bun.lock.
 *
 * Contrairement à une empreinte des deux fichiers entiers, cet état reste
 * valable lorsqu'une bibliothèque indépendante est ajoutée. Il devient en
 * revanche périmé dès qu'une déclaration directe ou un record réellement
 * atteignable (dépendance, dépendance optionnelle présente ou peer requis)
 * change.
 */
export function dependencyClosureState(manifestRaw, lockRaw, track) {
    const manifest = parseWithoutDuplicateKeys(
        Buffer.from(manifestRaw).toString('utf8'),
        'package.json'
    );
    const lock = parseJsonc(Buffer.from(lockRaw).toString('utf8'), 'bun.lock');
    if (!lock.packages || typeof lock.packages !== 'object') {
        fail('table packages absente du lockfile');
    }
    if (
        !track ||
        !['default', 'tooling'].includes(track.catalog) ||
        !['dependencies', 'devDependencies'].includes(track.dependency_section)
    ) {
        fail('piste absente ou invalide pour calculer la fermeture');
    }
    const manifestCatalog =
        track.catalog === 'default'
            ? manifest.workspaces?.catalog
            : manifest.workspaces?.catalogs?.tooling;
    const lockCatalog =
        track.catalog === 'default' ? lock.catalog : lock.catalogs?.tooling;
    const lockWorkspace = lock.workspaces?.[''];
    if (!manifestCatalog || !lockCatalog || !lockWorkspace) {
        fail('catalog ou workspace racine absent');
    }

    const direct = {};
    const roots = [];
    for (const [name, version] of Object.entries(track.packages).sort()) {
        if (!semver.valid(version)) fail(`${name}: version directe non exacte`);
        for (const section of [
            'dependencies',
            'devDependencies',
            'peerDependencies',
            'optionalDependencies',
        ]) {
            const spec = manifest[section]?.[name];
            if (
                section === track.dependency_section
                    ? spec !== 'catalog:'
                    : spec !== undefined
            ) {
                fail(
                    `${name}: déclaration directe incompatible dans ${section}`
                );
            }
        }
        if (
            manifestCatalog[name] !== version ||
            lockCatalog[name] !== version ||
            lockWorkspace[track.dependency_section]?.[name] !== 'catalog:'
        ) {
            fail(`${name}: manifest/catalog/lockfile non concordants`);
        }
        const key = resolveLockKey(lock.packages, '', name, version);
        if (!key) fail(`paquet demandé absent du lockfile : ${name}`);
        direct[name] = { version, key };
        roots.push(key);
    }

    const reachable = new Set();
    const queue = [...roots];
    while (queue.length) {
        const key = queue.shift();
        if (reachable.has(key)) continue;
        const record = lock.packages[key];
        if (!record) fail(`record atteignable absent : ${key}`);
        reachable.add(key);
        for (const { name, spec, optional } of dependencyEdges(record)) {
            const child = resolveLockKey(lock.packages, key, name, spec);
            if (!child && !optional) {
                fail(`${key}: dépendance requise absente ${name}@${spec}`);
            }
            if (child) queue.push(child);
        }
    }
    const records = Object.fromEntries(
        [...reachable]
            .sort()
            .map((key) => [key, structuredClone(lock.packages[key])])
    );
    return {
        schema_version: '1.0.0',
        dependency_section: track.dependency_section,
        catalog: track.catalog,
        direct,
        records,
    };
}
