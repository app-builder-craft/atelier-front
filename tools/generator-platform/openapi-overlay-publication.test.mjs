import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
    chmod,
    readFile,
    writeFile,
    symlink,
    unlink,
    rename,
    link,
    stat,
} from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { parseArgs } from '../compile-backend-contract.mjs';
import {
    prepareFixture,
    TOOLS_ROOT,
    schemas,
} from './test-support/external-application-fixture.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { sample, keys, encode, refresh } from './fixtures/openapi-overlay.mjs';
import { withInputBudget } from './core/input-budget-options.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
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
    const missing = 'descriptions/proof-0.json';
    await unlink(join(root, missing));
    await assert.rejects(
        apply(),
        /action 1: .*evidence file unavailable: proof-0\.json \(relative to the Overlay directory\)/
    );
    await writeFile(join(root, missing), files.get(missing));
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

for (const profile of ['angular-pwa', 'react-spa']) {
    for (const kind of ['reading', 'parcel', 'booking', 'moved']) {
        test('receipt bytes ' + profile + ' ' + kind, async (t) => {
            const { root, options, fixture } = await prepare(t, profile, kind);
            const { changes } = show(await plan(options)).overlay;
            assert.equal(changes.length, fixture.actions.length);
            for (const [i, action] of fixture.actions.entries()) {
                const path = join(root, 'descriptions', 'proof-' + i + '.json');
                const bytes = await readFile(path);
                const digest = createHash('sha256').update(bytes).digest('hex');
                const piece = JSON.parse(bytes);
                const change = changes[i];
                assert.equal(piece.target, action.target);
                assert.equal(change.target, action.target);
                assert.equal(change.update_sha256, piece.update_sha256);
                assert.notEqual(digest, piece.update_sha256);
                assert.equal(
                    change.evidence_sha256,
                    digest,
                    'piece digest at action ' + (i + 1)
                );
            }
        });
    }

    test('interrupted creation ' + profile, async (t) => {
        const { options } = await prepare(t, profile, 'reading');
        const reviewed = await plan(options);
        const { candidate, outputAbsolute, content, plan_id } = reviewed;
        // État après link, avant unlink, sans processus concurrent.
        await writeFile(candidate, content, { flag: 'wx' });
        await link(candidate, outputAbsolute);
        const gesture =
            /linked output.*multiple hard links.*stop writers.*exactly two.*same device and inode.*output_sha256.*unlink only .*\.candidate.*--dry-run.*otherwise leave both untouched/;
        await assert.rejects(plan(options), gesture);
        await assert.rejects(publish({ ...options, planId: plan_id }), gesture);
        const a = await stat(candidate);
        const b = await stat(outputAbsolute);
        assert.equal(a.nlink, 2);
        assert.equal(a.dev, b.dev);
        assert.equal(a.ino, b.ino);
        assert.equal(
            candidate,
            join(
                reviewed.outputParent,
                '.result.json.' + plan_id + '.candidate'
            )
        );
        assert.equal(sha256(await readFile(candidate)), reviewed.output_sha256);
        await unlink(candidate);
        const fresh = await plan(options);
        const result = await publish({ ...options, planId: fresh.plan_id });
        assert.equal(result.already_published, true);
        assert.deepEqual(await readFile(outputAbsolute), content);
    });

    test('unattributed links ' + profile, async (t) => {
        const { options } = await prepare(t, profile, 'reading');
        const { candidate, outputAbsolute, content } = await plan(options);
        const other = outputAbsolute + '.other';
        await writeFile(other, content, { flag: 'wx' });
        await link(other, outputAbsolute);
        await assert.rejects(plan(options), /linked output/);
        await link(other, candidate);
        await assert.rejects(plan(options), /linked output/);
        await unlink(other);
        await writeFile(candidate, '{}');
        await assert.rejects(plan(options), /linked output/);
        for (const file of [candidate, outputAbsolute]) {
            assert.equal((await stat(file)).nlink, 2);
            assert.equal(await readFile(file, 'utf8'), '{}');
        }
    });
}

