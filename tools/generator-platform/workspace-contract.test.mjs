// Lot 2, étape D, commit 14 (conception v3 V3.6 point 2) : contrat d'ESPACE
// du produit, garde-fou permanent. Oracles :
// - l'espace rendu par le générateur COURANT, pour chaque jeu de profils, a
//   EXACTEMENT les empreintes enregistrées dans le dépôt
//   (`workspace-contract.json`, écrit par `workspace-contract.mjs --write
//   --lot <lot>`) ; un écart nomme ses fichiers et le lot de l'empreinte ;
// - le rendu jugé est celui d'`update-app` (`renderWorkspaceFiles`) : un
//   fichier d'espace qu'`update-app` refuserait (`UPDATE_REQUIRES_WORKSPACE_
//   CHANGE`) est vu ici ;
// - la comparaison nomme un fichier ajouté, retiré ou changé ; l'écriture
//   exige un nom de lot ;
// - décision « 2 B » du propriétaire (correction 8 de l'étape D) : une
//   montée de version seule est une INFORMATION (rc 0) ; un paquet ajouté,
//   retiré ou déplacé, une surcharge ajoutée, un script ou un autre champ
//   changé, une autre forme du fichier restent des ÉCARTS (rc 1).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { renderWorkspaceFiles } from './core/application-update.mjs';
import {
    PROFILE_SETS,
    contractDrift,
    contractReport,
    readRecordedContract,
    renderWorkspaceContract,
    renderWorkspaceRecord,
    VERSION_TABLES,
    versionChanges,
    workspaceStructure,
    workspaceVersions,
    writeContract,
} from './workspace-contract.mjs';

const SETS = PROFILE_SETS.map((profiles) => profiles.join('+'));
const renderedJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

// Validation de l'étape D (V-1) : empreinte d'un fichier rendu refaite SANS
// le module, sur son contenu ENTIER (`node:crypto`). Seul le `package.json`
// rendu est réduit à sa structure (décision « 2 B ») : le masque des valeurs
// de version est refait ici, à partir de la seule liste des tables.
function wholeFingerprint(path, content) {
    let whole = content;
    if (path === 'package.json') {
        const value = JSON.parse(content);
        assert.equal(renderedJson(value), content, 'package.json hors rendu');
        const masked = { ...value };
        for (const table of VERSION_TABLES.filter(
            (name) => typeof value[name] === 'object' && value[name] !== null
        ))
            masked[table] = Object.fromEntries(
                Object.entries(value[table]).map(([name, version]) => [
                    name,
                    typeof version === 'string' ? '<version>' : version,
                ])
            );
        whole = renderedJson(masked);
    }
    return createHash('sha256').update(whole).digest('hex');
}

test("contrat d'espace : le rendu courant a les empreintes enregistrées, avec son lot", async (t) => {
    const recorded = await readRecordedContract();
    assert.equal(typeof recorded.lot, 'string');
    assert.ok(recorded.lot.trim().length > 0, "contrat d'espace sans lot");
    assert.deepEqual(Object.keys(recorded.profiles), SETS);
    assert.deepEqual(Object.keys(recorded.versions), SETS);
    const report = contractReport(recorded, await renderWorkspaceRecord());
    // Montées de version depuis l'empreinte : information seulement.
    for (const line of report.information)
        t.diagnostic(`INFORMATION version ${line}`);
    assert.deepEqual(
        report.drift,
        [],
        `espace changé depuis le lot « ${recorded.lot} » : réécrire l'empreinte par « node tools/generator-platform/workspace-contract.mjs --write --lot <lot> » dans le commit qui le change`
    );
    assert.equal(report.rc, 0);
});

