#!/usr/bin/env node
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { qualifyStyleWiring } from './proof-support/interface-m7-style-wiring.mjs';
import { qualifyStyleOrder } from './proof-support/interface-style-order.mjs';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

import { qualifyFaq } from './proof-support/interface-faq.mjs';
import { provisionBrowser } from '../library-setup/browser-provisioning.mjs';
import {
    planApplicationWorkspace,
    publishApplicationWorkspace,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import { verifyGeneratedTree } from './core/external-application-paths.mjs';
import {
    formatProofStop,
    snapshotTree,
    TOOLS_ROOT,
    workspaceOptions,
} from './test-support/external-application-fixture.mjs';
import {
    confinedNode,
    installRealPackages,
    proofSession,
    record,
    verifyPlanTrees,
    withPublished,
} from './proof-support/external-application-runtime.mjs';
import {
    instrumentProduct,
    qualifyBrowser,
    qualifyMutations,
    qualifySharedSourceRemoval,
    qualifyWeights,
} from './proof-support/external-application-checks.mjs';

import {
    assertNativeCellLabels,
    nativeDocumentFixture,
    reviewCellShells,
    runNativeDocumentCell,
} from './proof-support/external-document-native.mjs';
import {
    publishNativeSessionShell,
    qualifySessionBrowser,
} from './proof-support/external-session-native.mjs';
import { proveNativeActionRequest } from './proof-support/external-action-request-native.mjs';
import { proveNativePageComposition } from './proof-support/external-page-composition-native.mjs';
import { proveNativeListQuery } from './proof-support/external-list-query-native.mjs';
import { proveNativePublication } from './proof-support/external-publication-native.mjs';
import { qualifySocleRefusals } from './proof-support/external-socle-native.mjs';

export { qualifyNodeVersion } from './proof-support/external-application-runtime.mjs';
export { qualifyBrowser, qualifyWeights };

export function parseArgs(argv) {
    const options = {};
    const names = new Map([
        ['--proof-root', 'proofRoot'],
        ['--backend', 'backend'],
        ['--bun-executable', 'bunExecutable'],
    ]);
    for (let index = 0; index < argv.length; index += 1) {
        const key = names.get(argv[index]);
        const value = argv[++index];
        if (!key || options[key] || !value || value.startsWith('--'))
            throw new Error(
                'Arguments de preuve absents, inconnus ou répétés.'
            );
        options[key] = value;
    }
    if (!options.proofRoot || options.proofRoot !== resolve(options.proofRoot))
        throw new Error('--proof-root absolu canonique requis.');
    if (options.backend && !['macos', 'docker'].includes(options.backend))
        throw new Error('Backend non qualifié.');
    return options;
}

export async function main(argv = process.argv.slice(2)) {
    const options = parseArgs(argv);
    const proofStarted = performance.now();
    const session = await proofSession(options);
    const sourceBefore = await snapshotTree(TOOLS_ROOT);
    try {
        // Keep the two single-profile installation oracles, then install A and B
        // independently. No copied node_modules or synthetic certificate.
        for (const profile of ['angular-pwa', 'react-spa']) {
            const installStarted = performance.now();
            const options = workspaceOptions(resolve(session.root, profile), [
                profile,
            ]);
            const plan = await planApplicationWorkspace(options);
            assert.equal(
                (
                    await publishApplicationWorkspace({
                        ...options,
                        expectedPlanId: plan.plan_id,
                    })
                ).status,
                'prepared'
            );
            await installRealPackages(session, plan);
            session.lines.push(
                `installation/${profile} elapsed_ms=${Math.round(performance.now() - installStarted)}`
            );
        }
        const allPlans = [];
        let product;
        let input;
        let plans;
        for (const kind of ['A', 'B']) {
            const installStarted = performance.now();
            const root = resolve(session.root, `product-${kind.toLowerCase()}`);
            const options = workspaceOptions(root);
            const workspace = await planApplicationWorkspace(options);
            assert.equal(
                (
                    await publishApplicationWorkspace({
                        ...options,
                        expectedPlanId: workspace.plan_id,
                    })
                ).status,
                'prepared'
            );
            await installRealPackages(session, workspace);
            session.lines.push(
                `installation/${kind} elapsed_ms=${Math.round(performance.now() - installStarted)}`
            );
            const fixture = await nativeDocumentFixture(root, kind);
            const currentPlans = [];
            const shells = [];
            // Plans relus après TOUTES les cellules du produit (CI #48).
            for (const { shell, plan, receipt } of await reviewCellShells(
                root,
                kind,
                fixture,
                ['angular-pwa', 'react-spa'],
                (profile) => runNativeDocumentCell(session, fixture, profile)
            )) {
                await verifyPlanTrees(plan);
                assertNativeCellLabels(receipt, plan);
                await qualifyFaq(
                    session,
                    plan,
                    `EXT03a/${kind}/${plan.profile}`
                );
                currentPlans.push(plan);
                allPlans.push(plan);
                shells.push(shell);
            }
            if (kind === 'A') {
                await qualifySharedSourceRemoval(
                    session,
                    root,
                    shells.map((shell) => shell.appName),
                    (args) => confinedNode(session, root, args)
                );
            } else {
                // Preserve recovery, mutation, confinement and browser T9–T18.
                const run = (command, args, cwd, prefix = []) => {
                    assert.equal(command, process.execPath);
                    assert.equal(cwd, root);
                    // Libellé stable, sans chemin du laboratoire.
                    const label =
                        args[1] === 'run'
                            ? args[2]
                            : args[0].endsWith('check-workspace.mjs')
                              ? 'workspace-contract'
                              : 'native-compiler';
                    return record(
                        session,
                        `T9-T12/recovery/${label}`,
                        confinedNode(session, root, [...prefix, ...args])
                    );
                };
                await qualifyStyleWiring(session, root, currentPlans);
                for (const [index, shell] of shells.entries()) {
                    const recover = async (observedRun) => {
                        const result = await publishExternalApplicationShell(
                            shell,
                            { run: observedRun }
                        );
                        assert.equal(result.recovered, true);
                    };
                    const plan = currentPlans[index];
                    assert.equal(plan.app_name, shell.appName);
                    await qualifyStyleOrder(session, root, plan, recover, run);
                }
                product = root;
                plans = currentPlans;
                const publicPage = fixture.design.pages.find(
                    (page) => page.access.mode === 'public'
                );
                const protectedPage = fixture.design.pages.find(
                    (page) => page.access.mode === 'authenticated'
                );
                assert.ok(publicPage && protectedPage);
                input = {
                    browserFixture: {
                        // Après navigation, le titre est celui de la route.
                        // La fixture conserve ce libellé dans les deux langues.
                        title: publicPage.title,
                        publicPath: publicPage.path,
                        publicTitle: publicPage.title,
                        protectedPath: protectedPage.path,
                        protectedTitle: protectedPage.title,
                    },
                };
            }
        }
        // X0 : une coque Angular avec session par produit fictif indépendant ;
        // lot 2, étape D, commit 13 : et une coque React à session, construite
        // (servie ensuite par la preuve derrière le relais).
        const sessionShells = [];
        for (const [kind, domain] of [
            ['A', 'observatory'],
            ['B', 'equipment-hire'],
        ]) {
            const started = performance.now();
            const shell = await publishNativeSessionShell(
                session,
                resolve(session.root, `product-${kind.toLowerCase()}`),
                domain
            );
            session.lines.push(
                `X0/${domain} elapsed_ms=${Math.round(performance.now() - started)}`
            );
            for (const plan of [shell.plan, shell.react.plan])
                await qualifyFaq(session, plan, `X0/${domain}/${plan.profile}`);
            // X1 : publications scellées sous plan dans cette coque.
            const publishing = performance.now();
            const published = await proveNativePublication(session, shell);
            shell.plan = withPublished(shell.plan, published);
            session.lines.push(
                `X1/${domain} elapsed_ms=${Math.round(performance.now() - publishing)}`
            );
            // X2 : commande de connexion 2.1 publiée sous plan dans cette coque.
            const commanding = performance.now();
            const command = await proveNativeActionRequest(session, shell);
            shell.plan = withPublished(shell.plan, command);
            session.lines.push(
                `X2/${domain} elapsed_ms=${Math.round(performance.now() - commanding)}`
            );
            // X3 : plan et composition de la page Connexion, sur la commande X2.
            const composing = performance.now();
            const composition = await proveNativePageComposition(
                session,
                shell
            );
            shell.plan = withPublished(shell.plan, composition);
            session.lines.push(
                `X3/${domain} elapsed_ms=${Math.round(performance.now() - composing)}`
            );
            // X5 : lecture publiée, puis plan et composition de la page à
            // lecture (C3a, C3b, C4), sur l'état laissé par X3.
            const reading = performance.now();
            const read = await proveNativeListQuery(session, shell);
            shell.plan = withPublished(shell.plan, read);
            session.lines.push(
                `X5/${domain} elapsed_ms=${Math.round(performance.now() - reading)}`
            );
            sessionShells.push(shell);
            allPlans.push(shell.plan, shell.react.plan);
        }
        await session.save();
        const instrumentation = await instrumentProduct(
            session,
            product,
            input.browserFixture
        );
        for (const plan of plans) {
            await qualifyMutations(session, product, plan);
            // Lot 2, étape D, commit 14 : refus du socle séparé, deux piles.
            await qualifySocleRefusals(session, product, plan);
        }
        await qualifyWeights(session, product);
        const browser = await provisionBrowser({
            policy: session.policy,
            backend: session.backend,
            cacheRoot: resolve(session.root, 'browser-cache'),
            extractionRoot: resolve(session.root, 'browser'),
        });
        session.lines.push(
            `browser=${session.policy.browser.distribution}/${session.policy.browser.version}`
        );
        await qualifyBrowser(session, product, plans, browser);
        await verifyGeneratedTree(instrumentation.proof, instrumentation.files);
        await rm(instrumentation.proof, { recursive: true });
        await qualifySessionBrowser(session, sessionShells, browser);
        for (const plan of allPlans) await verifyPlanTrees(plan);
        assert.deepEqual(
            await snapshotTree(TOOLS_ROOT),
            sourceBefore,
            'L’atelier a changé pendant la preuve'
        );
        session.lines.push(
            `native-proof elapsed_ms=${Math.round(performance.now() - proofStarted)}`,
            'PASS real-native-shells-and-mutants',
            'PASS EXT03a four document/native cells A+B Angular+React; no PWA or backend claim',
            'PASS lot 2 socle refusals Angular+React on installed product B: socle file modified or added, interface relative import of coque or socle, deep alias import (TS2307 by the compiler; React interface typecheck too)',
            'PASS X0 two fictitious Angular session shells and two React session shells via create-app --target-root, built by their native controls; no business page or backend claim',
            'PASS X1 sealed publications under reviewed plans in both session shells; hand-added file and forged registry refused',
            'PASS X2 action-request 2.1 login command published under reviewed plan in both session shells, compiled by product tools; stale plan refused; no business page or backend claim',
            'PASS X3 login page execution plan and composition published under reviewed plans in both session shells, consuming the X2 command, compiled by product tools; no backend claim',
            'T19–T28 restent non qualifiés.'
        );
        await session.save();
        process.stdout.write(
            `Preuve shells terminée : ${session.root}/report.txt\n`
        );
    } catch (error) {
        session.lines.push(formatProofStop(error));
        await session.save();
        throw error;
    }
}

if (
    process.argv[1] &&
    pathToFileURL(process.argv[1]).href === import.meta.url
) {
    main().catch((error) => {
        process.stderr.write(`${formatProofStop(error)}\n`);
        process.exitCode = 1;
    });
}
