// Parties sans navigateur de la preuve derrière le relais
// (`check-nginx-relay-browser.mjs`, `relay-browser-profiles.mjs`) : listes
// statiques PAR PROFIL et leur compte, refus d'un nom hors liste, nombre de
// politiques qui portent `form-action 'none'`, contre-mutations sur une copie,
// variantes et coques trouvées dans une racine de preuve (lot 2, étape D,
// commit 13 : la coque React à session). La preuve dans Chromium derrière
// nginx tourne en CI (`check:nginx-relay-browser --mutations`).
import { SERVICE_WORKER_POLICY } from './core/socle-names.mjs';
import assert from 'node:assert/strict';
import {
    mkdir,
    mkdtemp,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
    EXPECTATIONS,
    fromProofRoot,
    relayBrowserTotals,
    runShellBrowserChecks,
} from './check-nginx-relay-browser.mjs';
import { waitHostNetwork, waitReady, withRelay } from './check-nginx-relay.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { EXTERNAL_WORKSPACE_SIGNATURE } from './renderers/application-workspace-renderer.mjs';
import {
    externalCspHeader,
    externalCspMeta,
} from './renderers/external-content-security-policy.mjs';
import {
    FORM_ACTION_MUTATIONS,
    POLICY_MUTATIONS,
    RELAY_BROWSER_CHECKS,
    TRUSTED_TYPES_MUTATIONS,
    formActionSources,
    relayBrowserCheckNames,
    relayCheckRecorder,
    routedSelector,
    weakenDirective,
    weakenFormAction,
} from './relay-browser-profiles.mjs';

const PREFIX = 'ns';
const PROFILES = ['angular-pwa', 'react-spa'];

test('relais prêt sur le document du bundle, jamais sur une redirection', async () => {
    for (const [locale, expected] of [
        [undefined, '/index.html'],
        ['fr', '/fr/index.html'],
        ['en', '/en/index.html'],
    ]) {
        const calls = [];
        await waitReady(8080, locale, async (port, path) => {
            calls.push([port, path]);
            return { status: calls.length === 1 ? 302 : 200 };
        });
        assert.deepEqual(calls, [
            [8080, expected],
            [8080, expected],
        ]);
    }
});

// Lignes de /proc/net/if_inet6 relevées sous Linux pendant `docker run` :
// 80 fixée, c0 provisoire, c8 refusée par le noyau.
const address = (name, flags) =>
    `fe8000000000000008a936fffe509aeb 0f 40 20 ${flags} ${name}\n`;

test('relais prêt une fois fixées les adresses de ses interfaces, jamais avant', async () => {
    const reads = [
        address('br-1', 'c0') + address('veth1', 'c0'),
        address('br-1', '80') + address('veth1', 'c0'),
        address('br-1', '80') + address('veth1', '80'),
    ];
    let count = 0;
    await waitHostNetwork(new Set(), async () => reads[count++]);
    assert.equal(count, 3);
});

test('relais : interface déjà là, adresse refusée ou hôte sans table, aucune attente', async () => {
    for (const table of [
        address('eth0', 'c0'),
        address('eth0', '80') + address('veth1', 'c8'),
        '',
    ]) {
        let count = 0;
        await waitHostNetwork(new Set(['eth0']), async () => {
            count += 1;
            return table;
        });
        assert.equal(count, 1, table);
    }
});

test('relais : adresse jamais fixée, échec nommé et borné', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let count = 0;
    const waiting = waitHostNetwork(new Set(), async () => {
        count += 1;
        queueMicrotask(() => queueMicrotask(() => t.mock.timers.tick(200)));
        return address('veth1', 'c0');
    });
    await assert.rejects(waiting, {
        message: 'réseau de l’hôte non fixé : 1 adresse(s) provisoire(s)',
    });
    assert.equal(count, 50);
});

