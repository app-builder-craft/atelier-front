import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    cpSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { workflowActionVersionContentErrors } from './ci-action-versions.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflows = '.github/workflows';
const bump = (text) =>
    text.replace(
        /^(\s*(?:-\s+)?uses:\s*(?:actions\/(?:checkout|cache|setup-node|upload-artifact|download-artifact)|oven-sh\/setup-bun)@)([a-f0-9]{40})(?=\s|$)/gm,
        (_, prefix, sha) => prefix + (sha[0] === '0' ? '1' : '0') + sha.slice(1)
    );

const unpinCheckout = (text) =>
    text.replace(/(uses:\s*actions\/checkout@)[a-f0-9]{40}(?=\s|$)/g, '$1v7');

function run(cwd, args, expected) {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, args, {
        env,
        cwd,
        encoding: 'utf8',
        timeout: 45_000,
    });
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expected, args.join(' ') + '\n' + output);
    return output;
}

test('actions/cache accepte une montée uniforme et refuse chaque divergence', async (t) => {
    const entries = ['ci.yml', 'nightly-integration.yml'].map((file) => ({
        file,
        content: readFileSync(join(root, workflows, file), 'utf8'),
    }));
    const cache = /^\s*(?:-\s+)?uses:\s*actions\/cache@[a-f0-9]{40}(?=\s|$)/gm;
    const errors = workflowActionVersionContentErrors;
    assert.deepEqual(errors(entries), []);
    const upgraded = entries.map(({ file, content }) => ({
        file,
        content: content.replace(cache, (use) => bump(use)),
    }));
    assert.deepEqual(errors(upgraded), []);

    for (const entry of entries) {
        const uses = [...entry.content.matchAll(cache)];
        assert.equal(uses.length, entry.file === 'ci.yml' ? 2 : 1);
        for (const [i, match] of uses.entries()) {
            await t.test(entry.file + ' occurrence ' + (i + 1), () => {
                const content = entry.content.replace(cache, (use, offset) =>
                    offset === match.index ? bump(use) : use
                );
                assert.notEqual(content, entry.content);
                const result = errors(
                    entries.map((item) =>
                        item === entry ? { ...entry, content } : item
                    )
                );
                assert.equal(result.length, 1);
                assert.ok(result[0].startsWith(entry.file + ' : '));
                assert.match(result[0], /actions\/cache@/);
            });
        }
    }
});

test('une montée uniforme des actions passe les portes, une montée isolée échoue', (t) => {
    const fixture = mkdtempSync(join(tmpdir(), 'ci-action-versions-'));
    t.after(() => rmSync(fixture, { recursive: true, force: true }));
    for (const name of ['.github', '.husky', '.nvmrc', 'package.json', 'tools'])
        cpSync(join(root, name), join(fixture, name), { recursive: true });
    symlinkSync(
        join(root, 'node_modules'),
        join(fixture, 'node_modules'),
        'dir'
    );

    const paths = readdirSync(join(fixture, workflows))
        .filter((file) => /\.ya?ml$/.test(file))
        .map((file) => join(fixture, workflows, file));
    const original = new Map(
        paths.map((path) => [path, readFileSync(path, 'utf8')])
    );
    const nx = join(fixture, workflows, 'nx-migrations.yml');
    assert.notEqual(bump(original.get(nx)), original.get(nx));

    const checkNx = [
        '--input-type=module',
        '--eval',
        `import { readFileSync } from 'node:fs';
         import { parse } from 'yaml';
         import { nxWorkflowErrors } from './tools/nx-migration-plan.mjs';
         const errors = nxWorkflowErrors(parse(readFileSync('.github/workflows/nx-migrations.yml', 'utf8')));
         if (errors.length) { console.error(errors.join('\\n')); process.exitCode = 1; }`,
    ];
    for (const [path, text] of original) writeFileSync(path, bump(text));
    run(fixture, ['tools/check-ci-wiring.mjs'], 0);
    run(fixture, ['--test', 'tools/library-ci-policy.test.mjs'], 0);
    run(fixture, ['tools/check-workflow-privileges.mjs'], 0);
    run(fixture, checkNx, 0);

    // Isoler la modification à un seul fichier à partir du témoin initial.
    for (const [path, text] of original) writeFileSync(path, text);
    writeFileSync(nx, bump(original.get(nx)));
    assert.match(
        run(fixture, checkNx, 1),
        /job fixtures différent|action non relue/
    );
    assert.match(
        run(fixture, ['tools/check-workflow-privileges.mjs'], 1),
        /nx-migrations\.yml.*version de ci.yml attendue/
    );
    writeFileSync(nx, original.get(nx));
    const nightly = join(fixture, workflows, 'nightly-integration.yml');
    writeFileSync(nightly, bump(original.get(nightly)));
    assert.match(
        run(fixture, ['--test', 'tools/library-ci-policy.test.mjs'], 1),
        /version nightly attendue/
    );
    writeFileSync(nightly, original.get(nightly));
    verifyExactContract(fixture, original);

    // Un tag identique partout est cohérent avec la référence, mais non épinglé.
    for (const [path, text] of original)
        writeFileSync(path, unpinCheckout(text));
    const unpinned = run(fixture, ['tools/check-workflow-privileges.mjs'], 1);
    assert.match(unpinned, /action externe sans SHA de commit complet/);
    assert.doesNotMatch(unpinned, /version de ci.yml attendue/);
});

function verifyExactContract(fixture, original) {
    const path = join(fixture, workflows, 'nginx-digest-freshness.yml');
    writeFileSync(path, bump(original.get(path)));
    assert.match(
        run(fixture, ['tools/check-workflow-privileges.mjs'], 1),
        /nginx-digest-freshness\.yml.*jobs\.freshness\.steps\[0\]\.uses/
    );
}
