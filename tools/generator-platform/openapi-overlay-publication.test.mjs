import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
    readFile,
    writeFile,
    symlink,
    rename,
    link,
    stat,
} from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { parseArgs } from '../compile-backend-contract.mjs';
import {
    prepareFixture,
    TOOLS_ROOT,
    schemas,
} from './test-support/external-application-fixture.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { sample, keys, encode } from './fixtures/openapi-overlay.mjs';
import { overlayBytes } from './core/openapi-overlay.mjs';
import {
    planStructuredBackendPublication as plan,
    publicBackendPublicationPlan as show,
    publishStructuredBackendContract as publish,
} from './core/structured-backend-publication.mjs';

const definitionPath = 'descriptions/openapi.json';
const openApiOverlayPath = 'descriptions/openapi.overlay.json';
const outputPath = 'descriptions/result.json';
const flags = [
    '--adapter',
    'openapi',
    '--definition',
    definitionPath,
    '--openapi-overlay',
    openApiOverlayPath,
    '--out',
    outputPath,
];
async function prepare(t, profile, kind) {
    const { root } = await prepareFixture(t, [profile]);
    const fixture = kind === 'moved' ? sample('reading', true) : sample(kind);
    const { raw, overlay, documents } = fixture;
    const files = new Map([
        [definitionPath, encode(raw)],
        [openApiOverlayPath, encode(overlay)],
        ...documents,
    ]);
    for (const [path, bytes] of files) await writeFile(join(root, path), bytes);
    const { backendContractSchema } = await schemas();
    const options = {
        workspaceRoot: TOOLS_ROOT,
        targetRoot: root,
        backendContractSchema,
        adapter: 'openapi',
        definitionPath,
        openApiOverlayPath,
        outputPath,
    };
    return { fixture, root, files, options };
}
function cli(root, ...tail) {
    const args = [
        join(TOOLS_ROOT, 'tools/compile-backend-contract.mjs'),
        '--target-root',
        root,
        ...flags,
        ...tail,
    ];
    return JSON.parse(
        execFileSync(process.execPath, args, {
            cwd: TOOLS_ROOT,
            encoding: 'utf8',
            stdio: 'pipe',
        })
    );
}

for (const profile of ['angular-pwa', 'react-spa']) {
    for (const kind of ['reading', 'parcel', 'booking', 'moved']) {
        test('overlay publication ' + profile + ' ' + kind, async (t) => {
            const { fixture, root, files, options } = await prepare(
                t,
                profile,
                kind
            );
            const { raw, reference, method, route, status, key } = fixture;
            if (kind === 'moved') {
                assert.equal(key, 'scale');
                const stale = structuredClone(fixture.overlay);
                const action = stale.actions.at(-1);
                action.target = sample().actions.at(-1).target;
                const proof = action[keys.provenance];
                const receipt = JSON.parse(files.get(proof.snapshot_uri));
                receipt.target = action.target;
                proof.sha256 = sha256(encode(receipt));
                await writeFile(
                    join(root, proof.snapshot_uri),
                    encode(receipt)
                );
                await writeFile(join(root, openApiOverlayPath), encode(stale));
                await assert.rejects(plan(options), /one original target/);
                assert.throws(
                    () => cli(root, '--dry-run'),
                    /one original target/
                );
                await assert.rejects(stat(join(root, outputPath)), {
                    code: 'ENOENT',
                });
                for (const path of [openApiOverlayPath, proof.snapshot_uri])
                    await writeFile(join(root, path), files.get(path));
            }
            const reviewed = await plan(options);
            const { contract, overlay } = reviewed;
            assert.equal(contract.sources[0].snapshot_uri, definitionPath);
            assert.equal(contract.sources[0].sha256, sha256(encode(raw)));
            assert.equal(contract.sources[0].authority, 'observational');
            assert.equal(contract.contract.status, 'reference');
            assert.equal(
                overlay.overlay_sha256,
                sha256(files.get(openApiOverlayPath))
            );
            assert.equal(
                overlay.result_sha256,
                sha256(overlayBytes(reference))
            );
            assert.equal(overlay.changes.length, fixture.actions.length);
            assert.equal(
                reviewed.compilation_context.inputs.length,
                files.size
            );
            assert.deepEqual(
                contract.services[0].base_urls.map((x) => x.environment),
                kind === 'parcel' ? ['east', 'west'] : ['main0']
            );
            const op = contract.operations.find(
                (o) => o.method === method.toUpperCase() && o.path === route
            );
            assert.deepEqual(
                op.access.permissions,
                kind === 'parcel' ? ['dispatch'] : []
            );
            assert.ok(
                op.responses.some(
                    (r) =>
                        r.status ===
                        (kind === 'parcel'
                            ? 409
                            : kind === 'booking'
                              ? 400
                              : 404)
                )
            );
            for (const { environment, url } of contract.services[0].base_urls)
                assert.equal(url, 'https://' + environment + '.example/');
            const id = op.responses.find((r) => r.status === Number(status))
                .body.model_id;
            const model = contract.models.find((m) => m.id === id);
            if (kind === 'moved')
                assert.deepEqual(
                    model.fields.map((f) => f.name),
                    ['scale']
                );
            if (kind === 'booking')
                assert.equal(model.fields[0].name, 'reference');
            else
                assert.deepEqual(
                    model.fields.find((f) => f.name === key).constraints,
                    kind === 'parcel' ? { max_length: 32 } : { min_length: 1 }
                );
            const publicPlan = show(reviewed);
            assert.deepEqual(cli(root, '--dry-run'), publicPlan);
            assert.deepEqual(
                cli(root, '--apply', reviewed.plan_id),
                publicPlan
            );
            const result = await publish({
                ...options,
                planId: reviewed.plan_id,
            });
            assert.equal(result.already_published, true);
            assert.deepEqual(show(result.plan), publicPlan);
            assert.deepEqual(
                await readFile(join(root, outputPath)),
                reviewed.content
            );
            for (const file of ['package.json', outputPath]) {
                const output = await readFile(join(root, file), 'utf8');
                assert.doesNotMatch(output, /jsonpath-rfc9535/);
            }
            for (const [path, bytes] of files)
                assert.deepEqual(await readFile(join(root, path)), bytes);
            const standard = { ...options, openApiOverlayPath: undefined };
            await assert.rejects(plan(standard), /keys must be exactly/);
            await writeFile(join(root, definitionPath), encode(reference));
            const manual = await plan(standard);
            assert.notEqual(manual.plan_id, reviewed.plan_id);
            assert.notEqual(manual.source_sha256, reviewed.source_sha256);
            assert.equal(manual.overlay, undefined);
            const expected = structuredClone(manual.contract);
            expected.sources[0].sha256 = reviewed.source_sha256;
            assert.deepEqual(contract, expected);
        });
    }
}

