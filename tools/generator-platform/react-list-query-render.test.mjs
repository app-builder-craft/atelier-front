// Lot 2, étape D, commit 12 (conception v1 § 4.6) : LECTURES React du socle
// au profil extérieur (liste, page, page désignée, fiche). Le TypeScript
// RENDU de la source et de la façade est transpilé puis EXÉCUTÉ sous Node
// (banc `test-support/react-read-harness.mjs` : socle factice, transport qui
// retient chaque requête, `Response` natif). Même sémantique que les façades
// Angular : dernier appel gagnant, époque de session, échec qui efface les
// lignes, lecture protégée `idle` hors connexion, données gelées. Le hook
// React (`use…Facade`) est éprouvé par le banc de pile React ; le typage et
// le lint par la preuve native.
import assert from 'node:assert/strict';
import test from 'node:test';

import { sampleResponse } from './core/list-query-conformance.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import {
    emptied,
    entityReads,
    expectedUrl,
    fakeSocle,
    json,
    publicBrowse,
    readsOf,
    renderedRead,
    settle,
    UUID,
    validInput,
} from './test-support/react-read-harness.mjs';

test('R-LQ-1 : une requête par le transport, adresse, méthode, Accept et politique de jeton', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const reads = {
            ...(await readsOf(t, domain)),
            publicBrowse: entityReads(domain, publicBrowse).browse,
        };
        for (const [role, model] of Object.entries(reads)) {
            const { query, Facade } = await renderedRead(t, model);
            const { socle, calls } = fakeSocle();
            const facade = new Facade(socle);
            const input = validInput(query);
            if (input === undefined) facade.load();
            else facade.load(input);
            assert.equal(calls.length, 1, `${domain} ${role} : une requête`);
            const [{ url, init }] = calls;
            assert.equal(
                url,
                expectedUrl(query, input ?? {}),
                `${domain} ${role} : adresse`
            );
            assert.equal(init.method, 'GET', `${domain} ${role} : méthode`);
            assert.equal(
                init.headers.Accept,
                'application/json, text/plain, */*',
                `${domain} ${role} : Accept`
            );
            assert.equal(
                init.operation?.operation_id,
                init.skipAuth ? undefined : query.transport.operation_id
            );
            assert.equal(
                init.skipAuth,
                query.request_policy.authentication.mode === 'omit',
                `${domain} ${role} : skipAuth selon la politique`
            );
            assert.ok(
                init.signal instanceof AbortSignal,
                `${domain} ${role} : signal`
            );
            // Un paramètre de requête facultatif absent n'est pas envoyé.
            for (const parameter of query.transport.parameters.filter(
                (entry) => entry.in === 'query' && !entry.required
            )) {
                const { [parameter.source_field]: _absent, ...partial } = input;
                void _absent;
                facade.load(partial);
                assert.equal(
                    calls.at(-1).url,
                    expectedUrl(query, partial),
                    `${domain} ${role} : facultatif absent non envoyé`
                );
                assert.doesNotMatch(
                    calls.at(-1).url,
                    new RegExp(`[?&]${parameter.name}=`),
                    `${domain} ${role} : facultatif absent non envoyé`
                );
            }
        }
        assert.equal(
            entityReads(domain, publicBrowse).browse.queries[0].request_policy
                .authentication.mode,
            'omit',
            `${domain} : lecture publique`
        );
    }
});

