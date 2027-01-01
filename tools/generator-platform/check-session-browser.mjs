#!/usr/bin/env node
// Lot 2, étape D, commit 14 : preuves de SORTIE du socle dans les deux piles,
// dans un NAVIGATEUR RÉEL (v3 V3.7.7, V3.7.10 ; v4 V4.7 ; v1 § 12.14 ligne
// 10). Pour chaque pile, un produit du banc créé et publié par les COMMANDES
// de l'atelier (session, commandes, lecture, plans et compositions de chaque
// page), des pages de RÉFÉRENCE écrites dans la zone libre de l'interface par
// la seule API publique du socle ; puis, avec les outils du produit
// (dépendances liées) : vérification de types et `lint` de l'interface,
// construction de production de la coque (page de référence ACCEPTÉE).
// Le build est servi par le relais nginx rendu par SA coque (image épinglée,
// en-têtes et politique réels), qui joint le faux serveur du banc sur l'hôte.
// Cas S1 à S14 (`proof-support/session-browser-scenarios.mjs`) : Chromium
// pour tous ; S5, S5-b et S5 bis aussi dans Firefox et WebKit (S5-b et S5 bis
// sont des MESURES, écrites telles quelles). Une ligne par cas et par moteur ;
// rc 1 au moindre échec, ou si le nombre de résultats diffère du compte
// dérivé des listes statiques.
// Piles : Angular sur le domaine observatory, React sur equipment-hire (les
// deux formes de la fixture). Données fictives ; aucune adresse réelle.
// Le défi avant session a ses propres produits, un par témoin et par pile.
// Leur parcours ne passe pas par le relais : `--journeys challenge` se joue
// sans Docker. Ses cas sont ceux de `check:frame` : ils lisent le produit. Un
// témoin sans session y joue sa part, un témoin cassé exprès y est refusé, et
// les produits à connexion directe du premier parcours les jouent aussi.
// Usage : node tools/generator-platform/check-session-browser.mjs
//           [--engines chromium,firefox,webkit] [--stacks angular-pwa,react-spa]
//           [--journeys session,challenge] [--witnesses nested,root,account]
import assert from 'node:assert/strict';
import {
    cp,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import { sealedProductPrefix } from './core/application-workspace-root.mjs';
import { signatureName } from './core/atelier-signature.mjs';
import { queryExecutionModelPath } from './core/external-publication-paths.mjs';
import { relayEnvshPath } from './core/external-application-paths.mjs';
import { sampleResponse } from './core/list-query-conformance.mjs';
import {
    DOCUMENT_TITLE_ID,
    SOCLE_QUERIES_DIR,
    socleRoot,
} from './core/socle-names.mjs';
import { stage, withRelay } from './check-nginx-relay.mjs';
import {
    ALL_ENGINE_CASES,
    CHROMIUM_CASES,
    MEASURES,
    NOT_PLAYED,
    capturedRecord,
    sessionCases,
} from './proof-support/session-browser-scenarios.mjs';
import {
    startBackend,
    startOtherOrigin,
} from './proof-support/session-browser-backend.mjs';
import { assertBootBeforeApplication } from './proof-support/session-browser-boot.mjs';
import { assertLoginLanguageAndScheme } from './proof-support/session-browser-languages.mjs';
import {
    referenceMessages,
    referencePages,
} from './proof-support/session-browser-pages.mjs';
import {
    casesOf,
    playChallenge,
    playFrame,
} from './proof-support/session-browser-challenge.mjs';
import { frameReport } from './proof-support/frame-report.mjs';
import { frameSubject } from './proof-support/frame-subject.mjs';
import { REVOCATION_CASES } from './proof-support/session-browser-revocation.mjs';
import { tabSessionKey } from './renderers/angular-application-session-renderer.mjs';
import { EXTERNAL_CSP_HEADER_PATH } from './renderers/external-content-security-policy.mjs';
import {
    RELAY_FILES,
    relayServiceTable,
} from './renderers/external-relay-renderer.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';
import { BREAKS, breakFrame } from './test-support/frame-breaks.mjs';
import { linkDependencies, nxTarget } from './test-support/native-product.mjs';
import { createReactStackProduct } from './test-support/react-stack-runtime.mjs';
import {
    CHALLENGE_APP,
    createChallengeProduct,
    createPlainProduct,
} from './test-support/session-challenge-product.mjs';
import { bindSessionProtocols } from './core/session-protocol.mjs';
import { contractPath } from './test-support/session-client-fixture.mjs';

export const STACKS = Object.freeze([
    Object.freeze({ profile: 'angular-pwa', domain: 'observatory' }),
    Object.freeze({ profile: 'react-spa', domain: 'equipment-hire' }),
]);
export const ENGINES = Object.freeze(['chromium', 'firefox', 'webkit']);
export const JOURNEYS = Object.freeze(['session', 'challenge']);
// Formes du défi (`test-support/session-challenge-fixture.mjs`), puis une
// application sans session.
export const WITNESSES = Object.freeze(['nested', 'root', 'account', 'plain']);
// Une casse par cas, pour qu'un seul produit les montre toutes ; le refus nomme
// chaque geste perdu, et lui seul.
export const BROKEN = Object.freeze([
    'durée du code tue',
    'renvoi oublié',
    'annuler oublié',
    'groupe sans état',
    'expiration non dite',
    'langues retirées',
    // Deux fautes du code : elles n'accusent aucun de ces gestes.
    'erreur au clic',
    'ressource étrangère',
]);
// Deux dessins permis, joués seuls : une casse arrêterait leur essai avant la
// fin, et ce qu'on leur reprocherait ensuite ne se verrait pas.
export const ALLOWED = Object.freeze([
    'déconnexion rangée',
    'apparence rangée',
]);
// Entrée d'étape « renouveler » de la fixture (mêmes champs dans les deux
// domaines).
const ROTATE_INPUT = Object.freeze({
    current_secret: 'ancien',
    next_secret: 'nouveau',
    confirmation: 'nouveau',
});
// Le relais (conteneur) joint le faux serveur sur l'hôte. Sous Linux (CI),
// la passerelle de Docker joint une écoute sur toutes les interfaces ; sur le
// Mac, Docker Desktop joint l'interface locale.
export const BACKEND_HOST =
    process.platform === 'linux' ? '0.0.0.0' : '127.0.0.1';
const RELAY_ARGS = Object.freeze([
    '--add-host=host.docker.internal:host-gateway',
]);

// Compte attendu, DÉRIVÉ des listes statiques : par pile, les cas de
// Chromium, puis les cas de tous les moteurs, dans chaque moteur.
export const LANGUAGE_CASES = Object.freeze([
    'boot-fr',
    'boot-en',
    'login-language-and-scheme',
]);

export const expectedResults = (
    stacks,
    engines,
    journeys = JOURNEYS,
    witnesses = WITNESSES
) =>
    stacks.length *
    ((journeys.includes('session')
        ? (engines.includes('chromium')
              ? CHROMIUM_CASES.length +
                LANGUAGE_CASES.length +
                // La connexion directe, sans puis avec révocation.
                2 * casesOf('direct').length +
                REVOCATION_CASES.length
              : 0) +
          ALL_ENGINE_CASES.length * engines.length
        : 0) +
        (journeys.includes('challenge') && engines.includes('chromium')
            ? witnesses.reduce(
                  (count, shape) =>
                      count +
                      casesOf(shape === 'plain' ? 'none' : 'code').length +
                      (shape === 'account' ? 2 : 0),
                  0
              )
            : 0));

// Produit d'une pile : créé, pages de référence écrites, contrôles natifs de
// la page de référence (types, lint, construction).
export async function prepareStack(
    parent,
    { profile, domain },
    revoke = false,
    { editInputs, editPages, messages } = {}
) {
    const data = await createApplicationSessionFixture({ domain });
    const product = await createReactStackProduct(
        parent,
        domain,
        profile,
        { ...referenceMessages(Object.keys(data.enterInput)), ...messages },
        revoke,
        undefined,
        editInputs
    );
    const app = product.appName;
    try {
        const design = JSON.parse(
            await readFile(
                join(
                    product.root,
                    `descriptions/session-${domain}/application-design.json`
                ),
                'utf8'
            )
        );
        const catalog = JSON.parse(
            await readFile(join(product.root, design.texts.catalog_uri), 'utf8')
        );
        const title = catalog.messages[DOCUMENT_TITLE_ID];
        const localizedTitles = { [catalog.source_locale]: title.source };
        for (const locale of catalog.target_locales)
            localizedTitles[locale] = title.translations[locale].message;
        await bindSessionProtocols(design, (path) =>
            readFile(join(product.root, path))
        );
        const config = sessionRenderConfiguration(
            design,
            design.experiences[0]
        );
        assert.equal(Boolean(config.logout_operation_ref), revoke);
        const files = referencePages({
            profile,
            app,
            pages: product.pages,
            enterInput: data.enterInput,
            rotateInput: ROTATE_INPUT,
        });
        await editPages?.({ product, files });
        for (const [path, content] of Object.entries(files))
            await writeFile(join(product.root, path), content);
        await linkDependencies(product.root);
        const native = [];
        for (const [project, target] of [
            [`${app}-interface`, 'lint'],
            ...(profile === 'react-spa'
                ? [[`${app}-interface`, 'typecheck']]
                : []),
            [app, 'build:production'],
        ]) {
            const result = await nxTarget(
                product.root,
                project,
                target,
                target === 'build:production'
                    ? ['--exclude-task-dependencies=false']
                    : []
            );
            native.push(`${project}:${target} rc=${result.code}`);
            assert.equal(
                result.code,
                0,
                `${profile} ${project}:${target} rouge :\n${result.output.slice(-3000)}`
            );
        }
        const contract = JSON.parse(
            await readFile(join(product.root, contractPath(domain)), 'utf8')
        );
        const [queryId] = (
            await readdir(join(product.root, socleRoot(app), SOCLE_QUERIES_DIR))
        ).sort();
        const model = JSON.parse(
            await readFile(
                join(product.root, queryExecutionModelPath(app, queryId)),
                'utf8'
            )
        );
        const prefix = await sealedProductPrefix(product.root);
        const table = relayServiceTable(config, prefix);
        assert.equal(table.length, 1, 'un seul service relayé attendu');
        return {
            profile,
            domain,
            sourceLocale: catalog.source_locale,
            localizedTitles,
            app,
            root: product.root,
            native,
            logos: await Promise.all(
                ['light', 'dark'].map(async (mode) => [
                    '/' +
                        catalog.source_locale +
                        (mode === 'light' ? '/logo.svg' : '/logo-dark.svg'),
                    await readFile(
                        join(product.root, design.theme.logo[mode + '_uri'])
                    ),
                ])
            ),
            config,
            contract,
            catalogue: sampleResponse(model.queries[0]),
            fixture: {
                ...(config.menu.actions_pointer
                    ? {
                          examplePages: design.pages.filter((page) =>
                              design.experiences[0].page_ids.includes(page.id)
                          ),
                      }
                    : {}),
                sessionResult: data.sessionResult,
                wireResponse: data.wireResponse,
                commandResult: data.commandResult,
                enterInput: data.enterInput,
            },
            prefix,
            table,
            key: tabSessionKey(prefix, app),
            build: join(
                product.root,
                'dist/apps',
                app,
                ...(profile === 'angular-pwa' ? ['browser'] : [])
            ),
            relay: await readRelayFiles(product.root, app, prefix),
        };
    } finally {
        await rm(data.root, { recursive: true, force: true });
    }
}

// Borne de l'enregistrement de l'onglet, lue dans le socle RENDU du produit.
async function renderedMaxChars(stack) {
    const source = await readFile(
        join(
            stack.root,
            socleRoot(stack.app),
            'src/session/session.projection.ts'
        ),
        'utf8'
    );
    const found = /export const TAB_SESSION_MAX_CHARS = (\d+);/.exec(source);
    assert.ok(found, 'borne de l’enregistrement absente du socle rendu');
    return Number(found[1]);
}

// Les scénarios de référence commencent dans la langue source, même si
// le moteur enverrait en-US par défaut. Les URL explicites restent prioritaires.
export function sessionBrowser(browser, locale) {
    return {
        newContext: (options) => browser.newContext({ locale, ...options }),
    };
}

export async function readRelayFiles(root, app, prefix) {
    const owned = (path) => readFile(join(root, 'apps', app, path), 'utf8');
    return {
        template: await owned(RELAY_FILES.template),
        headers: await owned(RELAY_FILES.headers),
        envsh: await owned(relayEnvshPath(prefix)),
        csp: await owned(EXTERNAL_CSP_HEADER_PATH),
    };
}

export async function withSessionRelay(stack, backend, play) {
    const root = await realpath(
        await mkdtemp(join(tmpdir(), signatureName('session-browser-')))
    );
    try {
        await stage(root, stack.relay, { prefix: stack.prefix });
        await rm(join(root, 'html'), { recursive: true, force: true });
        await cp(stack.build, join(root, 'html'), { recursive: true });
        return await withRelay(
            root,
            stack.table[0].variable,
            `http://host.docker.internal:${backend.port}/`,
            play,
            {
                prefix: stack.prefix,
                locale: stack.sourceLocale,
                relayArgs: RELAY_ARGS,
            }
        );
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}

// Joue les cas d'une pile derrière son relais ; rend { nom: issue }.
export async function runStack(stack, engines, other) {
    const backend = await startBackend({
        domain: stack.domain,
        contract: stack.contract,
        config: stack.config,
        fixture: stack.fixture,
        catalogue: stack.catalogue,
        host: BACKEND_HOST,
    });
    const results = {};
    try {
        await withSessionRelay(
            stack,
            backend,
            // Ouvrir les pages une fois le réseau du relais stabilisé.
            async (port) => {
                const origin = `http://127.0.0.1:${port}`;
                const playwright = await import('@playwright/test');
                const cases = sessionCases({
                    origin,
                    profile: stack.profile,
                    logos: stack.logos,
                    key: stack.key,
                    backend,
                    logoutLabel: stack.config.logout_label,
                    other: other.origin,
                    menu: stack.config.menu,
                    maxChars: await renderedMaxChars(stack),
                });
                const reconnectPath = stack.config.routes.find(
                    (route) => route.page_id === stack.config.reconnect_page_id
                ).path;
                const languageCases = {
                    'boot-fr': (browser) =>
                        assertBootBeforeApplication(
                            browser,
                            origin,
                            'fr',
                            stack.localizedTitles.fr
                        ),
                    'boot-en': (browser) =>
                        assertBootBeforeApplication(
                            browser,
                            origin,
                            'en',
                            stack.localizedTitles.en
                        ),
                    'login-language-and-scheme': (browser) =>
                        assertLoginLanguageAndScheme(
                            browser,
                            origin,
                            reconnectPath
                        ),
                };
                for (const engine of engines) {
                    const launched = await playwright[engine].launch({
                        headless: true,
                    });
                    try {
                        const browser = sessionBrowser(
                            launched,
                            stack.sourceLocale
                        );
                        const context = {};
                        const names = stack.config.logout_operation_ref
                            ? REVOCATION_CASES
                            : engine === 'chromium'
                              ? [
                                    ...CHROMIUM_CASES,
                                    ...ALL_ENGINE_CASES,
                                    ...LANGUAGE_CASES,
                                ]
                              : [...ALL_ENGINE_CASES];
                        if (
                            engine === 'chromium' &&
                            !stack.config.logout_operation_ref
                        ) {
                            context.record = await capturedRecord(
                                browser,
                                { origin, key: stack.key },
                                'un'
                            );
                            context.stageRecord = await capturedRecord(
                                browser,
                                { origin, key: stack.key },
                                'etape'
                            );
                            context.stageId = stack.config.stages.find(
                                (entry) =>
                                    entry.completion.effect === 'acknowledge'
                            ).id;
                        }
                        for (const name of names) {
                            const label = `${stack.profile} ${engine} ${name}`;
                            try {
                                const outcome = await (
                                    cases[name] ?? languageCases[name]
                                )(browser, context);
                                results[label] =
                                    typeof outcome === 'string'
                                        ? outcome
                                        : 'PASS';
                                if (
                                    MEASURES.includes(name) !==
                                    (typeof outcome === 'string')
                                )
                                    results[label] =
                                        `FAIL mesure attendue de ${name}`;
                            } catch (error) {
                                results[label] =
                                    `FAIL ${String(error.message).split('\n')[0]}`;
                            }
                        }
                    } finally {
                        await launched.close();
                    }
                }
            }
        );
    } finally {
        await backend.close();
    }
    return results;
}

// Produit d'un témoin du défi : socle et coque jugés par les outils natifs,
// construit, puis joué dans Chromium.
async function runChallenge(parent, profile, shape) {
    const label = `${profile} chromium défi-${shape}`;
    const root = join(parent, `challenge-${shape}`);
    const product =
        shape === 'plain'
            ? await createPlainProduct(root, profile)
            : await createChallengeProduct(root, profile, {
                  shape,
                  mode: 'members',
              });
    const native = [];
    const check = async (project, target) => {
        const result = await nxTarget(root, project, target);
        native.push(`${project}:${target} rc=${result.code}`);
        assert.equal(
            result.code,
            0,
            `${label} ${project}:${target} rouge :\n${result.output.slice(-3000)}`
        );
    };
    for (const [project, target] of [
        [`${CHALLENGE_APP}-socle`, 'typecheck'],
        [`${CHALLENGE_APP}-socle`, 'lint'],
        ...(shape === 'plain' ? [] : [[`${CHALLENGE_APP}-socle`, 'test']]),
        [CHALLENGE_APP, 'lint'],
        [`${CHALLENGE_APP}-interface`, 'lint'],
        [CHALLENGE_APP, 'build:production'],
    ])
        await check(project, target);
    console.log(`PASS session-browser/${label} ${native.join(', ')}`);
    return withChromium(async (browser) => {
        const results = await playChallenge(browser, product, label);
        if (shape !== 'account') return results;
        const subject = await frameSubject(product);
        const judged = async (names) => {
            const restores = [];
            for (const name of names)
                restores.unshift(await breakFrame(subject, root, name));
            await check(CHALLENGE_APP, 'build:production');
            const { gestures } = frameReport(
                await playFrame(browser, product, { patience: 10_000 })
            );
            for (const restore of restores) await restore();
            const wanted = names.flatMap((name) => BREAKS[name].gesture ?? []);
            return gestures.sort().join() === wanted.sort().join()
                ? 'PASS'
                : `FAIL refus : ${gestures.join(', ')}`;
        };
        return {
            ...results,
            [`${label} dessins permis`]: await judged(ALLOWED),
            [`${label} interface cassée`]: await judged(BROKEN),
        };
    });
}

export async function withChromium(play) {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ headless: true });
    try {
        return await play(browser);
    } finally {
        await browser.close();
    }
}