// Docker est requis pour appeler `withRelay` : ici, l'ordre de ses étapes.
test('relais : interfaces connues relevées avant Docker, réseau fixé avant le navigateur', () => {
    const steps = [
        'await hostAddresses()',
        "'network', 'create'",
        'await waitReady(port, locale)',
        'await waitHostNetwork(known)',
        'await action(',
    ].map((step) => withRelay.toString().indexOf(step));
    assert.ok(steps.every((index) => index > 0));
    assert.deepEqual(
        steps,
        steps.toSorted((left, right) => left - right)
    );
});

test('relais : seule la récupération Docker est rejouée et le refus reste lisible', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'docker-relay-test-'));
    const path = process.env.PATH;
    t.after(async () => {
        process.env.PATH = path;
        await rm(root, { recursive: true, force: true });
    });
    await writeFile(
        join(root, 'docker'),
        `#!/bin/sh
cd "$(dirname "$0")" || exit 1
printf '%s %s\\n' "$1" "$2" >> calls
case "$1" in
    image) exit 1 ;;
    pull)
        if test ! -f pulled; then
            touch pulled
            echo 'registry unavailable' >&2
            exit 1
        fi ;;
    run)
        printf '%s %01000d\\n' 'docker: invalid mount; https://user:valeur-fictive@registry/?token=jeton-fictif' 0 >&2
        exit 125 ;;
esac
`,
        { mode: 0o700 }
    );
    process.env.PATH = root + ':' + path;
    await assert.rejects(
        withRelay(root, 'UPSTREAM', 'http://svc:8000/', () => {
            assert.fail('le navigateur ne doit pas démarrer');
        }),
        (error) => {
            assert.match(error.message, /docker run.*125.*invalid mount/);
            assert.doesNotMatch(error.message, /valeur-fictive|jeton-fictif/);
            assert.ok(error.message.length < 700);
            return true;
        }
    );
    const calls = (await readFile(join(root, 'calls'), 'utf8'))
        .trim()
        .split('\n');
    assert.deepEqual(
        calls.map((line) => line.split(' ')[0]),
        ['image', 'pull', 'pull', 'network', 'run', 'rm', 'network']
    );
    assert.equal(calls[4], 'run --pull=never');
});

test('listes statiques : une par profil, figées, noms uniques, gabarit <kebab> rendu au préfixe', () => {
    assert.ok(Object.isFrozen(RELAY_BROWSER_CHECKS));
    assert.deepEqual(Object.keys(RELAY_BROWSER_CHECKS), PROFILES);
    for (const profile of PROFILES) {
        const checks = RELAY_BROWSER_CHECKS[profile];
        assert.ok(Object.isFrozen(checks), profile);
        assert.equal(new Set(checks).size, checks.length, profile);
        for (const name of [
            '10-trusted-types-on-nginx',
            'sinks-still-blocked',
            'form-action-none',
            'form-dialog-allowed',
        ])
            assert.ok(checks.includes(name), `${profile} ${name}`);
        const names = relayBrowserCheckNames(PREFIX, profile);
        assert.ok(names.every((name) => !name.includes('<kebab>')));
    }
    assert.ok(
        relayBrowserCheckNames(PREFIX, 'angular-pwa').includes(
            `${SERVICE_WORKER_POLICY}-policy-closed`
        )
    );
    // React : ni service worker ni cache ; aucune politique Trusted Types ;
    // le relais est joint.
    assert.deepEqual(
        RELAY_BROWSER_CHECKS['react-spa'].filter((name) =>
            /^8-|sw|cache/.test(name)
        ),
        []
    );
    for (const name of ['trusted-types-closed', 'relay-reachable'])
        assert.ok(RELAY_BROWSER_CHECKS['react-spa'].includes(name), name);
    assert.throws(
        () => relayBrowserCheckNames(PREFIX, 'internal'),
        /profil sans preuve derrière le relais : internal/
    );
    assert.throws(() => routedSelector(undefined), /profil sans preuve/);
    assert.equal(routedSelector('react-spa'), '#app-main > section');
});

