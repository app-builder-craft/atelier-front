// Impact de la preuve de durabilité : ce qu'elle lit vraiment, jamais une liste
// écrite à la main. Dans le doute, impact.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import {
    durabilityInputs,
    durabilityReasons,
} from './publication-ci-impact.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const concerned = (path) => durabilityReasons([path]).length > 0;

// Oracle indépendant : l'arbre syntaxique, pas le texte. Il suit les imports,
// les réexports, `import()` et `new URL('…', import.meta.url)`.
function syntaxClosure(entrypoints) {
    const pending = [...entrypoints];
    const visited = new Set();
    while (pending.length > 0) {
        const path = pending.pop();
        if (visited.has(path)) continue;
        visited.add(path);
        if (!path.endsWith('.mjs')) continue;
        const follow = (node) => {
            if (node && ts.isStringLiteral(node) && node.text.includes('/'))
                pending.push(posix.join(posix.dirname(path), node.text));
        };
        const visit = (node) => {
            const module = node.moduleSpecifier;
            if (module?.text?.startsWith('.')) follow(module);
            const url =
                ts.isNewExpression(node) && node.expression.getText() === 'URL';
            const dynamic =
                ts.isCallExpression(node) &&
                node.expression.kind === ts.SyntaxKind.ImportKeyword;
            if (url || dynamic) follow(node.arguments[0]);
            ts.forEachChild(node, visit);
        };
        visit(
            ts.createSourceFile(
                path,
                readFileSync(join(ROOT, path), 'utf8'),
                ts.ScriptTarget.Latest,
                true,
                ts.ScriptKind.JS
            )
        );
    }
    return [...visited].sort();
}

test('durabilité : toute la fermeture réelle de la preuve est concernée', () => {
    const engine = 'tools/generator-platform';
    const closure = syntaxClosure([
        `${engine}/check-publication-durability.mjs`,
        `${engine}/publication-durability.test.mjs`,
        `${engine}/generation-transaction.test.mjs`,
    ]);
    // Témoins : module importé, donnée lue par fs, processus enfant tué.
    for (const path of [
        `${engine}/core/generation-transaction.mjs`,
        `${engine}/contracts/publication-durability.contract.json`,
        `${engine}/test-support/crash-publication-child.mjs`,
    ])
        assert.ok(closure.includes(path), path);
    for (const path of closure) assert.ok(concerned(path), path);
});

test('durabilité : CI, calcul, versions, verrou et fichier de racine inconnu', () => {
    for (const path of [
        '.github/workflows/ci.yml',
        '.nvmrc',
        'bun.lock',
        'bunfig.toml',
        'inconnu.config',
        'package.json',
        'tools/library-ci-impact.mjs',
        'tools/publication-ci-impact.mjs',
    ])
        assert.ok(concerned(path), path);
});

test('durabilité : documentation, applications et moteur sans lien ne la concernent pas', () => {
    assert.deepEqual(
        durabilityReasons([
            'README.md',
            'apps/demo/src/main.ts',
            'docs/proprietaire/atelier.md',
            'tools/create-app.mjs',
            'tools/generator-platform/core/application-client.mjs',
        ]),
        []
    );
});

function fixture(t, files) {
    const root = mkdtempSync(join(tmpdir(), 'publication-ci-impact-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), content);
    }
    return root;
}
const script = (command) =>
    JSON.stringify({ scripts: { 'check:publication-durability': command } });

test('durabilité : un test ajouté au script est suivi, un module supprimé reste concerné', (t) => {
    const root = fixture(t, {
        'package.json': script(
            'node tools/a.mjs && node --test tools/new.test.mjs'
        ),
        'tools/a.mjs': "import './removed.mjs';\n",
        'tools/new.test.mjs':
            "import '../lib/b.mjs';\nreadFileSync(join(ROOT, 'data/c.json'));\n",
        'lib/b.mjs': "import '../tools/a.mjs';\n",
    });
    const inputs = durabilityInputs(root);
    for (const path of [
        'tools/a.mjs',
        'tools/new.test.mjs',
        'tools/removed.mjs',
        'lib/b.mjs',
        'data/c.json',
    ])
        assert.ok(inputs.has(path), path);
});

test('durabilité : preuve absente ou illisible : erreur, jamais « pas d’impact »', (t) => {
    for (const command of [
        '',
        'node --test',
        'node --test tools/*.test.mjs',
        'node --test tools/absent.test.mjs',
    ])
        assert.throws(
            () =>
                durabilityInputs(
                    fixture(t, { 'package.json': script(command) })
                ),
            /check:publication-durability/,
            command
        );
});

test('durabilité : base invalide : code non nul et aucune sortie', () => {
    for (const args of [[], ['--base'], ['--base', 'absente']]) {
        const run = spawnSync(
            process.execPath,
            [join(ROOT, 'tools/publication-ci-impact.mjs'), ...args],
            { cwd: ROOT, encoding: 'utf8' }
        );
        assert.notEqual(run.status, 0, args.join(' '));
        assert.equal(run.stdout, '');
    }
});
