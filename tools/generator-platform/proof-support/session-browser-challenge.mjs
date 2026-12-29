import * as model from './session-browser-frame-model.mjs';
import { casesOf, playCase } from './frame-cases.mjs';
import { frameService } from './frame-service.mjs';
import { frameSubject } from './frame-subject.mjs';
import { REPORT } from '../test-support/own-pages.mjs';

export { casesOf, CHALLENGE_CASES } from './frame-cases.mjs';

// Joue une application construite. `exact` : le dessin est le modèle de
// l'atelier, jugé aussi sur ce qu'un autre dessin a le droit de changer ;
// `lanes` : cas joués en même temps, chacun dans son contexte.
export async function playFrame(
    browser,
    product,
    { lanes = 1, ...options } = {}
) {
    const subject = await frameSubject(product);
    if (options.exact) subject.faultPage = REPORT;
    const service = frameService(subject);
    service.assertPlayable();
    const names = casesOf(subject.form);
    const played = new Map();
    const next = names.values();
    await Promise.all(
        Array.from({ length: lanes }, async () => {
            for (const name of next)
                played.set(
                    name,
                    await playCase(browser, name, {
                        ...{ subject, service },
                        ...options,
                        model: options.exact ? model : undefined,
                    })
                );
        })
    );
    return { subject, played: names.map((name) => played.get(name)) };
}

// Même jeu sur un témoin de l'atelier ; rend { libellé: issue }.
export async function playChallenge(browser, product, label) {
    const { played } = await playFrame(browser, product, { exact: true });
    return Object.fromEntries(
        played.map(({ name, refusals: [first] }) => [
            `${label} ${name}`,
            first ? `FAIL ${first.gesture} : ${first.cause}` : 'PASS',
        ])
    );
}