test('enregistreur : un nom hors de la liste du profil ou répété arrête la preuve', async () => {
    const { results, check } = relayCheckRecorder(PREFIX, 'angular-pwa');
    await check('cache-security', async () => undefined);
    await check('form-action-none', async () => {
        throw new Error('rouge\nsuite');
    });
    assert.deepEqual(results, {
        'cache-security': 'PASS',
        'form-action-none': 'FAIL rouge',
    });
    await assert.rejects(
        () => check('vérification-inconnue', async () => undefined),
        /vérification non déclarée ou répétée : vérification-inconnue/
    );
    await assert.rejects(
        () => check('cache-security', async () => undefined),
        /vérification non déclarée ou répétée : cache-security/
    );
    // Une vérification Angular n'est pas déclarée pour React.
    const react = relayCheckRecorder(PREFIX, 'react-spa');
    await assert.rejects(
        () => react.check('cache-security', async () => undefined),
        /vérification non déclarée ou répétée : cache-security/
    );
});

// Navigateur factice dont chaque appel échoue : chaque vérification est
// lancée une fois, sous son nom déclaré, et rendue FAIL. Les noms obtenus
// sont EXACTEMENT ceux de la liste statique du profil (le compte en dérive).
test('coque : chaque vérification lancée porte un nom de la liste de son profil, une fois', async () => {
    for (const profile of PROFILES) {
        const broken = () => {
            throw new Error('navigateur factice');
        };
        // `then` absent : la page n'est pas une promesse.
        const page = new Proxy(
            {},
            { get: (_, key) => (key === 'then' ? undefined : broken) }
        );
        const context = {
            addInitScript: async () => undefined,
            newPage: async () => page,
            close: async () => undefined,
        };
        const results = await runShellBrowserChecks(
            { newContext: async () => context },
            'http://127.0.0.1:1',
            { update: broken, stop: broken },
            {
                expectation: {},
                files: [],
                api: '/api/x/',
                prefix: PREFIX,
                profile,
            }
        );
        assert.deepEqual(
            Object.keys(results).sort(),
            [...relayBrowserCheckNames(PREFIX, profile)].sort(),
            profile
        );
        assert.ok(
            Object.values(results).every((value) => value.startsWith('FAIL'))
        );
    }
});

test('form-action : une violation attendue par politique livrée qui porte none, dans les deux profils', () => {
    for (const profile of PROFILES) {
        const header = externalCspHeader(PREFIX, profile);
        const meta = externalCspMeta(PREFIX, profile);
        assert.equal(formActionSources([header, meta]), 2);
        const weak = (policy) =>
            policy.replace("form-action 'none'", "form-action 'self'");
        assert.equal(formActionSources([weak(header), meta]), 1);
        assert.equal(formActionSources([header, weak(meta)]), 1);
        assert.equal(formActionSources([weak(header), weak(meta)]), 0);
    }
    assert.equal(formActionSources([undefined, null]), 0);
    assert.equal(
        formActionSources(["default-src 'self'; form-action 'none' 'self'"]),
        0
    );
});

