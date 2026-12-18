// Lot 2, étape D, commit 12 : lecture de FICHIER React (téléchargement puis
// enregistrement par l'aide du socle, révocation à 40 s), exécutée sous Node
// (banc `test-support/react-read-harness.mjs`) ; et, pour toutes les
// lectures, les pièces NEUTRES reprises telles quelles du rendu Angular
// (modèles, décodeur, index) et la même aide d'enregistrement.
import assert from 'node:assert/strict';
import test from 'node:test';

import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderReactExternalListQuery } from './renderers/react-external-list-query.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import {
    BINDING,
    expectedUrl,
    fakeDocument,
    fakeSocle,
    fileRead,
    fileResponse,
    readsOf,
    renderedRead,
    settle,
    validInput,
} from './test-support/react-read-harness.mjs';

test('R-LQ-9 : fichier : requête, enregistrement par l’aide du socle, révocation à 40 s', async (t) => {
    const links = fakeDocument(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const revoked = t.mock.method(URL, 'revokeObjectURL', () => undefined);
    const created = t.mock.method(URL, 'createObjectURL', () => 'blob:fixture');
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { query, Facade } = await renderedRead(t, fileRead(domain));
        const input = validInput(query);
        const { socle, calls } = fakeSocle();
        const facade = new Facade(socle);
        facade.save(input);
        assert.equal(
            facade.getSnapshot().state,
            'loading',
            `${domain} : téléchargement`
        );
        const [{ url, init }] = calls;
        assert.equal(
            url,
            expectedUrl(query, input),
            `${domain} : adresse du fichier`
        );
        assert.equal(
            init.headers.Accept,
            query.transport.media_type.toLowerCase(),
            `${domain} : Accept du contrat`
        );
        assert.equal(
            init.operation?.operation_id,
            init.skipAuth ? undefined : query.transport.operation_id
        );
        assert.equal(
            init.skipAuth,
            query.request_policy.authentication.mode === 'omit',
            `${domain} : skipAuth selon la politique`
        );
        const before = links.length;
        calls[0].resolve(fileResponse(query));
        await settle();
        assert.equal(
            facade.getSnapshot().state,
            'success',
            `${domain} : enregistré`
        );
        assert.equal(
            links.length,
            before + 1,
            `${domain} : un lien d'enregistrement`
        );
        assert.equal(links.at(-1).clicks, 1, `${domain} : lien cliqué`);
        assert.equal(
            links.at(-1).download,
            'résumé.bin',
            `${domain} : nom tiré de Content-Disposition`
        );
        assert.equal(links.at(-1).rel, 'noopener', `${domain} : lien noopener`);
        const revocations = revoked.mock.callCount();
        t.mock.timers.tick(39_999);
        assert.equal(
            revoked.mock.callCount(),
            revocations,
            `${domain} : pas de révocation avant 40 s`
        );
        t.mock.timers.tick(1);
        assert.equal(
            revoked.mock.callCount(),
            revocations + 1,
            `${domain} : révocation à 40 s`
        );
        // Type de média faux : refusé, rien n'est enregistré.
        facade.save(input);
        calls[1].resolve(fileResponse(query, 'text/html'));
        await settle();
        assert.equal(
            facade.getSnapshot().state,
            'error',
            `${domain} : type de média faux en échec`
        );
        assert.equal(
            facade.getSnapshot().error.statusCode,
            0,
            `${domain} : type faux, statut 0`
        );
        assert.equal(
            links.length,
            before + 1,
            `${domain} : type faux, rien n'est enregistré`
        );
        // Fichier arrivé après un changement de session : jamais enregistré.
        const late = fakeSocle();
        const other = new Facade(late.socle);
        other.save(input);
        late.session.change();
        late.calls[0].resolve(fileResponse(query));
        await settle();
        assert.equal(
            links.length,
            before + 1,
            `${domain} : fichier d'une autre session jamais enregistré`
        );
        assert.equal(
            other.getSnapshot().state,
            'idle',
            `${domain} : état d'une autre session idle`
        );
        // Statut HTTP de l'échec ; démontage qui annule.
        facade.save(input);
        calls[2].resolve(new Response('', { status: 404 }));
        await settle();
        assert.equal(
            facade.getSnapshot().error.statusCode,
            404,
            `${domain} : statut 404`
        );
        facade.save(input);
        facade.dispose();
        assert.equal(
            calls[3].aborted,
            true,
            `${domain} : démontage, téléchargement annulé`
        );
        assert.equal(
            facade.getSnapshot().state,
            'idle',
            `${domain} : démontage, idle`
        );
        // Fichier protégé hors connexion : aucune requête.
        if (query.request_policy.authentication.mode === 'host') {
            const offline = fakeSocle({ connected: false });
            const blocked = new Facade(offline.socle);
            blocked.save(input);
            assert.equal(
                offline.calls.length,
                0,
                `${domain} : fichier protégé hors connexion, aucune requête`
            );
            assert.equal(
                blocked.getSnapshot().state,
                'idle',
                `${domain} : fichier protégé hors connexion, idle`
            );
        }
    }
    assert.ok(created.mock.callCount() >= 2);
});

// Pièces NEUTRES reprises telles quelles, mêmes fichiers que l'Angular, et
// la même aide d'enregistrement.
test('R-LQ-10 : mêmes fichiers que l’Angular, modèles, décodeur et index identiques', async (t) => {
    const helper = (text) => {
        const start = text.indexOf("// Aide d'enregistrement du socle");
        const end = text.indexOf(
            'setTimeout(() => URL.revokeObjectURL(url), 40_000);\n}',
            start
        );
        assert.ok(start >= 0 && end > start, 'aide présente');
        return text.slice(start, end);
    };
    for (const domain of SESSION_FIXTURE_DOMAINS)
        for (const [role, model] of Object.entries({
            ...(await readsOf(t, domain)),
            retrieve: fileRead(domain),
        })) {
            const react = renderReactExternalListQuery(model, BINDING);
            const angular = renderAngularExternalListQuery(model, BINDING);
            assert.deepEqual(
                Object.keys(react.files).sort(),
                Object.keys(angular.files).sort(),
                `${domain} ${role} : fichiers`
            );
            assert.equal(react.queryId, angular.queryId);
            for (const path of [
                'src/models.ts',
                `src/${react.queryId}.decoder.ts`,
                'src/index.ts',
            ])
                assert.equal(
                    react.files[path],
                    angular.files[path],
                    `${domain} ${role} : ${path} identique`
                );
            const facade = `src/${react.queryId}.facade.ts`;
            assert.doesNotMatch(
                react.files[facade],
                /@angular|rxjs/,
                `${domain} ${role} : aucun import Angular`
            );
            assert.doesNotMatch(
                react.files[`src/${react.queryId}.source.ts`],
                /@angular|rxjs|fetch\(/,
                `${domain} ${role} : la source passe par le transport`
            );
            if (role === 'retrieve')
                assert.equal(
                    helper(react.files[facade]),
                    helper(angular.files[facade]),
                    `${domain} : même aide d'enregistrement`
                );
        }
});
