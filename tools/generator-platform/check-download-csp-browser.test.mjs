// Parties sans navigateur de `check-download-csp-browser.mjs` : fichiers
// rendus servis à la page, noms attendus, contre-épreuves de CSP et leur
// remplacement de directive, câblage (script, gate obligatoire, étape du job
// après l'installation de Chromium). La preuve dans Chromium tourne en CI
// (`check:download-csp-browser`, job « E2E smoke (Playwright) »).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parse } from 'yaml';

import { REQUIRED_STANDALONE_SCRIPTS } from '../check-ci-wiring.mjs';
import {
    DOWNLOAD_CSP_MUTANTS,
    DOWNLOAD_FILE_NAMES,
    DOWNLOAD_PROFILES,
    renderDownloadAssets,
    replaceDirective,
} from './check-download-csp-browser.mjs';
import { externalCspHeader } from './renderers/external-content-security-policy.mjs';
import { FIXTURE_PREFIX } from './test-support/application-design-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';

const CSP = externalCspHeader(FIXTURE_PREFIX, 'angular-pwa');
const directive = (csp, name) =>
    csp
        .split('; ')
        .filter((part) => part.startsWith(`${name} `))
        .map((part) => part.slice(name.length + 1));

// Aucun script en ligne (correction A-1 ; CodeQL `js/bad-tag-filter`) : la
// page porte UNE seule balise `<script`, casse et attributs quelconques, et
// c'est le module externe, vide ; ni attribut d'événement, ni URL
// `javascript:`. Aucune expression régulière de balise : la casse est
// neutralisée par `toLowerCase`, les attributs par le compte des ouvertures.
const MODULE_TAG = '<script type="module" src="/app.js"></script>';
function inlineScriptFindings(page) {
    const lower = page.toLowerCase();
    const findings = [];
    const openings = lower.split('<script').length - 1;
    const closings = lower.split('</script').length - 1;
    if (openings !== 1 || closings !== 1)
        findings.push(`balises script : ${openings} ouverture(s)`);
    if (!page.includes(MODULE_TAG)) findings.push('module externe absent');
    if (/\son[a-z]+\s*=/i.test(page)) findings.push('attribut d’événement');
    if (lower.includes('javascript:')) findings.push('URL javascript:');
    return findings;
}

