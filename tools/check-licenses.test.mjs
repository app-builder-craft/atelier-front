import assert from 'node:assert/strict';
import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    writeFileSync,
    rmSync,
    symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { checkLicenses } from './check-licenses.mjs';
import { inventoryLicenses } from './license-lock-inventory.mjs';
import { evaluateLicense } from './spdx-expression.mjs';

const permitted = new Set(['MIT', 'BSD-3-Clause', 'Apache-2.0']);

function write(root, path, value) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
}

function fixture(t, { manifest, rootEdges, packages, installed = {} } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'license-lock-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    write(root, 'package.json', {
        name: 'fixture',
        private: true,
        ...manifest,
    });
    write(root, 'bun.lock', {
        workspaces: { '': { name: 'fixture', ...rootEdges } },
        packages: packages ?? {},
    });
    for (const [name, data] of Object.entries(installed)) {
        write(root, `node_modules/${name}/package.json`, {
            name: name.split('/node_modules/').at(-1),
            version: '1.0.0',
            license: 'MIT',
            ...data,
        });
    }
    return root;
}

test('SPDX reconnaît la priorité de AND sur OR, les parenthèses et la casse des identifiants', () => {
    assert.equal(
        evaluateLicense('GPL-3.0-only AND MIT OR apache-2.0', permitted),
        true
    );
    assert.equal(
        evaluateLicense('GPL-3.0-only AND (MIT OR Apache-2.0)', permitted),
        false
    );
    assert.equal(evaluateLicense('(BSD-3-Clause AND MIT)', permitted), true);
    assert.equal(evaluateLicense('MIT OR GPL-3.0-only', permitted), true);
    assert.equal(evaluateLicense('(MIT AND Zlib)', permitted), false);
    assert.equal(evaluateLicense('MIT WITH LLVM-exception', permitted), false);
    assert.equal(evaluateLicense('MIT+', permitted), false);
});

test('mutants SPDX : licence manquante ou branche invalide, même si MIT suffit en OR', () => {
    for (const license of [
        undefined,
        { type: 'MIT' },
        '',
        'MIT OR made-up',
        'MIT OR (Apache-2.0',
        'MIT AND',
        'MIT, Apache-2.0',
        'MIT +',
        'MIT WITH Undefined-exception',
        'MIT OR LicenseRef-Custom',
    ]) {
        assert.throws(
            () => evaluateLicense(license, permitted),
            undefined,
            String(license)
        );
    }
});

test('le verrou distingue transitives, pairs, optionnelles et développement', (t) => {
    const root = fixture(t, {
        rootEdges: {
            dependencies: { app: '^1' },
            devDependencies: { dev: '^1' },
        },
        packages: {
            app: [
                'app@1.0.0',
                '',
                {
                    dependencies: { 'sub-package': '^1' },
                    peerDependencies: { peer: '^1', absent: '^1' },
                    optionalPeers: ['absent'],
                },
            ],
            'sub-package': ['sub-package@1.0.0', '', {}],
            peer: ['peer@1.0.0', '', {}],
            dev: ['dev@1.0.0', '', { optionalDependencies: { other: '^1' } }],
        },
        installed: { app: {}, 'sub-package': {}, peer: {}, dev: {} },
    });
    assert.deepEqual(
        [...inventoryLicenses(root).keys()],
        ['app@1.0.0', 'peer@1.0.0', 'sub-package@1.0.0']
    );
    assert.deepEqual(
        [...inventoryLicenses(root, { includeDev: true }).keys()],
        ['app@1.0.0', 'dev@1.0.0', 'peer@1.0.0', 'sub-package@1.0.0']
    );
});

const binding = '@fixture/binding';
const fallback = `.bun/node_modules/${binding}`;
const local = `.bun/driver-new/node_modules/${binding}`;

