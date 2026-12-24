import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import test from 'node:test';

import {
    sessionStoreConfiguration,
    wireAngularRevocation,
    lazyRevocation,
    wireReactRevocation,
} from './renderers/session-revocation-renderer.mjs';
import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import {
    bindSessionProtocols,
    composeSession,
    composedSession,
    protocolPaths,
} from './core/session-protocol.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';
import {
    externalizeSession,
    withoutStages,
} from './test-support/session-protocol-fixture.mjs';
import { renderSessionFiles } from './test-support/session-legacy-digest.mjs';
import { validateApplicationDesign } from './core/application-design.mjs';
import { externalDesign } from './test-support/external-application-fixture.mjs';

for (const domain of ['observatory', 'equipment-hire']) {
    test(`composition de session identique à l’octet pour ${domain}`, async (t) => {
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        const { design } = fixture;
        const [experience] = design.experiences;
        const before = JSON.stringify(
            sessionRenderConfiguration(design, experience)
        );
        const { document, path } = externalizeSession(
            design,
            'descriptions/session/session.protocol.json'
        );
        assert.throws(() => protocolPaths(design), /SESSION_PROTOCOL_VERSION/);
        design.schema_version = '1.4.0';
        assert.deepEqual(protocolPaths(design), [path]);
        assert.throws(
            () => composedSession(experience.session),
            /SESSION_PROTOCOL_UNCOMPOSED/
        );
        const protocol = structuredClone(document);
        protocol.producer.operation_ref.operation_id = 'wrong-operation';
        assert.throws(
            () => composeSession(design, experience.session, protocol),
            /SESSION_PROTOCOL_OPERATION/
        );
        const missing = {
            ...experience.session,
            stages: experience.session.stages.slice(1),
        };
        assert.throws(
            () => composeSession(design, missing, document),
            /SESSION_PROTOCOL_STAGES/
        );
        experience.session.protocol_ref.sha256 = '0'.repeat(64);
        assert.throws(
            () => protocolPaths(design),
            /SESSION_PROTOCOL_REFERENCE/
        );
        delete experience.session.protocol_ref.sha256;
        await bindSessionProtocols(design, async (uri) => {
            assert.equal(uri, path);
            return Buffer.from(JSON.stringify(document));
        });
        assert.equal(
            JSON.stringify(sessionRenderConfiguration(design, experience)),
            before
        );
    });
}

test('1.0.0 : une session sans étape obligatoire est déclarable, sur les deux piles', async (t) => {
    const fixture = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const design = externalDesign(structuredClone(fixture.design));
    const { document } = externalizeSession(design, 'contracts/session.json');
    withoutStages(design, document);
    await bindSessionProtocols(design, async () =>
        Buffer.from(JSON.stringify(document))
    );
    const [{ id }] = design.backend_contracts;
    const schema = JSON.parse(
        readFileSync(
            new URL('./schemas/application-design.schema.json', import.meta.url)
        )
    );
    assert.deepEqual(
        validateApplicationDesign(
            design,
            schema,
            new Map([[id, { role: 'target', contract: fixture.contract }]])
        ),
        []
    );
    for (const stack of ['angular', 'react']) {
        const files = await renderSessionFiles(stack, design);
        assert.match(
            files['src/app/session/session.store.ts'],
            /SESSION_CONFIGURATION: SessionConfiguration = .*"stages":\[\]/
        );
    }
});

test('un protocole refusé nomme chaque champ fautif', async (t) => {
    const fixture = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const { design } = fixture;
    const { document } = externalizeSession(design, 'contracts/session.json');
    design.schema_version = '1.4.0';
    for (const [edit, message] of [
        [
            (d) => delete d.projection.token_pointer,
            'SESSION_PROTOCOL_SCHEMA contracts/session.json: $.projection.token_pointer: is required',
        ],
        [
            (d) => {
                d.stages[0].predicate.operator = 'is-false';
                d.inconnu = true;
            },
            'SESSION_PROTOCOL_SCHEMA contracts/session.json: $.stages[0].predicate.operator: expected one of is-null, is-true; $.inconnu: additional property is not allowed',
        ],
        [
            (d) => (d.schema_version = '1.1.0'),
            'SESSION_PROTOCOL_SCHEMA contracts/session.json: $.challenge: required with schema_version 1.1.0, refused with 1.0.0',
        ],
    ]) {
        const changed = structuredClone(document);
        edit(changed);
        await assert.rejects(
            bindSessionProtocols(design, async () =>
                Buffer.from(JSON.stringify(changed))
            ),
            { message }
        );
    }
});