test('contre-mutations : par profil, critères de mort pris dans la liste statique du profil', () => {
    assert.ok(Object.isFrozen(FORM_ACTION_MUTATIONS));
    assert.deepEqual(
        FORM_ACTION_MUTATIONS.map((mutation) => mutation.sources),
        [['header'], ['meta'], ['header', 'meta']]
    );
    assert.equal(FORM_ACTION_MUTATIONS[2].killedBy, 'form-action-none');
    assert.deepEqual(POLICY_MUTATIONS['angular-pwa'], FORM_ACTION_MUTATIONS);
    assert.deepEqual(POLICY_MUTATIONS['react-spa'], [
        ...FORM_ACTION_MUTATIONS,
        ...TRUSTED_TYPES_MUTATIONS,
    ]);
    assert.equal(TRUSTED_TYPES_MUTATIONS[0].killedBy, 'trusted-types-closed');
    for (const profile of PROFILES) {
        const ids = POLICY_MUTATIONS[profile].map((mutation) => mutation.id);
        assert.equal(new Set(ids).size, ids.length, profile);
        const header = externalCspHeader(PREFIX, profile);
        for (const mutation of POLICY_MUTATIONS[profile]) {
            assert.ok(
                RELAY_BROWSER_CHECKS[profile].includes(mutation.killedBy),
                `${profile} ${mutation.id}`
            );
            if (mutation.stillGreen)
                assert.ok(
                    RELAY_BROWSER_CHECKS[profile].includes(mutation.stillGreen)
                );
            // L'ancre existe une fois dans la politique livrée du profil.
            assert.equal(header.split(mutation.from).length, 2, mutation.id);
        }
    }
});

test('contre-mutation : une seule occurrence affaiblie, sinon arrêt', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'relay-browser-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const once = join(root, 'once.conf');
    await writeFile(
        once,
        `add_header X "${externalCspHeader(PREFIX, 'angular-pwa')}";\n`
    );
    await weakenFormAction(once);
    const text = await readFile(once, 'utf8');
    assert.ok(text.includes("form-action 'self'"));
    assert.ok(!text.includes("form-action 'none'"));
    await assert.rejects(
        () => weakenFormAction(once),
        /contre-mutation form-action : 0 occurrence/
    );
    const twice = join(root, 'twice.html');
    const meta = externalCspMeta(PREFIX, 'angular-pwa');
    await writeFile(twice, `${meta}\n${meta}\n`);
    await assert.rejects(
        () => weakenFormAction(twice),
        /contre-mutation form-action : 2 occurrence/
    );
    const react = join(root, 'react.html');
    await writeFile(react, externalCspMeta(PREFIX, 'react-spa'));
    await weakenDirective(react, TRUSTED_TYPES_MUTATIONS[0]);
    assert.ok((await readFile(react, 'utf8')).endsWith('; trusted-types *'));
    await assert.rejects(
        () => weakenDirective(react, TRUSTED_TYPES_MUTATIONS[0]),
        /contre-mutation trusted-types : 0 occurrence/
    );
});

// Racine de preuve fictive : un produit, ses manifestes, sa conception, ses
// sorties construites et un Chromium. Chaque coque est décrite par
// `[app, profil, session, offline_policy, construite]`.
async function proofRoot(t, apps) {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'relay-root-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    const product = join(root, 'product-a');
    const write = async (path, text) => {
        await mkdir(dirname(join(product, path)), { recursive: true });
        await writeFile(join(product, path), text);
    };
    await write(
        EXTERNAL_WORKSPACE_SIGNATURE.manifest,
        JSON.stringify({ identity: { prefix: PREFIX } })
    );
    for (const [app, profile, session, offline, built] of apps) {
        await write(
            `descriptions/${app}.json`,
            JSON.stringify({
                experiences: [
                    {
                        id: 'web',
                        offline_policy: offline,
                        ...(session ? { session: {} } : {}),
                    },
                ],
            })
        );
        await write(
            `apps/${app}/${SIGNATURE_FILES.appManifest}`,
            JSON.stringify({
                profile,
                experience_id: 'web',
                design_ref: { path: `descriptions/${app}.json` },
            })
        );
        if (built)
            await write(
                `dist/apps/${app}/${profile === 'angular-pwa' ? 'browser/sw.js' : 'index.html'}`,
                ''
            );
    }
    await mkdir(join(root, 'browser', 'chrome'), { recursive: true });
    await writeFile(
        join(root, 'browser', 'chrome', 'chrome-headless-shell'),
        ''
    );
    return root;
}