test('R-LQ-2 : réponse décodée, états success et empty, données et instantané gelés', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [role, model] of Object.entries(await readsOf(t, domain))) {
            const { query, Facade } = await renderedRead(t, model);
            const kind = query.transport.result.kind;
            const { socle, calls } = fakeSocle();
            const facade = new Facade(socle);
            // Avant toute lecture, les lignes sont le repli PARTAGÉ par tous
            // les instantanés : gelé, aucune page ne peut l'altérer.
            if (kind !== 'object')
                assert.ok(
                    Object.isFrozen(facade.getSnapshot().items),
                    `${domain} ${role} : repli gelé avant toute lecture`
                );
            const input = validInput(query);
            facade.load(input);
            assert.equal(
                facade.getSnapshot().state,
                'loading',
                `${domain} ${role} : chargement`
            );
            calls[0].resolve(json(sampleResponse(query)));
            await settle();
            const snapshot = facade.getSnapshot();
            assert.equal(
                snapshot.state,
                'success',
                `${domain} ${role} : succès`
            );
            assert.equal(
                facade.getSnapshot(),
                snapshot,
                `${domain} ${role} : instantané identique tant que rien ne change`
            );
            assert.ok(Object.isFrozen(snapshot), `${domain} ${role} : gelé`);
            assert.ok(
                Object.isFrozen(snapshot.value),
                `${domain} ${role} : valeur gelée`
            );
            if (kind === 'object') {
                assert.equal(
                    snapshot.record,
                    snapshot.value,
                    `${domain} ${role} : fiche`
                );
                continue;
            }
            assert.ok(
                Object.isFrozen(snapshot.items),
                `${domain} ${role} : lignes gelées`
            );
            assert.equal(
                snapshot.items.length,
                1,
                `${domain} ${role} : une ligne`
            );
            if (kind === 'page') {
                assert.ok(
                    Object.isFrozen(snapshot.pagination),
                    `${domain} ${role} : pagination gelée`
                );
                assert.deepEqual(
                    Object.keys(snapshot.pagination).sort(),
                    ['currentPage', 'lastPage', 'pageSize', 'totalItems'],
                    `${domain} ${role} : pagination sans les lignes`
                );
            } else
                assert.equal(
                    snapshot.pagination,
                    undefined,
                    `${domain} ${role} : liste sans pagination`
                );
            facade.reload();
            calls[1].resolve(json(emptied(query, sampleResponse(query))));
            await settle();
            assert.equal(
                facade.getSnapshot().state,
                'empty',
                `${domain} ${role} : vide`
            );
            assert.ok(
                Object.isFrozen(facade.getSnapshot().items),
                `${domain} ${role} : repli gelé`
            );
            assert.equal(
                facade.getSnapshot().items.length,
                0,
                `${domain} ${role} : aucune ligne`
            );
        }
});

test('R-LQ-3 : entrée refusée (R0, type, entier sûr de chemin et de requête) : aucune requête', async (t) => {
    const refused = {
        observatory: {
            inspect: [{ instrumentId: 'pas-un-uuid' }],
            browse: [
                { siteCode: '..' },
                { siteCode: 'a%2Fb' },
                { siteCode: 'site', limit: 2 ** 53 },
            ],
            history: [
                { instrumentId: UUID, page: 2 ** 53 },
                { instrumentId: UUID, page: Number('9007199254740993') },
                { instrumentId: UUID, page: 1e21 },
            ],
        },
        'equipment-hire': {
            inspect: [{ rentalRef: 2 ** 53 }, { rentalRef: '7' }],
            browse: [{ depotCode: '..' }, { depotCode: 'a;b' }],
            history: [{ page: 2 ** 53 }, { page: 1e21 }],
        },
    };
    let seen = 0;
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [role, model] of Object.entries(entityReads(domain))) {
            const { query, Facade } = await renderedRead(t, model);
            for (const partial of refused[domain][role]) {
                const input = { ...validInput(query), ...partial };
                assert.deepEqual(
                    Object.keys(input).sort(),
                    Object.keys(validInput(query)).sort(),
                    `${domain} ${role} : champs de l'entrée`
                );
                const { socle, calls } = fakeSocle();
                const facade = new Facade(socle);
                facade.load(input);
                await settle();
                assert.equal(
                    calls.length,
                    0,
                    `${domain} ${role} ${JSON.stringify(partial)} : aucune requête pour une entrée refusée`
                );
                assert.equal(
                    facade.getSnapshot().state,
                    'error',
                    `${domain} ${role} : échec`
                );
                assert.equal(
                    facade.getSnapshot().error.statusCode,
                    0,
                    `${domain} ${role} : statut 0`
                );
                seen++;
            }
        }
    assert.equal(seen, 13);
});

test('R-LQ-4 : dernier appel gagnant, l’appel remplacé est annulé et sans effet', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, Facade } = await renderedRead(
            t,
            entityReads(domain).browse
        );
        const { socle, calls } = fakeSocle();
        const facade = new Facade(socle);
        facade.load(validInput(query));
        facade.load(validInput(query));
        assert.equal(calls.length, 2, `${domain} : deux requêtes`);
        assert.equal(
            calls[0].aborted,
            true,
            `${domain} : l'appel remplacé est annulé`
        );
        await settle();
        assert.equal(
            facade.getSnapshot().state,
            'loading',
            `${domain} : l'abandon de l'appel remplacé ne change pas l'état`
        );
        calls[1].resolve(json(sampleResponse(query)));
        await settle();
        assert.equal(
            facade.getSnapshot().state,
            'success',
            `${domain} : le dernier appel gagne`
        );
        // Réponse déjà reçue d'un appel remplacé (corps en cours de lecture) :
        // sans effet.
        facade.load(validInput(query));
        calls[2].resolve(json(sampleResponse(query)));
        facade.load(validInput(query));
        await settle();
        assert.equal(
            facade.getSnapshot().state,
            'loading',
            `${domain} : la réponse d'un appel remplacé est sans effet`
        );
        assert.equal(
            facade.getSnapshot().value,
            undefined,
            `${domain} : valeur d'un appel remplacé écartée`
        );
    }
});

