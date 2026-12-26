// Preuve en navigateur derrière le relais (`check-nginx-relay-browser.mjs`),
// PAR PROFIL de coque (lot 2, étape D, commit 13 ; v1 § 12.5) : la liste
// STATIQUE des vérifications de chaque profil, l'élément routé qui dit que
// l'appli est rendue, les contre-mutations des politiques livrées et les
// sondes communes aux deux profils (`form-action`) ou propres à React
// (aucune politique Trusted Types ; relais joint par les chemins de même
// origine).
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

import {
    FRAME_CONTENT_ID,
    SERVICE_WORKER_POLICY,
} from './core/socle-names.mjs';
import { productForms } from './core/product-identity.mjs';

export const READY_TIMEOUT_MS = 15_000;
// Attente après la dernière violation attendue : une violation de plus serait
// rapportée dans ce délai.
const SETTLE_MS = 500;

// Liste STATIQUE des vérifications de chaque profil : gabarits de noms, dont
// `<kebab>` est la seule partie rendue (forme du préfixe du produit). Le compte
// attendu en dérive ; il ne se déduit jamais des résultats obtenus.
export const RELAY_BROWSER_CHECKS = Object.freeze({
    'angular-pwa': Object.freeze([
        '10-trusted-types-on-nginx',
        '8-service-worker-registered',
        '8-reload-new-document',
        `${SERVICE_WORKER_POLICY}-policy-closed`,
        'sinks-still-blocked',
        'cache-security',
        '8-offline-document',
        'form-action-none',
        'form-dialog-allowed',
    ]),
    // React : ni service worker ni politique Trusted Types (`'none'`).
    'react-spa': Object.freeze([
        '10-trusted-types-on-nginx',
        'trusted-types-closed',
        'sinks-still-blocked',
        'relay-reachable',
        'form-action-none',
        'form-dialog-allowed',
    ]),
});

const checksOf = (profile) => {
    if (!Object.hasOwn(RELAY_BROWSER_CHECKS, profile ?? ''))
        throw new Error(`profil sans preuve derrière le relais : ${profile}`);
    return RELAY_BROWSER_CHECKS[profile];
};

export const relayBrowserCheckNames = (prefix, profile) =>
    checksOf(profile).map((name) =>
        name.replace('<kebab>', productForms(prefix).kebab)
    );

// Élément routé : l'appli est rendue quand il est présent. Angular : le
// premier enfant d'app-root est le router-outlet, caché ; React à session :
// la page est le premier niveau du contenu de la coque.
const ROUTED = Object.freeze({
    'angular-pwa': 'app-root router-outlet + *',
    'react-spa': `#${FRAME_CONTENT_ID} > section`,
});
export const routedSelector = (profile) => {
    checksOf(profile);
    return ROUTED[profile];
};

// Enregistreur des vérifications d'une coque : un nom hors de la liste
// statique de son profil, ou une vérification lancée deux fois, arrête la
// preuve ; le compte attendu ne peut donc pas être contourné.
export function relayCheckRecorder(prefix, profile) {
    const results = {};
    const declared = relayBrowserCheckNames(prefix, profile);
    const check = async (name, run) => {
        if (!declared.includes(name) || Object.hasOwn(results, name))
            throw new Error(`vérification non déclarée ou répétée : ${name}`);
        try {
            await run();
            results[name] = 'PASS';
        } catch (error) {
            results[name] = `FAIL ${String(error.message).split('\n')[0]}`;
        }
    };
    return { results, check };
}

// Une politique porte-t-elle `form-action 'none'` ? Chaque politique livrée
// (en-tête, balise meta) qui la porte rapporte sa propre violation (CSP3
// §4.2.4) : le nombre attendu de violations en dérive.
const FORM_ACTION_NONE = /(?:^|;)\s*form-action 'none'\s*(?:;|$)/;
export const formActionSources = (policies) =>
    policies.filter((policy) => FORM_ACTION_NONE.test(policy ?? '')).length;

// Contre-mutations d'une directive, sur la COPIE servie (jamais l'arbre du
// dépôt) : `from` → `to` dans l'en-tête nginx, dans la balise meta, ou dans
// les deux. Critères de mort spécifiques ; sous une seule source affaiblie,
// la sonde comportementale reste verte (l'autre bloque : intersection des
// deux politiques).
const FORM_ACTION = Object.freeze({
    directive: 'form-action',
    from: "form-action 'none'",
    to: "form-action 'self'",
});
export const FORM_ACTION_MUTATIONS = Object.freeze([
    Object.freeze({
        id: 'form-action-header',
        ...FORM_ACTION,
        sources: Object.freeze(['header']),
        killedBy: '10-trusted-types-on-nginx',
        stillGreen: 'form-action-none',
    }),
    Object.freeze({
        id: 'form-action-meta',
        ...FORM_ACTION,
        sources: Object.freeze(['meta']),
        killedBy: '10-trusted-types-on-nginx',
        stillGreen: 'form-action-none',
    }),
    Object.freeze({
        id: 'form-action-both',
        ...FORM_ACTION,
        sources: Object.freeze(['header', 'meta']),
        killedBy: 'form-action-none',
    }),
]);
// React : `trusted-types 'none'` ouvert à tout nom dans les DEUX politiques →
// une politique naît, la sonde comportementale rougit.
export const TRUSTED_TYPES_MUTATIONS = Object.freeze([
    Object.freeze({
        id: 'trusted-types-both',
        directive: 'trusted-types',
        from: "trusted-types 'none'",
        to: 'trusted-types *',
        sources: Object.freeze(['header', 'meta']),
        killedBy: 'trusted-types-closed',
    }),
]);
// Contre-mutations des politiques livrées, par profil.
export const POLICY_MUTATIONS = Object.freeze({
    'angular-pwa': FORM_ACTION_MUTATIONS,
    'react-spa': Object.freeze([
        ...FORM_ACTION_MUTATIONS,
        ...TRUSTED_TYPES_MUTATIONS,
    ]),
});