test('racine de preuve : chaque sortie localisée est découverte dans les deux piles', async (t) => {
    const root = await proofRoot(t, [
        ['a-session', 'angular-pwa', true, 'none', false],
        ['b-shell', 'angular-pwa', false, 'none', false],
        ['c-react', 'react-spa', true, 'none', false],
    ]);
    for (const [app, marker] of [
        ['a-session', 'sw.js'],
        ['b-shell', 'sw.js'],
        ['c-react', 'index.html'],
    ]) {
        for (const locale of ['fr', 'en']) {
            const path = join(
                root,
                'product-a/dist/apps',
                app,
                marker === 'sw.js' ? 'browser' : '',
                locale
            );
            await mkdir(path, { recursive: true });
            await writeFile(join(path, marker), '');
        }
    }
    const { shells } = await fromProofRoot(root);
    assert.deepEqual(
        shells.map(({ locale }) => locale),
        ['en', 'fr', 'en', 'fr', 'en', 'fr']
    );
});

test('racine de preuve : coques Angular et coque React à session trouvées, React sans session écartée', async (t) => {
    const root = await proofRoot(t, [
        ['a-session', 'angular-pwa', true, 'none', true],
        ['b-shell', 'angular-pwa', false, 'none', true],
        ['c-react', 'react-spa', true, 'none', true],
        ['d-react-plain', 'react-spa', false, 'none', true],
    ]);
    const { shells, browser } = await fromProofRoot(root);
    assert.deepEqual(
        shells.map(({ app, variant, profile, prefix, build }) => [
            app,
            variant,
            profile,
            prefix,
            build.slice(root.length),
        ]),
        [
            [
                'product-a/a-session',
                'session:none',
                'angular-pwa',
                PREFIX,
                '/product-a/dist/apps/a-session/browser',
            ],
            [
                'product-a/b-shell',
                'shell:none',
                'angular-pwa',
                PREFIX,
                '/product-a/dist/apps/b-shell/browser',
            ],
            [
                'product-a/c-react',
                'react-spa:session',
                'react-spa',
                PREFIX,
                '/product-a/dist/apps/c-react',
            ],
        ],
        'coques trouvées'
    );
    assert.ok(browser.endsWith('/browser/chrome/chrome-headless-shell'));
    for (const shell of shells)
        assert.equal(EXPECTATIONS[shell.variant].profile, shell.profile);
});

test('racine de preuve : sans build React à session, la preuve s’arrête', async (t) => {
    const root = await proofRoot(t, [
        ['a-session', 'angular-pwa', true, 'none', true],
        ['b-shell', 'angular-pwa', false, 'none', true],
        ['c-react', 'react-spa', true, 'none', false],
    ]);
    await assert.rejects(
        () => fromProofRoot(root),
        /aucune coque construite pour react-spa:session/
    );
});

// Oracles écrits ici : 9 vérifications Angular, 6 React ; 3 contre-mutations
// de politique par coque Angular, 4 par coque React ; une contre-mutation du
// service worker par variante Angular trouvée.
test('comptes dérivés : vérifications et contre-mutations selon le profil de chaque coque', () => {
    const shells = [
        { variant: 'session:none', profile: 'angular-pwa' },
        { variant: 'shell:none', profile: 'angular-pwa' },
        { variant: 'react-spa:session', profile: 'react-spa' },
        { variant: 'react-spa:session', profile: 'react-spa' },
    ];
    assert.deepEqual(
        relayBrowserTotals(shells, true),
        { checks: 30, policy: 14, serviceWorker: 2 },
        'compte des vérifications et contre-mutations'
    );
    assert.deepEqual(
        relayBrowserTotals(shells, false),
        { checks: 30, policy: 0, serviceWorker: 0 },
        'compte sans contre-mutations'
    );
    assert.deepEqual(
        relayBrowserTotals(shells.slice(2), true),
        { checks: 12, policy: 8, serviceWorker: 0 },
        'compte des seules coques React'
    );
});
