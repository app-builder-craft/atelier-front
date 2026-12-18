import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
    createApplicationSessionFixture,
    sessionArtifact,
} from './test-support/application-session-fixture.mjs';
import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import {
    resolvePageReference,
    configurationDigest,
} from './core/page-session-reference.mjs';
import { compilePageExecutionPlan } from './core/page-execution-plan.mjs';
import { renderAngularPwaShell } from './renderers/angular-pwa-shell-renderer.mjs';
import { renderReactSpaShell } from './renderers/react-spa-shell-renderer.mjs';
import { pageContractPath } from './core/application-ownership.mjs';

for (const domain of ['observatory', 'equipment-hire'])
    test(
        domain +
            ' : référence de session de taille fixe, contrat historique et liaison des octets',
        async (t) => {
            const measurements = new Map();
            for (const operationCopies of [1, 425]) {
                const f = await createApplicationSessionFixture({
                    domain,
                    operationCopies,
                    pageCommandsOnly: operationCopies > 1,
                });
                t.after(() => rm(f.root, { recursive: true, force: true }));
                const experience = f.design.experiences[0];
                const config = sessionRenderConfiguration(f.design, experience);
                assert.equal(
                    config.protected_operations.length,
                    operationCopies * 3
                );
                const entry = [...f.pages.values()].find(
                    (x) => x.plan?.session.effects.length
                );
                const read = (path) => readFile(join(f.root, path));
                const compile = (pageContract, sessionResolution) =>
                    compilePageExecutionPlan({
                        pageContract,
                        sessionResolution,
                        actionRequestModels: [...f.actions.values()].map(
                            (a) => a.artifact
                        ),
                        listQueryModels: [f.queryArtifact],
                        applicationDesignSchema:
                            f.schemas['application-design'],
                        pageExecutionPlanSchema:
                            f.schemas['page-execution-plan'],
                    });
                const expected = configurationDigest(config);
                assert.equal(
                    configurationDigest({
                        ...config,
                        protected_operations:
                            config.protected_operations.toReversed(),
                    }),
                    expected
                );
                assert.notEqual(
                    configurationDigest({
                        ...config,
                        stages: config.stages.toReversed(),
                    }),
                    expected
                );
                for (const render of [
                    renderAngularPwaShell,
                    renderReactSpaShell,
                ]) {
                    const appName = 'demo';
                    const { files } = await render({
                        design: f.design,
                        experienceId: experience.id,
                        appName,
                        designPath: entry.pageContract.design_ref.path,
                        designSha256: entry.pageContract.design_ref.sha256,
                        externalWorkspace: true,
                        prefix: 'ns',
                    });
                    const path = pageContractPath(appName, entry.page.id);
                    const raw = files[path];
                    const page = JSON.parse(raw);
                    assert.equal(page.schema_version, '1.1.0');
                    assert.ok(!Object.hasOwn(page.experience, 'session'));
                    assert.ok(!raw.includes('protected_operations'));
                    const artifact = sessionArtifact(path, page);
                    const ticket = await resolvePageReference(
                        artifact.document,
                        read
                    );
                    const plan = compile(artifact, ticket);
                    assert.equal(plan.session.configuration_sha256, expected);
                    const old = structuredClone(page);
                    old.schema_version = '1.0.0';
                    delete old.experience.session_ref;
                    old.experience.session = config;
                    assert.deepEqual(
                        compile(sessionArtifact(path, old)).session.effects,
                        plan.session.effects
                    );
                    assert.ok(
                        Buffer.byteLength(JSON.stringify(old)) >
                            Buffer.byteLength(raw)
                    );
                    const size = Buffer.byteLength(raw);
                    t.diagnostic(
                        [
                            render.name,
                            config.protected_operations.length,
                            size,
                        ].join(' ')
                    );
                    if (measurements.has(render)) {
                        const previous = measurements.get(render);
                        assert.equal(size, previous.size);
                        assert.notEqual(expected, previous.digest);
                        assert.deepEqual(
                            plan.session.effects,
                            previous.effects
                        );
                    }
                    measurements.set(render, {
                        size,
                        digest: expected,
                        effects: plan.session.effects,
                    });
                    assert.throws(
                        () => compile(artifact, {}),
                        /PAGE_SESSION_UNBOUND/
                    );
                    const wrongDesign = structuredClone(page);
                    wrongDesign.design_ref.sha256 = '0'.repeat(64);
                    await assert.rejects(
                        resolvePageReference(
                            sessionArtifact(path, wrongDesign).document,
                            read
                        ),
                        /PAGE_SESSION_DESIGN_HASH/
                    );
                    const wrongRef = structuredClone(page);
                    wrongRef.experience.session_ref.experience_id = 'other';
                    await assert.rejects(
                        resolvePageReference(
                            sessionArtifact(path, wrongRef).document,
                            read
                        ),
                        /PAGE_SESSION_EXPERIENCE/
                    );
                    const otherPage = structuredClone(page);
                    otherPage.page.id = 'unrelated';
                    await assert.rejects(
                        resolvePageReference(
                            sessionArtifact(path, otherPage).document,
                            read
                        ),
                        /PAGE_SESSION_EXPERIENCE/
                    );
                    const changed = structuredClone(page);
                    changed.experience.session_ref.configuration_sha256 =
                        '0'.repeat(64);
                    const stale = sessionArtifact(path, changed);
                    assert.throws(
                        () => compile(stale, ticket),
                        /PAGE_SESSION_UNBOUND/
                    );
                    await assert.rejects(
                        resolvePageReference(stale.document, read),
                        /PAGE_SESSION_HASH/
                    );
                    changed.experience.id = 'other';
                    await assert.rejects(
                        resolvePageReference(
                            sessionArtifact(path, changed).document,
                            read
                        ),
                        /PAGE_SESSION_EXPERIENCE/
                    );
                    changed.experience.session = config;
                    await assert.rejects(
                        resolvePageReference(
                            sessionArtifact(path, changed).document,
                            read
                        ),
                        /PAGE_SESSION_AMBIGUOUS/
                    );
                    delete changed.experience.session;
                    delete changed.experience.session_ref;
                    await assert.rejects(
                        resolvePageReference(
                            sessionArtifact(path, changed).document,
                            read
                        ),
                        /PAGE_SESSION_REFERENCE/
                    );
                }
            }
        }
    );