test('overlay options', () => {
    const args = [...flags, '--target-root', '/product', '--dry-run'];
    assert.equal(parseArgs(args).openApiOverlayPath, openApiOverlayPath);
    for (const tail of [
        ['--openapi-overlay', openApiOverlayPath],
        ['--adopt-reference'],
        ['--snapshot', 'openapi'],
    ])
        assert.throws(() => parseArgs([...args, ...tail]));
    assert.throws(() => parseArgs([...flags, '--dry-run']), /external OpenAPI/);
});
test('overlay stale publication', async (t) => {
    const { root, files, options } = await prepare(t, 'react-spa', 'parcel');
    const before = await plan(options);
    const apply = () => publish({ ...options, planId: before.plan_id });
    for (const [path, pattern, replacement, reason] of [
        [definitionPath, 'west', 'best', /source digest/],
        [openApiOverlayPath, 'Fixture', 'FixturE', /plan/],
        [
            'descriptions/proof-0.json',
            'Catalogue',
            'CataloguE',
            /evidence digest/,
        ],
    ]) {
        const original = files.get(path);
        const changed = Buffer.from(
            original.toString().replace(pattern, replacement)
        );
        assert.equal(original.length, changed.length);
        assert.equal(
            changed.filter((byte, i) => byte !== original[i]).length,
            1
        );
        if (path === definitionPath)
            assert.deepEqual(
                JSON.parse(changed).servers.map((s) => s.url),
                ['https://best.example', 'https://east.example']
            );
        await writeFile(join(root, path), changed);
        await assert.rejects(apply(), reason);
        await assert.rejects(stat(join(root, outputPath)), { code: 'ENOENT' });
        await writeFile(join(root, path), original);
    }
    for (const overrides of [
        { adapter: 'postman' },
        { adoptReference: true },
        { targetRoot: undefined },
        { outputPath: openApiOverlayPath },
        { openApiOverlayPath: definitionPath },
    ]) {
        await assert.rejects(
            plan({ ...options, ...overrides }),
            /external OpenAPI|replace|duplicate/
        );
    }
    const input = join(root, openApiOverlayPath);
    await link(input, input + '.alias');
    await assert.rejects(apply(), /linked input|hard link/);
    await rename(input, input + '.old');
    await symlink(input + '.old', input);
    await assert.rejects(apply(), /symbolic|symlink/i);
    await assert.rejects(stat(join(root, outputPath)), { code: 'ENOENT' });
});
import { publishCompilationWithContext } from './core/compilation-context.mjs';
import { publishDocument } from './core/document-publication.mjs';
test('overlay output substitution after write', async (t) => {
    const { root, options } = await prepare(t, 'angular-pwa', 'reading');
    const reviewed = await plan(options);
    const output = join(root, outputPath);
    const substitute = async (current, fail) => {
        const result = await publishDocument(current, fail);
        await writeFile(output, '{}');
        return result;
    };
    await assert.rejects(
        publishCompilationWithContext(
            { ...options, planId: reviewed.plan_id },
            reviewed,
            plan,
            substitute,
            (message) => {
                throw new Error(message);
            }
        ),
        /overlay output changed/
    );
    assert.equal(await readFile(output, 'utf8'), '{}');
});

import { documentPlan } from './core/document-publication.mjs';
test('overlay result digest alone invalidates the plan', async (t) => {
    const { options } = await prepare(t, 'angular-pwa', 'reading');
    const reviewed = await plan(options);
    const {
        overlay,
        adapter,
        definition,
        source_sha256,
        output,
        output_sha256,
        compilation_context,
        outputAbsolute,
        outputParent,
    } = reviewed;
    const bind = async (receipt) =>
        documentPlan(
            {
                overlay: receipt,
                adapter,
                definition,
                source_sha256,
                output,
                output_sha256,
                compilation_context_sha256: compilation_context.sha256,
            },
            { absolute: outputAbsolute, parent: outputParent },
            assert.fail
        );
    assert.equal((await bind(overlay)).plan_id, reviewed.plan_id);
    const altered = await bind({
        ...overlay,
        result_sha256: sha256('different result'),
    });
    assert.notEqual(altered.plan_id, reviewed.plan_id);
    await assert.rejects(
        publish({ ...options, planId: altered.plan_id }),
        /stale/
    );
    await assert.rejects(stat(outputAbsolute), { code: 'ENOENT' });
});