// Maintenir les liaisons aux octets quand seule la définition change.
async function editSource({ root, fixture }, edit) {
    const { raw, overlay, actions, documents, reference } = fixture;
    edit(raw.components.schemas);
    edit(reference.components.schemas);
    const bytes = encode(raw);
    const hash = sha256(bytes);
    overlay[keys['source-sha256']] = hash;
    await writeFile(join(root, definitionPath), bytes);
    for (const action of actions) {
        const ref = action[keys.provenance];
        const piece = JSON.parse(documents.get(ref.snapshot_uri));
        piece.source_sha256 = hash;
        const updated = encode(piece);
        ref.sha256 = sha256(updated);
        await writeFile(join(root, ref.snapshot_uri), updated);
    }
    await writeFile(join(root, openApiOverlayPath), encode(overlay));
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test('missing inputs ' + profile, async (t) => {
        const { root, options } = await prepare(t, profile, 'reading');
        const absent = 'descriptions/absent.json';
        for (const [input, message] of [
            ['definitionPath', 'definition missing: ' + absent],
            ['openApiOverlayPath', 'overlay missing: ' + absent],
        ])
            await assert.rejects(plan({ ...options, [input]: absent }), {
                message: 'OpenAPI Overlay: ' + message,
            });
        await assert.rejects(stat(join(root, outputPath)), { code: 'ENOENT' });
    });

    // Les écritures natives de la nullité donnent le contrat du brut complété.
    test('native writings ' + profile, async (t) => {
        const setup = await prepare(t, profile, 'reading');
        const { options, fixture, root } = setup;
        await editSource(setup, ({ Reading, Auxiliary }) => {
            Object.assign(Reading, { type: ['object'], title: 'Titre' });
            Object.assign(Reading.properties.unit, {
                type: ['string', 'null'],
                example: 'a',
            });
            Reading.properties.link = {
                description: 'Lien',
                oneOf: [
                    { $ref: '#/components/schemas/Auxiliary' },
                    { type: 'null' },
                ],
            };
            Auxiliary.title = 'Titre';
        });
        const { contract, source_sha256, overlay } = await plan(options);
        const reader = 'tools/generator-platform/adapters/openapi-null.mjs';
        assert.equal(
            overlay.tools[reader],
            sha256(await readFile(join(TOOLS_ROOT, reader)))
        );
        await writeFile(join(root, definitionPath), encode(fixture.reference));
        const manual = await plan({
            ...options,
            openApiOverlayPath: undefined,
        });
        manual.contract.sources[0].sha256 = source_sha256;
        assert.deepEqual(contract, manual.contract);
        const { fields } = contract.models.find((m) => m.id === 'reading');
        assert.deepEqual(
            fields.map(({ name, nullable, type, constraints }) => [
                name,
                nullable,
                type,
                constraints,
            ]),
            [
                [
                    'link',
                    true,
                    { kind: 'model', model_id: 'auxiliary' },
                    undefined,
                ],
                [
                    'unit',
                    true,
                    { kind: 'primitive', name: 'string' },
                    { min_length: 1 },
                ],
            ]
        );
    });

    for (const [label, extra, reason] of [
        ['parent', { minProperties: 2 }, /object.*minProperties/],
        ['sibling', { const: 'K' }, /field.*const/],
        ['unknown', { privateKeyword: 1 }, /field.*unknown keyword/],
        ['format', { format: 'email' }, /field.*format/],
        ['numeric', { type: 'integer', multipleOf: 2 }, /field.*multipleOf/],
    ]) {
        test('projection refusal ' + profile + ' ' + label, async (t) => {
            const setup = await prepare(t, profile, 'reading');
            const { root, options, fixture } = setup;
            await editSource(setup, ({ Reading }) => {
                Reading.properties.secretNeighbor = {
                    type: 'string',
                    description: 'private annotation',
                };
                Reading.required = ['secretNeighbor'];
                Object.assign(
                    label === 'parent'
                        ? Reading
                        : Reading.properties.secretNeighbor,
                    extra
                );
            });
            await assert.rejects(plan(options), ({ message }) => {
                assert.match(message, /OpenAPI Overlay action 3:/);
                assert.match(message, reason);
                assert.doesNotMatch(message, /secretNeighbor|private|proof-/);
                return true;
            });
            await assert.rejects(stat(join(root, outputPath)), {
                code: 'ENOENT',
            });
            if (label === 'parent' || label === 'sibling') {
                await writeFile(
                    join(root, definitionPath),
                    encode(fixture.reference)
                );
                const manual = await plan({
                    ...options,
                    openApiOverlayPath: undefined,
                });
                const model = manual.contract.models.find(
                    (m) => m.id === 'reading'
                );
                assert.equal(
                    model.fields.find((f) => f.name === 'unit').required,
                    false
                );
                assert.equal(
                    model.fields.find((f) => f.name === 'secretNeighbor')
                        .allowed_values,
                    undefined
                );
            }
        });
    }

    for (const kind of ['reading', 'booking']) {
        test('projection scope ' + profile + ' ' + kind, async (t) => {
            const setup = await prepare(t, profile, kind);
            const { options, fixture, root } = setup;
            await editSource(setup, ({ Auxiliary, Reading }) => {
                Auxiliary.properties.label.const = 'independent';
                Auxiliary.minProperties = 1;
                if (!Reading) return;
                Reading.properties.unit.maxLength = 8;
                Reading.properties.scale = {
                    type: 'string',
                    description: 'Scale',
                    enum: ['C', 'F'],
                    pattern: '^[CF]$',
                };
            });
            const { contract, source_sha256 } = await plan(options);
            await writeFile(
                join(root, definitionPath),
                encode(fixture.reference)
            );
            const manual = await plan({
                ...options,
                openApiOverlayPath: undefined,
            });
            manual.contract.sources[0].sha256 = source_sha256;
            assert.deepEqual(contract, manual.contract);
            assert.ok(contract.models.some((m) => m.id === 'auxiliary'));
            if (kind === 'reading') {
                const { fields } = contract.models.find((m) => m.id === kind);
                const [scale, unit] = fields;
                assert.deepEqual(scale.allowed_values, ['C', 'F']);
                assert.equal(scale.constraints.pattern, '^[CF]$');
                assert.equal(scale.required, false);
                assert.deepEqual(unit.constraints, {
                    min_length: 1,
                    max_length: 8,
                });
            }
        });
    }
}