test("contrat d'espace : le rendu jugé est celui d'update-app ; un fichier d'espace changé est vu", async () => {
    const recorded = await readRecordedContract();
    // Rendu d'update-app, un fichier d'espace changé (comme le ferait un
    // nouveau paquet de coque) : l'écart nomme le fichier, dans chaque jeu.
    const changed = await renderWorkspaceContract(async (workspace) => {
        const files = await renderWorkspaceFiles(workspace);
        return {
            ...files,
            'package.json': files['package.json'].replace('{', '{ '),
        };
    });
    assert.deepEqual(
        contractDrift(recorded.profiles, changed),
        PROFILE_SETS.map(
            (profiles) => `${profiles.join('+')} changé package.json`
        ).sort(),
        "contrat d'espace : fichier changé non vu"
    );
    // Revue B de l'étape D (B-7) : CHAQUE fichier rendu par update-app est
    // couvert. L'attendu se tire du VRAI rendu (`renderWorkspaceFiles`), pas
    // de l'empreinte enregistrée ni d'une liste : chaque fichier est changé à
    // son tour, à son PREMIER caractère, puis à son DERNIER (une empreinte
    // qui ne lirait que le début ou que la fin du fichier manquerait l'un des
    // deux), et l'écart doit le nommer, dans chaque jeu qui le rend. Un
    // contrat qui écarterait un fichier (empreinte réécrite par `--write
    // --lot`) rougit ici.
    const rendered = {};
    await renderWorkspaceContract(async (workspace) => {
        const files = await renderWorkspaceFiles(workspace);
        rendered[workspace.profiles.join('+')] = files;
        return files;
    });
    const paths = [
        ...new Set(Object.values(rendered).flatMap(Object.keys)),
    ].sort();
    assert.ok(paths.length > 0, "contrat d'espace : rendu vide");
    // Validation de l'étape D (V-1) : changer le premier et le dernier
    // caractère ne voit pas une empreinte qui ne lirait que le début ET la
    // fin (survivant mesuré). L'empreinte ENREGISTRÉE de chaque fichier rendu,
    // dans chaque jeu, doit donc être le sha256 de son contenu ENTIER, refait
    // ici sans le module.
    for (const [set, files] of Object.entries(rendered))
        for (const [path, content] of Object.entries(files))
            assert.equal(
                recorded.profiles[set]?.[path],
                wholeFingerprint(path, content),
                `contrat d'espace : empreinte qui n'est pas celle du contenu entier (${set} ${path})`
            );
    // Un caractère toujours différent de celui qu'il remplace.
    const other = (character) => (character === '#' ? '@' : '#');
    const changes = [
        (text) => `${other(text[0])}${text.slice(1)}`,
        (text) => `${text.slice(0, -1)}${other(text.at(-1))}`,
    ];
    for (const path of paths)
        for (const change of changes) {
            const drift = contractDrift(
                recorded.profiles,
                await renderWorkspaceContract(async (workspace) => {
                    const files = rendered[workspace.profiles.join('+')];
                    return Object.hasOwn(files, path)
                        ? { ...files, [path]: change(files[path]) }
                        : files;
                })
            );
            assert.deepEqual(
                drift,
                Object.entries(rendered)
                    .filter(([, files]) => Object.hasOwn(files, path))
                    .map(([set]) => `${set} changé ${path}`)
                    .sort(),
                `contrat d'espace : fichier rendu hors contrat (${path})`
            );
        }
});

// Décision « 2 B » du propriétaire : le `package.json` RENDU (rendu
// d'update-app) est changé par `change`, à la forme du rendu ou à `form` ; la
// base est le rendu courant, pour que l'empreinte enregistrée (montées déjà
// admises comprises) n'y entre pas.
test("contrat d'espace : montée de version = information ; paquet ajouté, retiré ou déplacé, surcharge ajoutée, script, autre champ ou autre forme = écart", async () => {
    // `package.json` RENDU de chaque jeu : la surcharge choisie et les
    // versions attendues en sont tirées, jamais des tables du contrat.
    const rendered = {};
    const current = await renderWorkspaceRecord(async (workspace) => {
        const files = await renderWorkspaceFiles(workspace);
        rendered[workspace.profiles.join('+')] = JSON.parse(
            files['package.json']
        );
        return files;
    });
    const base = { lot: 'rendu courant', ...current };
    const withPackage = (change, form = renderedJson) =>
        renderWorkspaceRecord(async (workspace) => {
            const files = await renderWorkspaceFiles(workspace);
            const value = JSON.parse(files['package.json']);
            change(value);
            return { ...files, 'package.json': form(value) };
        });
    // Une surcharge rendue dans chaque jeu.
    const override = Object.keys(rendered[SETS[0]].overrides).find((name) =>
        SETS.every((set) => Object.hasOwn(rendered[set].overrides, name))
    );
    assert.ok(override, 'aucune surcharge commune aux trois jeux');
    const bumped = contractReport(
        base,
        await withPackage((value) => {
            value.dependencies.tslib = '99.0.0';
            value.devDependencies.typescript = '99.0.0';
            value.overrides[override] = '^99.0.0';
        })
    );
    assert.deepEqual(bumped.drift, [], 'montée de version : écart');
    assert.equal(bumped.rc, 0, 'montée de version : rc non nul');
    assert.deepEqual(
        bumped.information,
        [...SETS].sort().flatMap((set) => {
            const { dependencies, devDependencies, overrides } = rendered[set];
            return [
                `${set} dependencies tslib : ${dependencies.tslib} → 99.0.0`,
                `${set} devDependencies typescript : ${devDependencies.typescript} → 99.0.0`,
                `${set} overrides ${override} : ${overrides[override]} → ^99.0.0`,
            ];
        }),
        'montée de version : information absente'
    );
    assert.match(
        bumped.text,
        /^INFORMATION version angular-pwa devDependencies typescript : .* → 99\.0\.0$/m
    );
    for (const [label, change, form] of [
        ['paquet retiré', (value) => delete value.devDependencies.typescript],
        [
            'paquet ajouté',
            (value) => (value.devDependencies['paquet-ajoute'] = '1.0.0'),
        ],
        [
            'paquet déplacé de table',
            (value) => {
                value.dependencies.typescript =
                    value.devDependencies.typescript;
                delete value.devDependencies.typescript;
            },
        ],
        [
            'surcharge ajoutée',
            (value) => (value.overrides['paquet-surcharge'] = '^1.0.0'),
        ],
        ['script changé', (value) => (value.scripts.lint += ' --fix')],
        [
            'autre champ packageManager',
            (value) => (value.packageManager += '-autre'),
        ],
        ['autre champ engines', (value) => (value.engines.node = '>=99.0.0')],
        ['autre champ name', (value) => (value.name += '-autre')],
        ['autre champ workspaces', (value) => value.workspaces.push('libs/*')],
        [
            'autre forme du fichier',
            (value) => value,
            (value) => `${JSON.stringify(value, null, 4)}\n`,
        ],
    ]) {
        const report = contractReport(base, await withPackage(change, form));
        assert.deepEqual(
            report.drift,
            SETS.map((set) => `${set} changé package.json`).sort(),
            `${label} : écart non vu`
        );
        assert.equal(report.rc, 1, `${label} : rc nul`);
    }
});