test('R-LQ-5 : époque de session, valeur d’une autre session écartée, relance au changement', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, Facade } = await renderedRead(
            t,
            entityReads(domain).browse
        );
        const input = validInput(query);
        // Réponse arrivée APRÈS un changement de session : écartée.
        {
            const { socle, session, calls } = fakeSocle();
            const facade = new Facade(socle);
            facade.load(input);
            session.change();
            calls[0].resolve(json(sampleResponse(query)));
            await settle();
            const snapshot = facade.getSnapshot();
            assert.equal(
                snapshot.state,
                'error',
                `${domain} : réponse d'une autre session en échec`
            );
            assert.equal(
                snapshot.value,
                undefined,
                `${domain} : valeur d'une autre session écartée`
            );
            assert.equal(
                snapshot.items.length,
                0,
                `${domain} : aucune ligne d'une autre session`
            );
            assert.equal(
                snapshot.error,
                undefined,
                `${domain} : échec d'une autre session non montré`
            );
        }
        // Valeur résolue, puis changement de session sans abonné : écartée.
        {
            const { socle, session, calls } = fakeSocle();
            const facade = new Facade(socle);
            facade.load(input);
            calls[0].resolve(json(sampleResponse(query)));
            await settle();
            assert.equal(
                facade.getSnapshot().items.length,
                1,
                `${domain} : ligne lue`
            );
            session.change();
            assert.equal(
                facade.getSnapshot().value,
                undefined,
                `${domain} : valeur courante d'une autre session écartée`
            );
            assert.equal(
                facade.getSnapshot().items.length,
                0,
                `${domain} : lignes d'une autre session écartées`
            );
            facade.load(input);
            assert.equal(
                facade.getSnapshot().items.length,
                0,
                `${domain} : lignes retenues d'une autre session écartées`
            );
        }
        // Avec un abonné (React) : un changement de session relance la
        // lecture chargée ; hors connexion, une lecture protégée vaut `idle`.
        {
            const { socle, session, calls } = fakeSocle();
            const facade = new Facade(socle);
            let notified = 0;
            const unsubscribe = facade.subscribe(() => notified++);
            assert.equal(
                session.listeners(),
                1,
                `${domain} : abonnement à la session`
            );
            facade.load(input);
            calls[0].resolve(json(sampleResponse(query)));
            await settle();
            session.change();
            assert.equal(
                calls.length,
                2,
                `${domain} : relance au changement de session`
            );
            assert.equal(
                facade.getSnapshot().state,
                'loading',
                `${domain} : relance en chargement`
            );
            session.change(false);
            assert.equal(
                calls[1].aborted,
                true,
                `${domain} : relance annulée à la déconnexion`
            );
            assert.equal(
                calls.length,
                2,
                `${domain} : aucune requête hors connexion`
            );
            assert.equal(
                facade.getSnapshot().state,
                'idle',
                `${domain} : lecture protégée idle hors connexion`
            );
            assert.ok(notified > 0, `${domain} : abonné notifié`);
            unsubscribe();
            assert.equal(
                session.listeners(),
                0,
                `${domain} : désabonnement de la session`
            );
        }
    }
});

