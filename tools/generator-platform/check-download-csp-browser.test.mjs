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
    renderDownloadAssets,
    replaceDirective,
} from './check-download-csp-browser.mjs';
import { externalCspHeader } from './renderers/external-content-security-policy.mjs';
import { FIXTURE_PREFIX } from './test-support/application-design-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';

const CSP = externalCspHeader(FIXTURE_PREFIX);
const directive = (csp, name) =>
    csp
        .split('; ')
        .filter((part) => part.startsWith(`${name} `))
        .map((part) => part.slice(name.length + 1));

test('fichiers servis : décodeur et aide RENDUS par domaine, nom attendu en filename*', () => {
    const { served, contents } = renderDownloadAssets();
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
    const page = served.get('/').body;
    assert.match(page, /<script type="module" src="\/app\.js"><\/script>/);
    assert.ok(!/<script>/.test(page), 'aucun script en ligne');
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
    assert.match(
        'aucun enregistrement : observatory (violations : aucune)',
        sandbox.cause
    );
    assert.doesNotMatch(
        'aucun enregistrement : observatory (violations : connect-src)',
        sandbox.cause
    );
    assert.match(
        'aucun enregistrement : observatory (violations : connect-src)',
        connect.cause
    );
    assert.doesNotMatch(
        'aucun enregistrement : observatory (violations : aucune)',
        connect.cause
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