function linuxFixture(
    t,
    {
        installed = {},
        required = false,
        spec = '1.2.19',
        metadata = { libc: 'musl' },
        extra = {},
    } = {}
) {
    const root = fixture(t, {
        rootEdges: {
            dependencies: {
                'driver-old': 'npm:driver@1.2.15',
                'driver-new': 'npm:driver@1.2.19',
            },
        },
        packages: {
            'driver-old': [
                'driver-old@npm:driver@1.2.15',
                '',
                { optionalDependencies: { [binding]: '1.2.15' } },
            ],
            'driver-new': [
                'driver-new@npm:driver@1.2.19',
                '',
                {
                    [required ? 'dependencies' : 'optionalDependencies']: {
                        [binding]: spec,
                    },
                },
            ],
            [binding]: [`${binding}@1.2.15`, '', { os: 'linux', cpu: 'x64' }],
            [`driver-new/${binding}`]: [
                `${binding}@1.2.19`,
                '',
                { os: 'linux', cpu: 'x64', ...metadata },
            ],
            ...extra,
        },
        installed: {
            '.bun/driver-old/node_modules/driver': { version: '1.2.15' },
            '.bun/driver-new/node_modules/driver': { version: '1.2.19' },
            [fallback]: { version: '1.2.15' },
            ...installed,
        },
    });
    for (const alias of ['driver-old', 'driver-new']) {
        symlinkSync(
            `.bun/${alias}/node_modules/driver`,
            join(root, 'node_modules', alias),
            'dir'
        );
    }
    return root;
}

function mockLinux(t, getReport) {
    const original = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { ...original, value: 'linux' });
    t.after(() => Object.defineProperty(process, 'platform', original));
    t.mock.method(process.report, 'getReport', getReport);
}

const glibc = { header: { glibcVersionRuntime: '2.39' }, sharedObjects: [] };

test('Linux glibc ignore le repli sur une option musl exclue et inventorie son paquet depuis son autre parent', (t) => {
    mockLinux(t, () => glibc);
    const root = linuxFixture(t);
    assert.deepEqual(
        [...inventoryLicenses(root).keys()],
        [`${binding}@1.2.15`, 'driver@1.2.15', 'driver@1.2.19']
    );
    write(root, `node_modules/${fallback}/package.json`, {
        name: binding,
        version: '1.2.15',
        license: 'GPL-3.0-only',
    });
    assert.deepEqual(checkLicenses(root, permitted).failures, [
        `${binding}@1.2.15 — GPL-3.0-only (production)`,
    ]);
});

test('une option musl applicable ou une libc indéterminée ne masque pas un repli incompatible', (t) => {
    let report = { header: {}, sharedObjects: ['/lib/ld-musl-x86_64.so.1'] };
    mockLinux(t, () => report);
    const root = linuxFixture(t);
    assert.throws(
        () => inventoryLicenses(root),
        /résolution locale incompatible/
    );
    report = { header: {}, sharedObjects: [] };
    assert.throws(
        () => inventoryLicenses(root),
        /résolution locale incompatible/
    );
    report = { header: {}, sharedObjects: ['/lib/ld-musl-x86_64.so.1'] };
    const gnu = linuxFixture(t, { metadata: { libc: 'glibc' } });
    assert.equal(inventoryLicenses(gnu).has(`${binding}@1.2.15`), true);
});

test('une contrainte libc absente ou ambiguë et un paquet obligatoire conservent le refus', (t) => {
    mockLinux(t, () => glibc);
    for (const options of [
        { metadata: {} },
        {
            extra: {
                [`other/${binding}`]: [
                    `${binding}@1.2.19`,
                    '',
                    { os: 'linux', cpu: 'x64' },
                ],
            },
        },
        { required: true },
        { spec: '^1.2.19' },
        { installed: { [fallback]: { version: '1.2.16' } } },
        { installed: { [fallback]: { name: '@fixture/autre' } } },
    ]) {
        assert.throws(
            () => inventoryLicenses(linuxFixture(t, options)),
            /résolution locale incompatible/
        );
    }
});

test('une liaison locale présente est toujours validée et sa licence contrôlée', (t) => {
    mockLinux(t, () => glibc);
    const wrong = linuxFixture(t, {
        installed: { [local]: { version: '1.2.15' } },
    });
    assert.throws(
        () => inventoryLicenses(wrong),
        /résolution locale incompatible/
    );
    const present = linuxFixture(t, {
        installed: { [local]: { version: '1.2.19', license: 'GPL-3.0-only' } },
    });
    assert.deepEqual(checkLicenses(present, permitted).failures, [
        `${binding}@1.2.19 — GPL-3.0-only (production)`,
    ]);
});

