// Lot 2, étape D, commit 12 (conception v1 § 4.6 et § 12.14 ligne 8) : rendu
// React des commandes extérieures, 2/2 : erreurs déclarées, échec réseau,
// session changée, forme ancienne 1.1 et opération publique (\`skipAuth\`),
// façade (états gelés, soumission pendante, génération périmée, \`dispose\`,
// hook) et cible extérieure React. TypeScript RENDU transpilé puis EXÉCUTÉ
// sous Node avec un socle factice (\`test-support/react-command-modules.mjs\`).
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
    computeExternalAngularActionRequestTarget,
    computeExternalReactActionRequestTarget,
} from './action-request-v2-targets.mjs';
import { sampleCommandInput } from './renderers/angular-page-composition-api.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';
import {
    assertDiagnostic,
    BASE,
    deferredSocle,
    entityModels,
    failureOf,
    fakeSocle,
    json,
    loadReactCommand,
    outcomeOf,
    settle,
    success,
} from './test-support/react-command-modules.mjs';

test('React C-7 : erreur déclarée décodée ; échec réseau → transport ; session changée → invalid-response', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = entityModels(domain).modify;
        const { action, Source, session } = await loadReactCommand(t, model);
        const input = sampleCommandInput(model);
        const presentation = action.error_presentations.find(
            (entry) => entry.status === 401
        );
        const declared = await failureOf(
            new Source(
                fakeSocle(() =>
                    json(
                        {
                            [presentation.message_pointer.slice(1)]:
                                'Session expirée',
                        },
                        401
                    )
                ).socle
            ).submit(input)
        );
        assertDiagnostic(
            declared,
            'unauthenticated',
            401,
            `${domain} : 401 déclaré`
        );
        assert.equal(
            declared.diagnostic.message,
            'Session expirée',
            `${domain} : message du serveur`
        );
        const malformed = await failureOf(
            new Source(fakeSocle(() => json({ autre: 1 }, 401)).socle).submit(
                input
            )
        );
        assertDiagnostic(
            malformed,
            'unauthenticated',
            401,
            `${domain} : le statut décide, même sans le corps annoncé`
        );
        const network = await failureOf(
            new Source(
                fakeSocle(() => {
                    throw new TypeError('fetch failed');
                }).socle
            ).submit(input)
        );
        assertDiagnostic(network, 'transport', 0, `${domain} : échec réseau`);
        const changed = await failureOf(
            new Source(
                fakeSocle(() => {
                    throw new session.SessionFailure('SESSION_CHANGED');
                }).socle
            ).submit(input)
        );
        assertDiagnostic(
            changed,
            'invalid-response',
            0,
            `${domain} : session changée pendant l'appel`
        );
    }
});

test('React C-8 : forme ancienne 1.1 ; opération publique skipAuth, protégée sans', async (t) => {
    let publicSeen = 0;
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        for (const [id, { model }] of fixture.actions) {
            const { action, Source, decoder, base } = await loadReactCommand(
                t,
                model
            );
            const publicOperation =
                action.request_policy.authentication.mode === 'omit';
            const input = publicOperation
                ? fixture.enterInput
                : sampleCommandInput(model);
            const { socle, calls } = fakeSocle(() =>
                json(
                    publicOperation
                        ? fixture.wireResponse
                        : fixture.commandResult
                )
            );
            const result = await outcomeOf(new Source(socle).submit(input));
            assert.equal(calls.length, 1, `${domain} ${id} : une requête`);
            assert.equal(
                calls[0].init.operation?.operation_id,
                calls[0].init.skipAuth
                    ? undefined
                    : action.transport.operation_id
            );
            assert.equal(
                calls[0].init.skipAuth,
                publicOperation,
                `${domain} ${id} : skipAuth ${publicOperation}`
            );
            assert.equal(
                calls[0].url,
                `${BASE.replace(/\/$/, '')}${action.transport.path}`,
                `${domain} ${id} : adresse littérale`
            );
            if (action.request_model.id === null)
                assert.equal(
                    calls[0].init.body,
                    undefined,
                    `${domain} ${id} : aucun corps`
                );
            else
                assert.deepEqual(
                    JSON.parse(calls[0].init.body),
                    Object.fromEntries(
                        action.request_model.fields.map((field) => [
                            field.name,
                            input[field.source_field],
                        ])
                    ),
                    `${domain} ${id} : corps des textes requis`
                );
            if (publicOperation) {
                publicSeen++;
                assert.deepEqual(
                    result?.value,
                    decoder[`decode${base}Response`](fixture.wireResponse),
                    `${domain} ${id} : réponse décodée par le décodeur partagé`
                );
            }
        }
    }
    assert.equal(
        publicSeen,
        SESSION_FIXTURE_DOMAINS.length,
        'une opération publique par domaine'
    );
});