test("contrat d'espace : seules les valeurs texte des tables de versions d'un package.json rendu sont masquées", () => {
    const pkg = {
        name: 'p',
        scripts: { build: 'x' },
        dependencies: { a: '1.0.0' },
        devDependencies: { b: '2.0.0' },
        overrides: { c: '^3.0.0', d: { e: '1.0.0' } },
        engines: { node: '>=1' },
    };
    assert.deepEqual(
        JSON.parse(workspaceStructure('package.json', renderedJson(pkg))),
        {
            ...pkg,
            dependencies: { a: '<version>' },
            devDependencies: { b: '<version>' },
            overrides: { c: '<version>', d: { e: '1.0.0' } },
        },
        'masque des versions'
    );
    // Autre forme, autre fichier, texte non JSON : jugés tels quels.
    for (const [path, content] of [
        ['package.json', JSON.stringify(pkg)],
        ['README.md', renderedJson(pkg)],
        ['package.json', `#${renderedJson(pkg)}#`],
    ])
        assert.equal(workspaceStructure(path, content), content, path);
    assert.deepEqual(workspaceVersions('package.json', renderedJson(pkg)), {
        dependencies: { a: '1.0.0' },
        devDependencies: { b: '2.0.0' },
        overrides: { c: '^3.0.0' },
    });
    assert.deepEqual(
        versionChanges(
            { s: { dependencies: { a: '1.0.0', x: '1.0.0' } } },
            { s: { dependencies: { a: '1.1.0', y: '2.0.0' } } }
        ),
        ['s dependencies a : 1.0.0 → 1.1.0'],
        'information : seule une version changée d’un paquet présent des deux côtés'
    );
});

test("contrat d'espace : fichier ajouté, retiré ou changé nommé ; jeu de profils retiré nommé", () => {
    const before = {
        a: { 'nx.json': '1', 'package.json': '2' },
        b: { 'nx.json': '1' },
    };
    assert.deepEqual(contractDrift(before, structuredClone(before)), []);
    assert.deepEqual(
        contractDrift(before, {
            a: { 'nx.json': '1', 'package.json': '3', 'x.json': '4' },
        }),
        ['a changé package.json', 'a ajouté x.json', 'b retiré nx.json'],
        "contrat d'espace : écart mal nommé"
    );
});

test("contrat d'espace : l'écriture exige un nom de lot et l'enregistre", async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'workspace-contract-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const file = join(root, 'contract.json');
    const render = async () => ({ 'nx.json': '{}\n' });
    for (const lot of [undefined, '', '   '])
        await assert.rejects(
            () => writeContract(lot, file, render),
            /--lot <nom du lot> requis/
        );
    await writeContract('  lot 9  ', file, render);
    const written = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(written.lot, 'lot 9');
    assert.deepEqual(Object.keys(written.profiles), [
        'angular-pwa',
        'react-spa',
        'angular-pwa+react-spa',
    ]);
    assert.deepEqual(Object.keys(written.versions), SETS);
});