test('mutant : inventaire vide', (t) => {
    assert.throws(
        () => inventoryLicenses(fixture(t)),
        /inventaire de licences vide/
    );
});

test('mutant : transitive requise manquante dans l’installation', (t) => {
    const root = fixture(t, {
        rootEdges: { dependencies: { app: '^1' } },
        packages: {
            app: ['app@1.0.0', '', { dependencies: { 'sub-package': '^1' } }],
        },
        installed: { app: {} },
    });
    assert.throws(
        () => inventoryLicenses(root),
        /dépendance locale absente : sub-package/
    );
});

test('mutant : version installée compatible mais absente du verrou', (t) => {
    const root = fixture(t, {
        rootEdges: { dependencies: { app: '^1' } },
        packages: { app: ['app@1.0.0', '', {}] },
        installed: { app: { version: '1.1.0' } },
    });
    assert.throws(
        () => inventoryLicenses(root),
        /paquet installé absent de bun.lock : app@1.1.0/
    );
});

test('les paquets embarqués sont lus sous le répertoire du parent verrouillé', (t) => {
    const root = fixture(t, {
        rootEdges: { dependencies: { app: '^1' } },
        packages: {
            app: ['app@1.0.0', '', { dependencies: { first: '^1' } }],
        },
        installed: {
            app: { bundledDependencies: ['first', 'second'] },
            'app/node_modules/first': { dependencies: { second: '^1' } },
            'app/node_modules/second': {},
        },
    });
    assert.deepEqual(
        [...inventoryLicenses(root).keys()],
        ['app@1.0.0', 'first@1.0.0', 'second@1.0.0']
    );
    write(root, 'node_modules/app/package.json', {
        name: 'app',
        version: '1.0.0',
        license: 'MIT',
    });
    assert.throws(
        () => inventoryLicenses(root),
        /paquet installé absent de bun.lock : first/
    );
});

test('le retrait d’une licence approuvée rétablit le refus', (t) => {
    const root = fixture(t, {
        rootEdges: { dependencies: { data: '^1' } },
        packages: { data: ['data@1.0.0', '', {}] },
        installed: { data: { license: 'CC-BY-4.0' } },
    });
    assert.deepEqual(checkLicenses(root).failures, []);
    assert.match(
        checkLicenses(root, new Set(['MIT'])).failures.join(),
        /CC-BY-4.0.*production/
    );
});

test('les binaires Lightning CSS dérivent du parent verrouillé ; le même outil en production est refusé', (t) => {
    const optionalDependencies = { 'lightningcss-platform-fixture': '1.0.0' };
    const packages = {
        app: ['app@1.0.0', '', {}],
        lightningcss: ['lightningcss@1.0.0', '', { optionalDependencies }],
        'lightningcss-platform-fixture': [
            'lightningcss-platform-fixture@1.0.0',
            '',
            {},
        ],
    };
    const root = fixture(t, {
        rootEdges: {
            dependencies: { app: '^1' },
            devDependencies: { lightningcss: '^1' },
        },
        packages,
        installed: {
            app: {},
            lightningcss: { license: 'MPL-2.0', optionalDependencies },
            'lightningcss-platform-fixture': { license: 'MPL-2.0' },
        },
    });
    assert.deepEqual(checkLicenses(root).failures, []);
    write(root, 'bun.lock', {
        workspaces: {
            '': {
                name: 'fixture',
                dependencies: { app: '^1', lightningcss: '^1' },
            },
        },
        packages,
    });
    const failures = checkLicenses(root).failures;
    for (const name of [
        'lightningcss@1.0.0',
        'lightningcss-platform-fixture@1.0.0',
    ]) {
        assert.ok(
            failures.some(
                (failure) =>
                    failure.startsWith(name) && failure.includes('production')
            )
        );
    }
    write(root, 'node_modules/lightningcss/package.json', {
        name: 'lightningcss',
        version: '1.0.0',
        license: 'MPL-2.0',
        optionalDependencies: {},
    });
    assert.throws(
        () => checkLicenses(root),
        /binaires optionnels différents du verrou/
    );
});