test('React C-9 : façade : états gelés, soumission pendante refusée, génération périmée écartée, dispose annule sans désarmer', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const model = entityModels(domain).modify;
        const { action, Facade, index, base } = await loadReactCommand(
            t,
            model
        );
        const input = sampleCommandInput(model);
        const unauthenticated = action.error_presentations
            .find((entry) => entry.status === 401)
            .message_pointer.slice(1);
        const { socle, pending } = deferredSocle();
        const facade = new Facade(socle);
        let notified = 0;
        const unsubscribe = facade.subscribe(() => notified++);
        const idle = facade.getSnapshot();
        assert.equal(idle.state, 'idle', `${domain} : état initial`);
        assert.ok(Object.isFrozen(idle), `${domain} : instantané gelé`);
        assert.equal(
            facade.getSnapshot(),
            idle,
            `${domain} : même instantané sans changement`
        );
        // Succès.
        const first = facade.submit(input);
        assert.equal(
            facade.getSnapshot().state,
            'submitting',
            `${domain} : soumission en cours`
        );
        // Refus IMMÉDIAT : une soumission admise resterait en attente (course
        // bornée, jamais un délai dépassé).
        const refused = await Promise.race([
            failureOf(facade.submit(input)),
            settle().then(() => 'en attente'),
        ]);
        assert.equal(
            refused?.name,
            'ActionRequestPendingError',
            `${domain} : soumission pendante refusée`
        );
        assert.equal(
            facade.getSnapshot().state,
            'submitting',
            `${domain} : refus sans changer l'état`
        );
        await settle();
        pending.shift().resolve(success(action));
        const value = await first;
        assert.equal(
            facade.getSnapshot().state,
            'success',
            `${domain} : succès`
        );
        assert.equal(
            facade.getSnapshot().result,
            value,
            `${domain} : résultat publié`
        );
        assert.ok(
            Object.isFrozen(facade.getSnapshot()),
            `${domain} : instantané de succès gelé`
        );
        // Erreur déclarée.
        const second = failureOf(facade.submit(input));
        await settle();
        pending.shift().resolve(json({ [unauthenticated]: 'Non' }, 401));
        assertDiagnostic(
            await second,
            'unauthenticated',
            401,
            `${domain} : échec de la façade`
        );
        assert.equal(
            facade.getSnapshot().state,
            'error',
            `${domain} : état d'erreur`
        );
        assert.equal(
            facade.getSnapshot().error.kind,
            'unauthenticated',
            `${domain} : diagnostic publié`
        );
        assert.equal(
            facade.getSnapshot().result,
            undefined,
            `${domain} : aucun résultat après un échec`
        );
        // Génération périmée : la réponse d'avant `reset` est écartée.
        const stale = failureOf(facade.submit(input));
        await settle();
        const staleCall = pending.shift();
        facade.reset();
        assert.equal(
            facade.getSnapshot().state,
            'idle',
            `${domain} : reset rend l'état initial`
        );
        assert.ok(
            staleCall.init.signal.aborted,
            `${domain} : reset annule l'appel en cours`
        );
        staleCall.resolve(success(action));
        assertDiagnostic(
            await stale,
            'invalid-response',
            0,
            `${domain} : réponse d'une génération périmée écartée`
        );
        assert.equal(
            facade.getSnapshot().state,
            'idle',
            `${domain} : la réponse périmée ne publie rien`
        );
        // dispose (démontage) : annule, la façade reste utilisable.
        const disposed = failureOf(facade.submit(input));
        await settle();
        const disposedCall = pending.shift();
        facade.dispose();
        assert.ok(
            disposedCall.init.signal.aborted,
            `${domain} : dispose annule l'appel en cours`
        );
        disposedCall.resolve(success(action));
        assertDiagnostic(
            await disposed,
            'invalid-response',
            0,
            `${domain} : réponse après dispose écartée`
        );
        const again = facade.submit(input);
        await settle();
        pending.shift().resolve(success(action));
        await again;
        assert.equal(
            facade.getSnapshot().state,
            'success',
            `${domain} : utilisable après dispose (StrictMode)`
        );
        unsubscribe();
        const before = notified;
        facade.reset();
        assert.equal(notified, before, `${domain} : désabonné, plus notifié`);
        assert.ok(before > 0, `${domain} : abonné notifié`);
        // Hook : une façade construite avec le socle du contexte.
        globalThis.reactCommandSocle = socle;
        assert.ok(
            index[`use${base}Facade`]() instanceof Facade,
            `${domain} : le hook rend la façade`
        );
        delete globalThis.reactCommandSocle;
    }
});

// La cible extérieure React elle-même (publication, client) : mêmes chemins et
// mêmes rôles que la cible Angular, le profil React au manifeste de
// génération, une source React (transport du socle) et non Angular.
test('React C-10 : cible extérieure React, mêmes fichiers et rôles que l’Angular, profil react-nx', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        const [id] = fixture.actions.keys();
        const definitionPath = join(fixture.root, `definitions/${id}.json`);
        const options = {
            definitionPath,
            definitionDocument: await readFile(definitionPath),
            artifactRoot: fixture.root,
            hostBindings: () => ({ services: fixture.hostBindings.services }),
        };
        const react = await computeExternalReactActionRequestTarget(options);
        const angular =
            await computeExternalAngularActionRequestTarget(options);
        assert.deepEqual(
            Object.keys(react.files).sort(),
            Object.keys(angular.files).sort(),
            `${domain} ${id} : mêmes fichiers`
        );
        const roles = (target) =>
            target.manifest.files.map((entry) => [
                entry.path,
                entry.artifact_id,
            ]);
        assert.deepEqual(
            roles(react),
            roles(angular),
            `${domain} ${id} : mêmes rôles`
        );
        assert.equal(
            react.manifest.target.profile_id,
            'react-nx',
            `${domain} ${id} : profil React au manifeste`
        );
        assert.equal(
            angular.manifest.target.profile_id,
            'angular-nx',
            `${domain} ${id} : profil Angular inchangé`
        );
        const source = react.files[`src/${id}.source.ts`];
        assert.doesNotMatch(
            source,
            /@angular|rxjs/,
            `${domain} ${id} : source React, sans Angular`
        );
        assert.match(
            source,
            /this\.socle\.transport\.requestJson\(/,
            `${domain} ${id} : requête par le transport du socle`
        );
    }
});
