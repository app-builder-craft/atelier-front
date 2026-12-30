import assert from 'node:assert/strict';
import { expect, test as native } from '@playwright/test';

import { controlPage, stable } from './browser-checks.mjs';
import { openFixture } from './fixture.mjs';
import { pageAddress } from './matrix-browser.mjs';
import { readSubject } from './product.mjs';
import { attachJournal } from './writing.mjs';
import { idOf, readExamples } from './read-plan.mjs';

export { expect };
const ref = (operation) =>
    typeof operation === 'string' ? operation : idOf(operation);

export function journeys(app) {
    return native.extend({
        simulation: [
            async ({ browser }, use, info) => {
                const subject = readSubject(app);
                const examples = await readExamples(subject);
                const fixture = await openFixture(browser, subject, examples);
                const { page, journey, simulator } = fixture;
                const servir = (operation, answer) => {
                    const id = ref(operation);
                    const example = examples.find(
                        ({ name }) => name === answer.exemple
                    );
                    if (answer.exemple)
                        assert.equal(
                            example?.id,
                            id,
                            'EXEMPLE_NON_LIE ' + answer.exemple
                        );
                    assert.ok(
                        answer.issue === undefined ||
                            answer.issue === 'refus' ||
                            answer.issue === 'coupure',
                        'ISSUE_INVALIDE ' + id
                    );
                    if (answer.issue === 'coupure')
                        assert.ok(
                            !answer.exemple &&
                                answer.statut === undefined &&
                                answer.corps === undefined,
                            'COUPURE_AVEC_REPONSE ' + id
                        );
                    simulator.queue(id, {
                        issue: answer.issue,
                        status: example?.status ?? answer.statut,
                        body: example ? example.body : answer.corps,
                        ...(Object.hasOwn(answer, 'envoi')
                            ? { sent: answer.envoi }
                            : {}),
                        ...(answer.retenir ? { hold: answer.retenir } : {}),
                    });
                };
                const refuser = (operation, answer = {}) => {
                    const id = ref(operation);
                    const candidate = fixture.operations
                        .find((entry) => entry.id === id)
                        ?.responses.find(
                            ({ outcome, status }) =>
                                outcome === 'error' &&
                                status >= 400 &&
                                status < 500
                        );
                    const statut = answer.statut ?? candidate?.status;
                    assert.ok(
                        answer.exemple || statut,
                        'STATUT_REFUS_REQUIS ' + id
                    );
                    servir(operation, { ...answer, statut });
                };
                const ouvrir = async (id, params) => {
                    const target = subject.pages.find(
                        (entry) => entry.id === id
                    );
                    assert.ok(target, 'PAGE_INCONNUE ' + id);
                    const path = pageAddress(
                        target,
                        examples,
                        fixture.operations,
                        params
                    );
                    await page.goto(journey.at(path));
                    await expect(page).toHaveURL(
                        (url) => url.origin + url.pathname === journey.at(path)
                    );
                };
                const verifierVisuel = async () => {
                    await stable(page);
                    const warnings = [];
                    await controlPage(page, {
                        locale: subject.locale,
                        checkKeyboard: false,
                        warnings,
                    });
                    for (const description of new Set(warnings))
                        info.annotations.push({
                            type: 'pages-warning',
                            description,
                        });
                };
                const appels = (operation) =>
                    simulator.calls
                        .filter(({ id }) => !operation || ref(operation) === id)
                        .map(({ id, body, params, query, status }) =>
                            structuredClone({ id, body, params, query, status })
                        );
                try {
                    await use({
                        page,
                        connecter: fixture.connect,
                        preparerDeconnexion: () => journey.prepareLogout(),
                        ouvrir,
                        verifierVisuel,
                        servir,
                        refuser,
                        appels,
                    });
                    await expect.poll(() => simulator.pending).toBe(0);
                    await fixture.finish();
                    await attachJournal(native, info, fixture.journal);
                } finally {
                    await journey.dispose();
                }
            },
            { auto: true },
        ],
        page: async ({ simulation }, use) => use(simulation.page),
        connecter: async ({ simulation }, use) => use(simulation.connecter),
        preparerDeconnexion: async ({ simulation }, use) =>
            use(simulation.preparerDeconnexion),
        ouvrir: async ({ simulation }, use) => use(simulation.ouvrir),
        verifierVisuel: async ({ simulation }, use) =>
            use(simulation.verifierVisuel),
        servir: async ({ simulation }, use) => use(simulation.servir),
        refuser: async ({ simulation }, use) => use(simulation.refuser),
        appels: async ({ simulation }, use) => use(simulation.appels),
    });
}