test('unreadable files show a relative path', async (t) => {
    const { root, options } = await prepare(t, 'react-spa', 'reading');
    const both = [options, { ...options, openApiOverlayPath: undefined }];
    // Droits retirés : l'entrée, son dossier, puis une sortie présente.
    await writeFile(join(root, outputPath), '{}');
    for (const [path, shown, modes] of [
        [definitionPath, definitionPath, both],
        [openApiOverlayPath, openApiOverlayPath, [options]],
        ['descriptions', definitionPath, both],
        [outputPath, outputPath, [options]],
    ]) {
        const { mode } = await stat(join(root, path));
        await chmod(join(root, path), 0);
        try {
            for (const current of modes)
                await assert.rejects(plan(current), {
                    message:
                        'backend contract publication: cannot read ' +
                        shown +
                        ' (EACCES)',
                });
            if (path === definitionPath)
                assert.throws(
                    () => cli(root, '--dry-run'),
                    ({ stderr }) =>
                        stderr.includes('cannot read ' + shown) &&
                        !stderr.includes(root)
                );
        } finally {
            await chmod(join(root, path), mode);
        }
    }
    // Un produit absent n'est pas un fichier du produit.
    const targetRoot = join(root, 'absent');
    for (const current of both)
        await assert.rejects(plan({ ...current, targetRoot }), {
            code: 'ENOENT',
        });
});

