import { repositoryRoot } from './validate-ir.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validDocument } from './fixtures/openapi-test-document.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
    checkJsonDepth,
    readBoundedDocument,
    consumeInput,
} from './core/input-limits.mjs';
import {
    resolveInputBudget,
    withInputBudget,
} from './core/input-budget-options.mjs';
import { toolEnv } from './core/atelier-signature.mjs';
import { parseStructuredSource } from './core/source-document.mjs';
import { parseContractGraph } from './core/backend-contract-reader.mjs';
import { parseArgs as compile } from '../compile-backend-contract.mjs';
import { parseArgs as create } from '../create-app.mjs';
import { parseArgs as update } from '../update-app.mjs';

test('octets UTF-8 exacts et +1 sur fichier et contrat canonique', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'size-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const doc = Buffer.from('{"x":"é"}');
    const file = join(root, 'doc');
    await writeFile(file, doc);
    await withInputBudget(
        resolveInputBudget({ bytes: doc.length }),
        async () => {
            assert.deepEqual((await readBoundedDocument(file)).bytes, doc);
            assert.equal(parseContractGraph(doc).x, 'é');
            const extra = Buffer.concat([doc, Buffer.from(' ')]);
            await writeFile(file, extra);
            await assert.rejects(
                readBoundedDocument(file),
                /INPUT_TOO_LARGE.*--max-input-bytes/
            );
            assert.throws(() => parseContractGraph(extra), /INPUT_TOO_LARGE/);
        }
    );
});
test('profondeur 500, 501 et 2000 en flux JSON, flux YAML et bloc YAML', () => {
    const forms = [
        (n) => '{"x":'.repeat(n) + '1' + '}'.repeat(n),
        (n) => '{x: '.repeat(n) + '1' + '}'.repeat(n),
        (n) =>
            Array.from({ length: n }, (_, i) => ' '.repeat(i) + 'x:').join(
                '\n'
            ) + ' 1',
    ];
    for (const form of forms) {
        assert.ok(parseStructuredSource(form(500)));
        for (const n of [501, 2000])
            assert.throws(
                () => parseStructuredSource(form(n)),
                /INPUT_TOO_DEEP.*--max-input-depth/
            );
    }
    checkJsonDepth('{"x":"[[[\\"{{{"}', 'strings', 1);
    assert.deepEqual(parseStructuredSource('x: |\n  [[{[[\n  texte\n# [{'), {
        x: '[[{[[\ntexte\n',
    });
    assert.throws(
        () => parseStructuredSource('x: &anchor ok\ny: *anchor'),
        /alias/i
    );
});
test('budget effectif des trois commandes, priorité et refus des valeurs ambiguës', () => {
    const env = toolEnv('MAX_INPUT_BYTES');
    const prior = process.env[env];
    try {
        for (const [parse, args] of [
            [compile, ['--definition', 'a', '--out', 'b', '--dry-run']],
            [
                create,
                [
                    '--design',
                    'a',
                    '--experience',
                    'b',
                    '--app',
                    'c',
                    '--dry-run',
                ],
            ],
            [update, ['--target-root', 'a', '--dry-run']],
        ]) {
            process.env[env] = '31';
            assert.equal(parse(args).inputBudget.bytes, 31);
            assert.deepEqual(
                parse([
                    ...args,
                    '--max-input-bytes',
                    '32',
                    '--max-input-depth',
                    '550',
                ]).inputBudget,
                { bytes: 32, depth: 550 }
            );
            for (const bad of ['', '-1', '+1', '0', '1.5', '9007199254740992'])
                assert.throws(() => parse([...args, '--max-input-depth', bad]));
            assert.throws(
                () =>
                    parse([
                        ...args,
                        '--max-input-depth',
                        '2',
                        '--max-input-depth',
                        '3',
                    ]),
                /repeated/
            );
            process.env[env] = '';
            assert.throws(() => parse(args), /positive/);
        }
    } finally {
        if (prior === undefined) delete process.env[env];
        else process.env[env] = prior;
    }
});

test('un flux qui grandit est arrêté au premier octet excédentaire', async () => {
    let calls = 0;
    const stream = {
        async read(buffer) {
            calls++;
            buffer.fill(65);
            return { bytesRead: buffer.length };
        },
    };
    await assert.rejects(
        consumeInput(stream, 'growing', 65536),
        /INPUT_TOO_LARGE growing 65537 > 65536/
    );
    assert.equal(calls, 2);
});

function cli(cwd, name, bytes, ...args) {
    const script = fileURLToPath(new URL(`../${name}.mjs`, import.meta.url));
    const result = spawnSync(process.execPath, [script, ...args], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, [toolEnv('MAX_INPUT_BYTES')]: String(bytes) },
    });
    assert.ifError(result.error);
    return result;
}

test('budget avant import : seule la définition consomme les octets du produit', async (t) => {
    const root = await mkdtemp(join(repositoryRoot, 'budget-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const doc = JSON.stringify(validDocument());
    await writeFile(join(root, 'small.json'), doc);
    const n = Buffer.byteLength(doc);
    const plan = (bytes, ...options) =>
        cli(
            root,
            'compile-backend-contract',
            bytes,
            ...options,
            '--dry-run',
            '--definition',
            relative(repositoryRoot, join(root, 'small.json')),
            '--out',
            relative(repositoryRoot, join(root, 'result.json')),
            '--adapter',
            'openapi'
        );
    const override = plan(n - 1, '--max-input-bytes', String(n));
    assert.equal(override.status, 0, override.stderr);
    const exact = plan(n);
    assert.equal(exact.status, 0, exact.stderr);
    assert.equal(override.stdout, exact.stdout);
    const over = plan(n - 1);
    assert.notEqual(over.status, 0);
    assert.match(
        over.stderr,
        new RegExp(`INPUT_TOO_LARGE .*small[.]json ${n} > ${n - 1}`)
    );
    assert.match(plan('').stderr, /requires a positive safe integer/);
});

for (const [name, usage] of [
    ['create-app', /--design.*requis/],
    ['update-app', /--target-root.*requis/],
]) {
    test(`budget avant import : ${name} atteint ses arguments métier`, () => {
        const result = cli(tmpdir(), name, 1632, '--max-input-bytes', '1633');
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, usage);
    });
}