function option(name, all) {
    const index = process.argv.indexOf(name);
    if (index < 0) return [...all];
    const values = (process.argv[index + 1] ?? '').split(',');
    assert.ok(
        values.length > 0 && values.every((value) => all.includes(value)),
        `${name} : ${values}`
    );
    return values;
}

async function main() {
    const engines = option('--engines', ENGINES);
    const profiles = option(
        '--stacks',
        STACKS.map((stack) => stack.profile)
    );
    const stacks = STACKS.filter((stack) => profiles.includes(stack.profile));
    const journeys = option('--journeys', JOURNEYS);
    const witnesses = option('--witnesses', WITNESSES);
    const parent = await realpath(
        await mkdtemp(join(tmpdir(), signatureName('session-products-')))
    );
    const other = await startOtherOrigin();
    const results = {};
    try {
        for (const { profile } of stacks) {
            if (
                !journeys.includes('challenge') ||
                !engines.includes('chromium')
            )
                break;
            const products = await mkdtemp(join(parent, 'challenge-'));
            for (const shape of witnesses)
                Object.assign(
                    results,
                    await runChallenge(products, profile, shape)
                );
        }
        for (const spec of journeys.includes('session') ? stacks : []) {
            const stack = await prepareStack(parent, spec);
            console.log(
                `PASS session-browser/${spec.profile} page de référence acceptée : ${stack.native.join(', ')}`
            );
            Object.assign(results, await runStack(stack, engines, other));
            const direct = ({ root, app }, kind) =>
                withChromium((browser) =>
                    playChallenge(
                        browser,
                        { productRoot: root, app },
                        `${spec.profile} chromium directe${kind}`
                    )
                );
            if (engines.includes('chromium'))
                Object.assign(results, await direct(stack, ''));
            if (engines.includes('chromium')) {
                const second = await mkdtemp(join(parent, 'revocation-'));
                const declared = await prepareStack(second, spec, true);
                Object.assign(
                    results,
                    await runStack(declared, ['chromium'], other),
                    await direct(declared, '-révoquée')
                );
            }
        }
    } finally {
        await other.close();
        await rm(parent, { recursive: true, force: true });
    }
    let failed = 0;
    for (const [name, outcome] of Object.entries(results)) {
        const status = outcome.startsWith('FAIL')
            ? 'FAIL'
            : outcome.startsWith('MESURE')
              ? 'MESURE'
              : 'PASS';
        if (status === 'FAIL') failed += 1;
        console.log(
            `${status} session-browser/${name}${status === 'PASS' ? '' : ' ' + outcome.replace(/^(FAIL|MESURE) /, '')}`
        );
    }
    for (const [name, reason] of Object.entries(NOT_PLAYED))
        console.log(`NON JOUÉ session-browser/${name} : ${reason}`);
    const expected = expectedResults(stacks, engines, journeys, witnesses);
    const count = Object.keys(results).length;
    console.log(
        `session-browser résultats=${count}/${expected} échecs=${failed}`
    );
    process.exitCode = failed || count !== expected ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