test('oversized files show a relative path', async (t) => {
    const { root, files, options } = await prepare(t, 'react-spa', 'reading');
    const both = [options, { ...options, openApiOverlayPath: undefined }];
    const limit = 1_000_000;
    const budget = (bytes, current) =>
        withInputBudget({ bytes, depth: 500 }, () => plan(current));
    const raw = files.get(definitionPath).length;
    for (const [path, left, modes] of [
        [definitionPath, limit, both],
        [openApiOverlayPath, limit - raw, [options]],
    ]) {
        const bytes = Buffer.concat([files.get(path)], limit + 1).fill(
            ' ',
            files.get(path).length
        );
        await writeFile(join(root, path), bytes);
        for (const current of modes)
            await assert.rejects(budget(limit, current), {
                message:
                    'INPUT_TOO_LARGE ' +
                    path +
                    ' 1000001 > ' +
                    left +
                    '; --max-input-bytes',
            });
        await writeFile(join(root, path), files.get(path));
    }
    const { workspaceManifest } = SIGNATURE_FILES;
    const { size } = await stat(join(root, workspaceManifest));
    for (const current of both)
        await assert.rejects(budget(9, current), {
            message:
                'INPUT_TOO_LARGE ' +
                workspaceManifest +
                ' ' +
                size +
                ' > 9; --max-input-bytes',
        });
});

// Des noms de champs et des données qui s'écrivent comme des mots-clés.
test('names and data through the publication', async (t) => {
    const { root, options, fixture } = await prepare(t, 'react-spa', 'booking');
    const { raw, reference, actions, documents, overlay } = fixture;
    const text = { type: 'string', description: 'Texte' };
    for (const { components } of [raw, reference]) {
        const { Auxiliary } = components.schemas;
        Auxiliary.properties.constructor = text;
        Auxiliary.example = { mapping: { $ref: 'https://private.example' } };
    }
    for (const { Booking } of [
        actions.at(-2).update,
        reference.components.schemas,
    ])
        Booking.properties.mapping = text;
    refresh(fixture);
    for (const [path, bytes] of [
        [definitionPath, encode(raw)],
        [openApiOverlayPath, encode(overlay)],
        ...documents,
    ])
        await writeFile(join(root, path), bytes);
    const { contract, source_sha256 } = await plan(options);
    await writeFile(join(root, definitionPath), encode(reference));
    const manual = await plan({ ...options, openApiOverlayPath: undefined });
    manual.contract.sources[0].sha256 = source_sha256;
    assert.deepEqual(contract, manual.contract);
    assert.deepEqual(
        contract.models.map(({ id, fields }) => [
            id,
            fields.map(({ name }) => name),
        ]),
        [
            ['auxiliary', ['constructor', 'label']],
            ['booking', ['mapping', 'reference']],
        ]
    );
    // Un vrai mot-clé réservé est nommé avant l'écart d'empreinte qu'il cause.
    raw.components.schemas.Auxiliary.$id = 'privateValue';
    await writeFile(join(root, definitionPath), encode(raw));
    await assert.rejects(plan(options), {
        message: 'OpenAPI Overlay: unsafe keyword $id at components schema 1',
    });
    delete raw.components.schemas.Auxiliary.$id;
    // Une pièce est une donnée : sa clé en trop est un défaut de forme.
    const { snapshot_uri } = actions.at(-1)[keys.provenance];
    const piece = JSON.parse(documents.get(snapshot_uri));
    documents.set(snapshot_uri, encode({ ...piece, mapping: 1 }));
    refresh(fixture);
    for (const [path, bytes] of [
        [definitionPath, encode(raw)],
        [openApiOverlayPath, encode(overlay)],
        [snapshot_uri, documents.get(snapshot_uri)],
    ])
        await writeFile(join(root, path), bytes);
    await assert.rejects(plan(options), {
        message: 'OpenAPI Overlay action 4: OpenAPI Overlay: evidence level',
    });
});
