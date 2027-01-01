import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import {
    lstatSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { join, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import semver from 'semver';

import { assertProductLicenses } from '../../check-licenses.mjs';
import {
    parseJsonc,
    parseWithoutDuplicateKeys,
} from '../../check-library-setup-deps.mjs';

export const applicationFiles = ['application.scss', '.postcssrc.json'];
export const groups = ['dependencies', 'devDependencies'];

export function basePackage(pkg, manifest) {
    return {
        ...pkg,
        ...Object.fromEntries(
            groups.map((group) => [
                group,
                Object.fromEntries(
                    Object.entries(pkg[group] ?? {})
                        .filter(([name]) =>
                            Object.hasOwn(manifest.packages, name)
                        )
                        .sort(([a], [b]) => a.localeCompare(b))
                ),
            ])
        ),
    };
}

export function checkDependencies(root, manifest) {
    const pkg = parseWithoutDuplicateKeys(
        readFileSync(join(root, 'package.json'), 'utf8'),
        'package.json'
    );
    const lock = parseJsonc(
        readFileSync(join(root, 'bun.lock'), 'utf8'),
        'bun.lock'
    );
    const extra = new Set();
    for (const [name, { version, group, integrity }] of Object.entries(
        manifest.packages
    )) {
        if (
            pkg[group]?.[name] !== version ||
            lock.workspaces?.['']?.[group]?.[name] !== version ||
            lock.packages?.[name]?.[0] !== name + '@' + version ||
            lock.packages[name].at(-1) !== integrity
        )
            throw new Error(
                `${name} : l’atelier exige ${version} dans ${group} et bun.lock`
            );
    }
    for (const group of groups) {
        const locked = lock.workspaces?.['']?.[group] ?? {};
        for (const name of Object.keys({ ...locked, ...pkg[group] }))
            if (locked[name] !== pkg[group]?.[name])
                throw new Error(
                    `${name} : actualisez bun.lock avec bun install --ignore-scripts`
                );
        for (const [name, version] of Object.entries(pkg[group] ?? {})) {
            if (
                semver.valid(version) !== version ||
                lock.packages?.[name]?.[0] !== name + '@' + version
            )
                throw new Error(
                    `${name} : version exacte et verrouillée exigée (bun add --exact --ignore-scripts)`
                );
            if (!Object.hasOwn(manifest.packages, name)) extra.add(name);
        }
    }
    const base = JSON.stringify(basePackage(pkg, manifest), null, 2) + '\n';
    const hash = createHash('sha256').update(base).digest('hex');
    if (
        manifest.files.find(({ path }) => path === 'package.json')?.sha256 !==
        hash
    )
        throw new Error(
            'package.json : seuls des paquets exacts peuvent être ajoutés'
        );
    if (
        lock.lockfileVersion !== 1 ||
        // Bun fait évoluer ce numéro : l’exiger fixe bloquerait les mises à jour.
        !Number.isInteger(lock.configVersion) ||
        Object.keys(lock).some(
            (key) =>
                ![
                    'lockfileVersion',
                    'configVersion',
                    'workspaces',
                    'overrides',
                    'packages',
                ].includes(key)
        ) ||
        !isDeepStrictEqual(lock.overrides ?? {}, manifest.overrides) ||
        Object.keys(lock.workspaces).join() !== '' ||
        lock.workspaces[''].name !== pkg.name
    )
        throw new Error('bun.lock : configuration de résolution modifiée');
    for (const [name, entry] of Object.entries(lock.packages)) {
        if (entry[1] !== '' || !/^sha512-[A-Za-z0-9+/]+=*$/.test(entry.at(-1)))
            throw new Error(
                `${name} : registre npm et intégrité SHA-512 exigés`
            );
    }
    return { pkg, lock, extra };
}

export const openDependencies = (manifest) =>
    manifest.files.some(({ path }) => path === applicationFiles[0]);

export function checkWorkspaceFiles(root, manifest) {
    for (const { path, sha256 } of manifest.files) {
        const file = join(root, path);
        if (applicationFiles.includes(path)) {
            if (!lstatSync(file).isFile())
                throw new Error(path + ' : fichier régulier requis');
        } else if (
            !['package.json', 'bun.lock'].includes(path) &&
            createHash('sha256').update(readFileSync(file)).digest('hex') !==
                sha256
        ) {
            throw new Error('Configuration modifiée : ' + path);
        }
    }
}

export function checkLocalDependencies(root, manifest) {
    const { pkg, lock, extra } = checkDependencies(root, manifest);
    const bundled = new Set();
    for (const [name, version] of Object.entries({
        ...pkg.dependencies,
        ...pkg.devDependencies,
    })) {
        const path = join(root, 'node_modules', name, 'package.json');
        try {
            if (
                !realpathSync(path).startsWith(
                    join(realpathSync(root), 'node_modules') + sep
                ) ||
                JSON.parse(readFileSync(path)).version !== version
            )
                throw new Error();
        } catch {
            throw new Error(
                `${name} : installez la version verrouillée ${version}`
            );
        }
    }
    if (extra.size)
        assertProductLicenses(root, {
            roots: extra,
            allVariants: process.env.CHECK_LIBRARY_VARIANTS === '1',
            inspect({ identity, manifest, locked }) {
                const script = ['preinstall', 'install', 'postinstall'].find(
                    (name) => Object.hasOwn(manifest.scripts ?? {}, name)
                );
                if (script)
                    throw new Error(
                        identity + ' : script d’installation ' + script
                    );
                if (locked.some(({ metadata }) => metadata.hasInstallScript))
                    throw new Error(
                        identity +
                            ' : script d’installation déclaré dans bun.lock'
                    );
                if (!locked.length) bundled.add(identity);
            },
        });
    return { lock, bundled };
}

export function auditDependencies(root, manifest) {
    const { lock, bundled } = checkLocalDependencies(root, manifest);
    const audit = (cwd) =>
        execFileSync('bun', ['audit', '--audit-level=high'], {
            cwd,
            stdio: 'inherit',
            timeout: 120000,
        });
    if (!bundled.size) return audit(root);
    const temp = mkdtempSync(join(tmpdir(), 'audit-web-'));
    try {
        // Bun audite les identités du verrou. Compléter une copie jetable
        // pour les paquets présents dans une archive et omis du verrou Bun.
        let index = 0;
        for (const identity of bundled)
            lock.packages[
                `audit-bundle-${index++}/${identity.slice(0, identity.lastIndexOf('@'))}`
            ] = [identity, '', {}, 'sha512-YQ=='];
        writeFileSync(
            join(temp, 'package.json'),
            JSON.stringify(lock.workspaces[''])
        );
        writeFileSync(join(temp, 'bun.lock'), JSON.stringify(lock));
        audit(temp);
    } finally {
        rmSync(temp, { recursive: true, force: true });
    }
}