test('la révocation est absente sans déclaration et appelle une seule source sous finally dans chaque pile', () => {
    const layout = { socle: '@socle/app', coque: '@socle-coque/app' };
    const operation = { contract_id: 'example', operation_id: 'close-session' };
    const angular = `import { filter } from 'rxjs';
    imports: [RouterOutlet]
    logout(): void { this.session.clear(); void this.router.navigateByUrl(this.session.nextPath(), { replaceUrl: true }); }`;
    const react = `    const session = useApplicationSession();
    onClick={() => session.clear()}`;
    assert.equal(wireAngularRevocation(angular, undefined, layout), angular);
    assert.equal(wireReactRevocation(react, undefined, layout), react);
    const ng = wireAngularRevocation(angular, operation, layout);
    const rx = wireReactRevocation(react, operation, layout);
    const entry = {
        ...operation,
        status: 'rendered',
        verb: 'command',
        client_id: 'close-session',
        module: 'session/close-session',
    };
    const files = {
        'client-report.json': JSON.stringify({ operations: [entry] }),
        'session/close-session.ts': '',
    };
    for (const profile of ['angular-pwa', 'react-spa']) {
        const load = lazyRevocation(profile, operation, files);
        assert.ok(
            load.includes("await import('./client/session/close-session')")
        );
        assert.ok(load.includes('if(active())'));
        assert.equal(load.split('new CloseSessionSource(').length, 2);
        assert.throws(
            () =>
                lazyRevocation(
                    profile,
                    { ...operation, contract_id: 'other' },
                    files
                ),
            /SESSION_PROTOCOL_LOGOUT_CLIENT/
        );
    }
    for (const text of [ng, rx]) {
        assert.equal(text.split('await revoke(').length, 2);
        assert.doesNotMatch(text, /import \{ client \}/);
    }
    for (const text of [ng, rx])
        assert.match(
            text,
            /finally \{\s+if \(.*identity\(\) === identity[^\n]*clear\([^\n]*confirmed \? '' : 'unconfirmed'\)/
        );
});

test('la révocation refuse un client dont le nom ne peut pas être celui d’une classe', () => {
    const operation = { contract_id: 'example', operation_id: 'close-session' };
    for (const client_id of [
        '2-close',
        'close session',
        'close}=x;evil(',
        'close\nsession',
    ])
        for (const profile of ['angular-pwa', 'react-spa'])
            assert.throws(
                () =>
                    lazyRevocation(profile, operation, {
                        'client-report.json': JSON.stringify({
                            operations: [
                                {
                                    ...operation,
                                    status: 'rendered',
                                    verb: 'command',
                                    client_id,
                                    module: 'session/close-session',
                                },
                            ],
                        }),
                        'session/close-session.ts': '',
                    }),
                /SESSION_PROTOCOL_LOGOUT_CLIENT/,
                client_id
            );
});

test('RV4 : configuration du magasin inchangée, référence conservée pour l’empreinte', () => {
    const plain = { storage: 'tab', logout_label: 'Fin' };
    const declared = {
        ...plain,
        logout_operation_ref: {
            contract_id: 'example',
            operation_id: 'revoke',
        },
    };
    for (const config of [plain, declared])
        assert.equal(
            JSON.stringify(sessionStoreConfiguration(config)),
            JSON.stringify(plain)
        );
    assert.equal(declared.logout_operation_ref.operation_id, 'revoke');
});