test('la métadonnée MIT d’union est liée à la version, l’archive et le fichier LICENSE exacts', (t) => {
    const integrity =
        'sha512-N6uOhuW6zO95P3Mel2I2zMsbsanvvtgn6jVqJv4vbVcz/JN0OkL9suomjQGmWtxJQXOCqUJvquc1sMeNz/IwlA==';
    const rootEdges = {
        dependencies: { app: '^1' },
        devDependencies: { union: '^0.5.0' },
    };
    const packages = {
        app: ['app@1.0.0', '', {}],
        union: ['union@0.5.0', '', {}, integrity],
    };
    const root = fixture(t, {
        rootEdges,
        packages,
        installed: { app: {}, union: { version: '0.5.0', license: undefined } },
    });
    const file = join(root, 'node_modules/union/LICENSE');
    writeFileSync(
        file,
        readFileSync(new URL('./fixtures/union-0.5.0.LICENSE', import.meta.url))
    );
    assert.deepEqual(checkLicenses(root).failures, []);
    const replaceRecord = (record) =>
        write(root, 'bun.lock', {
            workspaces: { '': { name: 'fixture', ...rootEdges } },
            packages: { ...packages, union: record },
        });
    replaceRecord(['union@0.5.0', '', {}, 'sha512-other']);
    assert.throws(() => checkLicenses(root), /intégrité de l’archive/);
    replaceRecord(packages.union);
    writeFileSync(file, 'fichier modifié');
    assert.throws(() => checkLicenses(root), /empreinte du fichier LICENSE/);
    replaceRecord(['union@0.5.1', '', {}, integrity]);
    write(root, 'node_modules/union/package.json', {
        name: 'union',
        version: '0.5.1',
    });
    assert.match(
        checkLicenses(root).failures.join(),
        /union@0.5.1.*champ license absent/
    );
});

function argparseFixture(
    t,
    {
        name = 'argparse',
        version = '3.0.5',
        license = 'PSF-2.0',
        production = false,
        integrity = 'sha512-U1dXhyJkpza1NJXMyVfCTWtELao3TFxb8BW060AdsHFNCOtfRxPCCB9vQTthvAJJv7WdSX1wFBc6r4/y/zeiyw==',
        duplicate = false,
    } = {}
) {
    const record = [name + '@' + version, '', {}, integrity];
    const dependencies = { [name]: version };
    return fixture(t, {
        rootEdges: {
            devDependencies: { parser: '1.0.0' },
            dependencies: { app: '1.0.0', ...(production ? dependencies : {}) },
        },
        packages: {
            app: ['app@1.0.0', '', {}],
            parser: ['parser@1.0.0', '', { dependencies }],
            [name]: record,
            ...(duplicate
                ? { ['parser/' + name]: [record[0], '', {}, 'sha512-other'] }
                : {}),
        },
        installed: {
            app: {},
            parser: { dependencies },
            [name]: { version, license },
        },
    });
}

test('argparse 3.0.5 sous PSF-2.0 reste réservé au développement', (t) => {
    const result = checkLicenses(argparseFixture(t));
    assert.deepEqual(result.failures, []);
    assert.equal(result.full.get('argparse@3.0.5'), 'PSF-2.0');
    assert.equal(result.production.has('argparse@3.0.5'), false);
    const prod = checkLicenses(argparseFixture(t, { production: true }));
    assert.equal(prod.production.has('argparse@3.0.5'), true);
    assert.equal(prod.failures.length, 1);
    assert.match(prod.failures[0], /^argparse@3\.0\.5 .*production/);
});

test('PSF-2.0 ne bénéficie pas de dérogation générale', (t) => {
    for (const options of [{ version: '3.0.6' }, { name: 'autre' }]) {
        const { failures } = checkLicenses(argparseFixture(t, options));
        assert.equal(failures.length, 1);
        assert.match(failures[0], /PSF-2\.0/);
    }
});

test('argparse 3.0.5 refuse une autre licence et toute archive divergente', (t) => {
    assert.throws(
        () => checkLicenses(argparseFixture(t, { license: 'MIT' })),
        /argparse@3\.0\.5.*licence/
    );
    for (const options of [
        { integrity: 'sha512-other' },
        { integrity: null },
        { duplicate: true },
    ]) {
        assert.throws(
            () => checkLicenses(argparseFixture(t, options)),
            /argparse@3\.0\.5.*archive/
        );
    }
});