test('fichiers servis : décodeur et aide RENDUS par domaine, nom attendu en filename*', () => {
    const { served, contents } = renderDownloadAssets('angular-pwa');
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const decoder = served.get(`/${domain}/decoder.js`).body;
        assert.ok(decoder.includes("from '/session.js'"), domain);
        assert.ok(!decoder.includes('@fixture/session'), domain);
        const save = served.get(`/${domain}/save.js`).body;
        assert.match(save, /^export function saveDownloadedFile\(/, domain);
        assert.match(save, /URL\.createObjectURL\(/, domain);
        assert.match(save, /\.download = /, domain);
        const file = served.get(`/api/${domain}/file`);
        assert.equal(file.type, contents[domain].media, domain);
        assert.notEqual(file.type, 'text/html', domain);
        assert.ok(
            file.disposition.endsWith(
                `filename*=UTF-8''${encodeURIComponent(DOWNLOAD_FILE_NAMES[domain])}`
            ),
            domain
        );
        assert.equal(served.get(`/api/${domain}/wrong`).type, 'text/html');
        assert.equal(contents[domain].bytes.length, 4096, domain);
    }
    assert.deepEqual(
        inlineScriptFindings(served.get('/').body),
        [],
        'aucun script en ligne'
    );
});

test('aucun script en ligne : le contrôle voit casse, attributs et gestionnaires', () => {
    const page = renderDownloadAssets('angular-pwa').served.get('/').body;
    assert.deepEqual(inlineScriptFindings(page), []);
    // Formes que l'ancienne assertion `/<script>/` laissait passer (A-1,
    // exécuté par le relecteur A), et voisines.
    for (const inline of [
        '<script>alert(1)</script>',
        '<SCRIPT>alert(1)</SCRIPT>',
        '<ScRiPt>alert(1)</sCrIpT>',
        '<script type="module">alert(1)</script>',
        '<script defer>alert(1)</script>',
        '<script\nsrc="/app.js"></script>',
        '<button onclick="alert(1)">x</button>',
        '<a href="JavaScript:alert(1)">x</a>',
    ])
        assert.notDeepEqual(
            inlineScriptFindings(page.replace('</body>', `${inline}</body>`)),
            [],
            inline
        );
    // Le module externe lui-même est exigé, à l'octet.
    assert.notDeepEqual(inlineScriptFindings(page.replace(MODULE_TAG, '')), []);
});

// Lot 2, étape D, commit 13 (v1 § 12.7) : React entre dans la preuve avec sa
// politique. Mêmes fichiers servis, sauf l'aide, extraite de la façade React
// rendue (même texte que l'Angular) ; un profil absent ou inconnu est refusé.
test('deux piles : React servi comme Angular, aide extraite de sa façade, profil obligatoire', () => {
    assert.deepEqual(
        Object.keys(DOWNLOAD_PROFILES),
        ['angular-pwa', 'react-spa'],
        'piles de la preuve du téléchargement'
    );
    const angular = renderDownloadAssets('angular-pwa');
    const react = renderDownloadAssets('react-spa');
    assert.deepEqual([...react.served.keys()], [...angular.served.keys()]);
    for (const [path, entry] of angular.served)
        assert.deepEqual(react.served.get(path), entry, path);
    assert.deepEqual(react.contents, angular.contents);
    for (const profile of [undefined, 'internal'])
        assert.throws(
            () => renderDownloadAssets(profile),
            /profil sans preuve du téléchargement/
        );
    // La politique React, servie à la page, diffère de l'Angular par ses
    // styles et Trusted Types ; témoin et contre-épreuves s'y appliquent.
    const csp = externalCspHeader(FIXTURE_PREFIX, 'react-spa');
    assert.deepEqual(directive(csp, 'style-src'), ["'self'"]);
    assert.deepEqual(directive(csp, 'trusted-types'), ["'none'"]);
    assert.deepEqual(directive(csp, 'img-src'), ["'self' data:"]);
    for (const mutant of DOWNLOAD_CSP_MUTANTS)
        assert.notEqual(mutant.csp(csp), csp, mutant.id);
});

test('noms attendus : un par domaine, non ASCII, différents du repli filename', () => {
    assert.ok(Object.isFrozen(DOWNLOAD_FILE_NAMES));
    assert.deepEqual(Object.keys(DOWNLOAD_FILE_NAMES), [
        ...SESSION_FIXTURE_DOMAINS,
    ]);
    for (const name of Object.values(DOWNLOAD_FILE_NAMES))
        assert.ok(/[^\x20-\x7e]/.test(name), name);
});

test('CSP réelle : témoin img-src sans blob:, ni sandbox, connect-src une fois', () => {
    assert.deepEqual(directive(CSP, 'img-src'), ["'self' data:"]);
    assert.deepEqual(directive(CSP, 'sandbox'), []);
    assert.deepEqual(directive(CSP, 'connect-src'), ["'self'"]);
});

test('contre-épreuves : figées, ids uniques, chacune bloque et change la CSP réelle', () => {
    assert.ok(Object.isFrozen(DOWNLOAD_CSP_MUTANTS));
    const ids = DOWNLOAD_CSP_MUTANTS.map((mutant) => mutant.id);
    assert.deepEqual(ids, ['sandbox-sans-allow-downloads', 'connect-src-none']);
    for (const mutant of DOWNLOAD_CSP_MUTANTS) {
        assert.ok(Object.isFrozen(mutant), mutant.id);
        assert.notEqual(mutant.csp(CSP), CSP, mutant.id);
        assert.ok(mutant.csp(CSP).startsWith(CSP.split('; ')[0]), mutant.id);
    }
    const [sandbox, connect] = DOWNLOAD_CSP_MUTANTS;
    assert.deepEqual(directive(sandbox.csp(CSP), 'sandbox'), [
        'allow-scripts allow-same-origin',
    ]);
    assert.ok(!sandbox.csp(CSP).includes('allow-downloads'));
    assert.deepEqual(directive(connect.csp(CSP), 'connect-src'), ["'none'"]);
    assert.equal(
        connect.csp(CSP),
        CSP.replace("connect-src 'self'", "connect-src 'none'")
    );
    // Correction A-8, B-2 : la cause porte l'état du clic. `sandbox` exige
    // l'aide APPELÉE ; une page dont les scripts ne tournent pas (`aucun`) ou
    // dont la lecture a échoué n'est pas sa cause.
    const message = (violations, click) =>
        `aucun enregistrement : observatory (violations : ${violations}) [clic : ${click}]`;
    assert.match(message('aucune', 'saved:save-observatory'), sandbox.cause);
    for (const [violations, click] of [
        ['aucune', 'aucun'],
        ['aucune', 'refused:save-observatory:InvalidPayloadError'],
        ['aucune', 'saved:save-equipment-hire'],
        ['script-src-elem', 'aucun'],
        ['connect-src', 'saved:save-observatory'],
    ])
        assert.doesNotMatch(
            message(violations, click),
            sandbox.cause,
            `${violations} ${click}`
        );
    assert.match(message('connect-src', 'aucun'), connect.cause);
    for (const [violations, click] of [
        ['aucune', 'aucun'],
        ['connect-src', 'saved:save-observatory'],
        ['aucune', 'saved:save-observatory'],
    ])
        assert.doesNotMatch(
            message(violations, click),
            connect.cause,
            `${violations} ${click}`
        );
});

test('replaceDirective : une directive présente une fois, sinon refus', () => {
    assert.equal(replaceDirective("a 'x'; b 'y'", 'b', "'z'"), "a 'x'; b 'z'");
    assert.throws(() => replaceDirective("a 'x'", 'b', "'z'"), /b : 0 site/);
    assert.throws(
        () => replaceDirective("b 'x'; b 'y'", 'b', "'z'"),
        /b : 2 site/
    );
    assert.throws(() => replaceDirective("ab 'x'", 'b', "'z'"), /b : 0 site/);
    // Un nom qui en prolonge un autre n'est pas la directive.
    assert.equal(
        replaceDirective("b-x 'x'; b 'y'", 'b', "'z'"),
        "b-x 'x'; b 'z'"
    );
});

test('câblage : script exact, gate obligatoire hors check:all, étape de CI', () => {
    const { scripts } = JSON.parse(
        readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
    );
    assert.equal(
        scripts['check:download-csp-browser'],
        'node tools/generator-platform/check-download-csp-browser.mjs --mutations'
    );
    assert.ok(
        REQUIRED_STANDALONE_SCRIPTS.includes('check:download-csp-browser')
    );
    const steps = Object.values(
        parse(
            readFileSync(
                new URL('../../.github/workflows/ci.yml', import.meta.url),
                'utf8'
            )
        ).jobs['e2e-smoke'].steps
    );
    const install = steps.findIndex(
        (step) => step.run === 'bunx playwright install chromium --with-deps'
    );
    const proof = steps.findIndex(
        (step) => step.run === 'bun run check:download-csp-browser'
    );
    assert.ok(install >= 0 && proof > install, 'après le Chromium du job');
    assert.equal(steps[proof].if, undefined, 'jouée à chaque exécution');
    assert.equal(steps[proof]['continue-on-error'], undefined);
});