test('R-LQ-6 : un échec efface les lignes ; statut de l’échec', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, Facade } = await renderedRead(
            t,
            entityReads(domain).browse
        );
        const input = validInput(query);
        const { socle, calls } = fakeSocle();
        const facade = new Facade(socle);
        facade.load(input);
        calls[0].resolve(json(sampleResponse(query)));
        await settle();
        facade.reload();
        assert.equal(
            facade.getSnapshot().state,
            'reloading',
            `${domain} : rechargement`
        );
        assert.equal(
            facade.getSnapshot().items.length,
            1,
            `${domain} : lignes gardées pendant le rechargement`
        );
        calls[1].resolve(json({}, 503));
        await settle();
        let snapshot = facade.getSnapshot();
        assert.equal(snapshot.state, 'error', `${domain} : échec`);
        assert.equal(
            snapshot.items.length,
            0,
            `${domain} : un échec efface les lignes`
        );
        assert.equal(
            snapshot.value,
            undefined,
            `${domain} : un échec efface la valeur`
        );
        assert.equal(
            snapshot.error.statusCode,
            503,
            `${domain} : statut HTTP de l'échec`
        );
        // Nouvelle entrée : les lignes de la lecture précédente restent
        // montrées pendant le chargement.
        facade.load(input);
        calls[2].resolve(json(sampleResponse(query)));
        await settle();
        facade.load(input);
        assert.equal(
            facade.getSnapshot().state,
            'loading',
            `${domain} : nouvelle entrée en chargement`
        );
        assert.equal(
            facade.getSnapshot().items.length,
            1,
            `${domain} : lignes retenues pendant le chargement`
        );
        assert.equal(
            facade.getSnapshot().value,
            undefined,
            `${domain} : valeur vidée au changement d'entrée`
        );
        calls[3].resolve(json({}, 404));
        await settle();
        assert.equal(
            facade.getSnapshot().error.statusCode,
            404,
            `${domain} : statut 404`
        );
        // Panne réseau : statut 0.
        facade.load(input);
        calls[4].reject(new TypeError('Failed to fetch'));
        await settle();
        assert.equal(
            facade.getSnapshot().error.statusCode,
            0,
            `${domain} : panne réseau, statut 0`
        );
        // Corps JSON illisible : le statut de la réponse (comme HttpClient).
        facade.load(input);
        calls[5].resolve(
            new Response('{', {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );
        await settle();
        assert.equal(
            facade.getSnapshot().error.statusCode,
            200,
            `${domain} : corps illisible, statut de la réponse`
        );
        // Adresse du service absente : statut 0, aucune requête.
        const missing = fakeSocle({ endpoints: [] });
        const orphan = new Facade(missing.socle);
        orphan.load(input);
        await settle();
        assert.equal(
            missing.calls.length,
            0,
            `${domain} : adresse absente, aucune requête`
        );
        snapshot = orphan.getSnapshot();
        assert.equal(
            snapshot.error.statusCode,
            0,
            `${domain} : adresse absente, statut 0`
        );
    }
});

test('R-LQ-7 : lecture protégée hors connexion : idle, aucune requête', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, Facade } = await renderedRead(
            t,
            entityReads(domain).history
        );
        assert.equal(query.request_policy.authentication.mode, 'host', domain);
        const offline = fakeSocle({ connected: false });
        const facade = new Facade(offline.socle);
        facade.load(validInput(query));
        await settle();
        assert.equal(
            offline.calls.length,
            0,
            `${domain} : aucune requête protégée hors connexion`
        );
        assert.equal(
            facade.getSnapshot().state,
            'idle',
            `${domain} : idle hors connexion`
        );
        // Déconnexion sans abonné après un succès : idle.
        const online = fakeSocle();
        const read = new Facade(online.socle);
        read.load(validInput(query));
        online.calls[0].resolve(json(sampleResponse(query)));
        await settle();
        online.session.change(false);
        assert.equal(
            read.getSnapshot().state,
            'idle',
            `${domain} : idle après la déconnexion`
        );
    }
});

test('R-LQ-8 : démontage : l’appel en cours est annulé, la façade reste utilisable', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, Facade } = await renderedRead(
            t,
            entityReads(domain).inspect
        );
        const input = validInput(query);
        const { socle, calls } = fakeSocle();
        const facade = new Facade(socle);
        facade.load(input);
        facade.dispose();
        assert.equal(
            calls[0].aborted,
            true,
            `${domain} : démontage, appel annulé`
        );
        await settle();
        assert.equal(
            facade.getSnapshot().state,
            'idle',
            `${domain} : démontage, retour à idle`
        );
        facade.load(input);
        calls[1].resolve(json(sampleResponse(query)));
        await settle();
        assert.equal(
            facade.getSnapshot().state,
            'success',
            `${domain} : façade utilisable après le démontage`
        );
        facade.reload();
        facade.dispose();
        assert.equal(
            facade.getSnapshot().state,
            'success',
            `${domain} : démontage d'un rechargement, valeur gardée`
        );
    }
});

test('R-LQ-9 : une relecture demandée pendant un chargement repart, avec la même demande', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, Facade } = await renderedRead(
            t,
            entityReads(domain).inspect
        );
        const { socle, calls } = fakeSocle();
        const facade = new Facade(socle);
        // Rien n'a été lu : rien à relire.
        facade.reload();
        assert.equal(calls.length, 0, `${domain} : aucune requête`);
        facade.load(validInput(query));
        // La réponse en route date d'avant l'écriture qui demande à relire.
        facade.reload();
        assert.equal(calls.length, 2, `${domain} : la lecture repart`);
        assert.equal(calls[0].aborted, true, `${domain} : première annulée`);
        assert.equal(calls[1].aborted, false, `${domain} : seconde en cours`);
        calls[1].resolve(json(sampleResponse(query)));
        await settle();
        assert.equal(facade.getSnapshot().state, 'success', domain);
    }
});