// Affaiblit une directive dans un fichier de la copie : exactement une
// occurrence, sinon la contre-mutation s'arrête (ancre absente ou ambiguë).
export async function weakenDirective(path, { directive, from, to }) {
    const text = await readFile(path, 'utf8');
    const count = text.split(from).length - 1;
    if (count !== 1)
        throw new Error(
            `contre-mutation ${directive} : ${count} occurrence(s) dans ${path}`
        );
    await writeFile(path, text.replace(from, to));
}
export const weakenFormAction = (path) => weakenDirective(path, FORM_ACTION);

const settle = (page) =>
    page.evaluate(
        (delay) => new Promise((done) => setTimeout(done, delay)),
        SETTLE_MS
    );

// Sondes `form-action` (décision L10-2 = B), après la vérification 10 et par
// DELTA du tableau de violations du document courant. Le formulaire est créé
// par l'API du DOM (jamais innerHTML : Trusted Types).
// - `form-action-none` : un formulaire POST de MÊME origine soumis par
//   `requestSubmit()` est bloqué (au moins une violation dans le délai, même
//   URL, composant routé présent) ; chaque entrée ajoutée vient de
//   `form-action` ; leur nombre égale celui des politiques livrées qui portent
//   `form-action 'none'` (en-tête servi, balise meta), au moins une.
// - `form-dialog-allowed` : un `<form method="dialog">` dans un `<dialog open>`
//   ferme le dialogue sans aucune violation (HTML : aucune navigation).
export async function runFormActionChecks(
    page,
    check,
    { violations, violationsName, servedHeader, routed }
) {
    await check('form-action-none', async () => {
        // Une vérification 10 rouge s'arrête avant l'affichage : l'application
        // peut encore se rendre à sa connexion, et ce changement d'adresse
        // passerait pour une soumission.
        await page
            .locator(routed)
            .first()
            .waitFor({ timeout: READY_TIMEOUT_MS });
        const href = page.url();
        const before = (await violations()).length;
        const meta = await page
            .locator('meta[http-equiv="Content-Security-Policy"]')
            .getAttribute('content');
        const expected = formActionSources([servedHeader, meta]);
        await page.evaluate(() => {
            const form = document.createElement('form');
            form.setAttribute('method', 'post');
            form.setAttribute('action', '/sonde');
            document.body.appendChild(form);
            form.requestSubmit();
        });
        // Une soumission non bloquée navigue : l'attente échoue (délai ou
        // contexte détruit), puis l'URL nomme la cause.
        const reported = await page
            .waitForFunction(
                ([name, count]) => globalThis[name].length >= count,
                [violationsName, before + Math.max(expected, 1)],
                { timeout: READY_TIMEOUT_MS }
            )
            .then(
                () => true,
                () => false
            );
        if (reported) await settle(page);
        assert.equal(page.url(), href, 'soumission native non bloquée');
        assert.ok(reported, 'violation form-action non rapportée');
        assert.ok((await page.locator(routed).count()) > 0, 'document changé');
        const added = (await violations()).slice(before);
        assert.ok(
            added.every((entry) => entry.startsWith('form-action ')),
            added.join(' | ')
        );
        assert.ok(
            expected >= 1,
            "aucune politique ne porte form-action 'none'"
        );
        assert.equal(added.length, expected);
    });
    await check('form-dialog-allowed', async () => {
        const before = (await violations()).length;
        const open = await page.evaluate(() => {
            const dialog = document.createElement('dialog');
            dialog.setAttribute('open', '');
            const form = document.createElement('form');
            form.setAttribute('method', 'dialog');
            dialog.appendChild(form);
            document.body.appendChild(dialog);
            form.requestSubmit();
            return dialog.open;
        });
        await settle(page);
        assert.equal(open, false, 'dialogue resté ouvert');
        assert.deepEqual((await violations()).slice(before), []);
    });
}

// React, après la vérification 10 :
// - `trusted-types-closed` : AUCUNE politique ne naît (`trusted-types
//   'none'`), ni `default` ni le nom de la politique Angular ;
// - `relay-reachable` (après `sinks-still-blocked`, par DELTA des
//   violations) : la page joint le relais par ses chemins de même origine
//   (GET et POST, `connect-src 'self'`), sans aucune violation.
export async function runReactTrustedTypesCheck(page, check, prefix) {
    await check('trusted-types-closed', async () => {
        const outcome = await page.evaluate(
            (names) =>
                names.map((name) => {
                    try {
                        globalThis.trustedTypes.createPolicy(name, {});
                        return 'created';
                    } catch (error) {
                        return error.name;
                    }
                }),
            ['default', `${productForms(prefix).kebab}sw`]
        );
        assert.deepEqual(outcome, ['TypeError', 'TypeError']);
    });
}

export async function runReactRelayCheck(page, check, { violations, api }) {
    await check('relay-reachable', async () => {
        const before = (await violations()).length;
        const outcome = await page.evaluate(async (base) => {
            const read = await fetch(base + 'ok');
            const echo = await fetch(base + 'echo', {
                method: 'POST',
                body: 'x',
            });
            return [read.status, await read.text(), echo.status];
        }, api);
        assert.deepEqual(outcome, [200, 'ok', 200]);
        assert.deepEqual((await violations()).slice(before), []);
    });
}
