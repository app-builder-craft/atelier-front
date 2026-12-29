import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
    mkdir,
    mkdtemp,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

import {
    planApplicationWorkspace,
    publishApplicationWorkspace,
    planExternalApplicationShell,
} from './core/application-workspace.mjs';
import {
    planExternalActionRequest,
    publishExternalActionRequest,
} from './core/external-action-request.mjs';
import {
    planExternalListQuery,
    publishExternalListQuery,
} from './core/external-list-query.mjs';
import {
    planExternalPagePlan,
    publishExternalPagePlan,
} from './core/external-page-plan.mjs';
import {
    planExternalPageComposition,
    publishExternalPageComposition,
} from './core/external-page-composition.mjs';
import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { sha256 } from './core/generation-manifest.mjs';
import { interfaceRoot } from './core/socle-names.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';
import {
    workspaceOptions,
    writePlanRoots,
} from './test-support/external-application-fixture.mjs';
import {
    sessionShellOptions,
    writeExternalActionDefinitions,
    writeExternalQueryDefinition,
    writeExternalSessionDesign,
} from './test-support/external-session-fixture.mjs';
import { prepareAppCatalogs } from './test-support/message-catalog-fixture.mjs';
import { fixtureGit, initFixtureRepo } from '../test-support/fixture-git.mjs';
import { challengeFixture } from './test-support/session-challenge-fixture.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';
import {
    pagesWitness,
    witnessTexts,
    writeWitnessPages,
} from './proof-support/pages-witness.mjs';

import { sourceMutants } from './proof-support/pages-witness.mjs';

const profiles = new Map([
    ['angular-pwa', 'observatory'],
    ['react-spa', 'equipment-hire'],
]);
const run = (root, ...args) =>
    execFileSync('bun', args, { cwd: root, stdio: 'inherit' });

async function publish(plan, apply, options) {
    const { plan_id } = await plan(options);
    await apply(
        { ...options, expectedPlanId: plan_id },
        { run: () => undefined }
    );
}

export async function prepare(root, profile, domain) {
    const options = workspaceOptions(root, [profile]);
    const workspace = await planApplicationWorkspace(options);
    await publishApplicationWorkspace({
        ...options,
        expectedPlanId: workspace.plan_id,
    });
    const challenge =
        profile === 'react-spa'
            ? challengeFixture({ shape: 'nested', mode: 'members' })
            : undefined;
    const input = await writeExternalSessionDesign(
        root,
        domain,
        pagesWitness(domain),
        { challenge }
    );
    const data = await createApplicationSessionFixture({ domain });
    await witnessTexts(input, Object.keys(data.enterInput));
    const shell = sessionShellOptions(input, profile);
    const app = shell.appName;
    await prepareAppCatalogs(root, input.design, [app]);
    run(root, 'install', '--frozen-lockfile', '--ignore-scripts');
    const preview = await planExternalApplicationShell(shell);
    await writePlanRoots(preview);
    const product = {
        workspaceRoot: options.workspaceRoot,
        targetRoot: root,
        appName: app,
    };
    const action = await writeExternalActionDefinitions(root, domain);
    const stages = input.design.experiences[0].session.stages;
    for (const file of [
        ...(!challenge ? [action.enter] : []),
        ...['agree', 'rotate'].map(
            (name) => action.definitions[domain + '-' + name]
        ),
    ])
        await publish(planExternalActionRequest, publishExternalActionRequest, {
            ...product,
            definitionPath: file,
        });
    const query = await writeExternalQueryDefinition(root, domain);
    await publish(planExternalListQuery, publishExternalListQuery, {
        ...product,
        definitionPath: query,
    });
    const uri = 'descriptions/session-' + domain + '/backend.json';
    const bytes = await readFile(join(root, uri));
    const ref = { uri, sha256: sha256(bytes), contract: JSON.parse(bytes) };
    const detail = 'descriptions/session-' + domain + '/queries/detail.json';
    await mkdir(dirname(join(root, detail)), { recursive: true });
    await writeFile(
        join(root, detail),
        JSON.stringify(entityReadDefinitions(ref, domain).inspect)
    );
    await publish(planExternalListQuery, publishExternalListQuery, {
        ...product,
        definitionPath: detail,
    });
    for (const page of [
        ...(!challenge ? [input.entryPage] : []),
        ...stages.map(({ page_id }) =>
            input.design.pages.find(({ id }) => id === page_id)
        ),
        ...input.design.pages.filter(({ loads }) => loads.length),
    ]) {
        await publish(planExternalPagePlan, publishExternalPagePlan, {
            ...product,
            pageId: page.id,
        });
        await publish(
            planExternalPageComposition,
            publishExternalPageComposition,
            { ...product, pageId: page.id }
        );
    }
    await writeWitnessPages(input, profile, app, data, Boolean(challenge));
    run(root, 'run', 'check:workspace');
    run(root, 'x', 'tsc', '-p', 'tsconfig.e2e.json');
    // Le témoin suit le guide : format et lint livrés acceptent ses sources.
    // Prettier ne stabilise certaines chaînes JSX qu'au second passage.
    for (let pass = 0; pass < 2; pass++)
        run(root, 'x', 'prettier', '--write', interfaceRoot(app) + '/src');
    execFileSync(
        process.execPath,
        [
            join(root, 'node_modules/eslint/bin/eslint.js'),
            'src',
            '--max-warnings=0',
        ],
        { cwd: join(root, interfaceRoot(app)), stdio: 'inherit' }
    );
    run(root, 'run', 'test:pages', '--list');
    await checkDecoders(root, app);
    run(root, 'run', 'build', '--output-style=static');
}

export async function checkDecoders(root, app) {
    const path = join(root, 'tmp/pages-preparation');
    await mkdir(path, { recursive: true });
    await writeFile(
        join(path, 'playwright.config.ts'),
        "export default { testDir: '.', outputDir: 'resultats', workers: 1 };"
    );
    await writeFile(
        join(path, 'decodeurs.spec.ts'),
        `import { test, expect } from '@playwright/test';
import { readSubject } from '../../${SIGNATURE_FILES.support}/pages/product.mjs';
import { readExamples, exampleDecoder } from '../../${SIGNATURE_FILES.support}/pages/read-plan.mjs';
import { validateExample } from '../../${SIGNATURE_FILES.support}/pages/read-data.mjs';

test('Exemples valides et rejet localisé par les décodeurs du produit', async () => {
    const subject = readSubject('${app}');
    const examples = await readExamples(subject);
    expect(examples.some((example) => example.reject)).toBe(true);
    for (const example of examples) {
        validateExample(example, await exampleDecoder(subject, example), example.path);
    }
});
`
    );
    try {
        run(
            root,
            'x',
            'playwright',
            'test',
            '--config',
            join(path, 'playwright.config.ts')
        );
    } finally {
        await rm(path, { recursive: true });
    }
}

async function outcome(root) {
    return JSON.parse(
        await readFile(join(root, 'tmp/pages/bilan.json'), 'utf8')
    );
}

async function verify(root) {
    const passages = [];
    let states;
    for (let index = 0; index < 3; index++) {
        const start = performance.now();
        const result = spawnSync('bun', ['run', 'test:pages'], {
            cwd: root,
            stdio: 'inherit',
        });
        const report = await outcome(root).catch((error) => {
            if (error.code === 'ENOENT') return undefined;
            throw error;
        });
        states = report?.states;
        const suites = {};
        const finished = Object.values(report?.finished ?? {}).flat();
        for (const { source, duration } of finished) {
            const suite = source.endsWith('pages.pw.ts')
                ? 'pages'
                : source.endsWith('cadre.pw.ts')
                  ? 'cadre'
                  : 'parcours';
            suites[suite] = (suites[suite] ?? 0) + duration;
        }
        const ok = result.status === 0 && Boolean(report?.ok && states > 0);
        passages.push({
            ok,
            duration: Math.round(performance.now() - start),
            completed: finished.filter(({ status }) => status === 'passed')
                .length,
            due: report?.due.length,
            suites,
        });
        if (!ok)
            throw Object.assign(new Error('PASSAGE_INCOMPLET ' + (index + 1)), {
                summary: { states, passages },
                cause: result.error,
            });
    }
    return {
        states,
        passages,
        maximum: Math.max(...passages.map(({ duration }) => duration)),
    };
}

export async function playPhase(products, phase, play) {
    for (const product of products) {
        if (product.failure) continue;
        try {
            product[phase] = await play(product);
        } catch (error) {
            product.failure = { phase, reason: error.message };
            if (error.summary) product[phase] = error.summary;
            process.stderr.write(
                'BANC ' +
                    product.profile +
                    ' ' +
                    phase +
                    ' : ' +
                    error.message +
                    '\n'
            );
        }
    }
}

async function refuseJourneys(root, profile) {
    run(root, 'run', 'build', '--output-style=static');
    const directory = join(
        root,
        'libs',
        'session-' + profiles.get(profile) + '-interface',
        'src/essais'
    );
    const path = join(directory, 'faq.e2e.ts');
    const good = await readFile(path, 'utf8');
    const operationPath = join(directory, 'operations.e2e.ts');
    const operations = await readFile(operationPath, 'utf8');
    const forged = operations.replace(
        /test\('La fille[\s\S]+$/,
        `test('Preuve inventée', { annotation: { type: 'pages-writing', description: 'exemple' } }, () => { expect(true).toBe(true); });\n`
    );
    assert.notEqual(forged, operations);
    const failures = [
        [
            'question inerte',
            path,
            good,
            good.replace(
                "    await question.press('Enter');",
                '    await expect(question).toBeVisible();'
            ),
            /FAQ_REPONSE_ABSENTE/,
        ],
        [
            'parcours sans assertion',
            path,
            good,
            good.replaceAll(/await expect\(.+\);/g, ''),
            /ASSERTION_PARCOURS_ABSENTE/,
        ],
        [
            'écriture inventée',
            operationPath,
            operations,
            forged,
            /ECRITURE_SANS_PARCOURS .*change/,
        ],
    ];
    for (const [name, file, baseline, variant, reason] of failures) {
        assert.notEqual(variant, baseline);
        try {
            await writeFile(file, variant);
            const result = spawnSync('bun', ['run', 'test:pages'], {
                cwd: root,
                encoding: 'utf8',
                maxBuffer: 8 * 1024 * 1024,
            });
            assert.equal(result.status, 1, name);
            assert.match(result.stdout + result.stderr, reason, name);
            process.stdout.write('REFUS ' + profile + ' ' + name + '\n');
        } finally {
            await writeFile(file, baseline);
        }
    }
}

/** Chaque faute rougit sa page, pour son motif, et aucune autre page. */
export function assertRefusals(mutations, output, finished) {
    const failures = output.split(/^\s*\d+\) /m).slice(1);
    for (const { name, page, reason } of mutations)
        assert.ok(
            failures.some(
                (failure) =>
                    failure.split('\n', 1)[0].includes(page) &&
                    reason.test(failure)
            ),
            'FAUTE_ACCEPTEE ' + name
        );
    const strangers = Object.entries(finished)
        .filter(
            ([title, runs]) =>
                runs.some(({ status }) => status !== 'passed') &&
                !mutations.some(({ page }) => title.includes(page))
        )
        .map(([title]) => title);
    assert.deepEqual(strangers, [], 'PAGE_SAINE_REFUSEE');
}

async function refuseSources(root, profile) {
    const partial = execFileSync(
        'bun',
        ['run', 'test:pages', 'faq.e2e.ts', '--grep', 'FAQ'],
        { cwd: root, encoding: 'utf8' }
    );
    assert.match(partial, /Essai partiel : ne remplace pas la suite entière/);
    await assert.rejects(outcome(root), { code: 'ENOENT' });
    const mutations = await sourceMutants(root, profile, profiles.get(profile));
    try {
        for (const { path, bad } of mutations) await writeFile(path, bad);
        run(root, 'run', 'build', '--output-style=static');
        const result = spawnSync('bun', ['run', 'test:pages'], {
            cwd: root,
            encoding: 'utf8',
            maxBuffer: 32 * 1024 * 1024,
        });
        assert.equal(result.status, 1, 'fautes de page');
        assertRefusals(
            mutations,
            stripVTControlCharacters(result.stdout + result.stderr),
            (await outcome(root)).finished
        );
        for (const { name } of mutations)
            process.stdout.write('REFUS ' + profile + ' ' + name + '\n');
    } finally {
        for (const { path, good } of mutations) await writeFile(path, good);
    }
}

// La restauration passe par la commande unique livrée au produit (lot 9).
async function restored(root) {
    initFixtureRepo(root);
    fixtureGit(root, ['add', '-A']);
    fixtureGit(root, ['commit', '--allow-empty', '-qm', 'test: témoin']);
    run(root, 'run', 'verify');
    const { ok, states } = await outcome(root);
    assert.ok(ok && states > 0, 'RESTAURATION_INCOMPLETE');
    return { states };
}

const phases = {
    preparation: async ({ root, profile, domain }) => {
        await prepare(root, profile, domain);
        return 'ok';
    },
    chrono: ({ root }) => verify(root),
    parcours: async ({ root, profile }) => {
        await refuseJourneys(root, profile);
        return 'ok';
    },
    sources: async ({ root, profile }) => {
        await refuseSources(root, profile);
        return 'ok';
    },
    restauration: ({ root }) => restored(root),
};
// La forge joue les fautes de page puis un passage vert par pile. Le banc
// ajoute les trois passages chronométrés et les fautes de parcours, dont les
// verdicts ont déjà leurs essais unitaires.
const modes = {
    prepare: ['preparation'],
    run: ['chrono'],
    refus: ['parcours', 'sources', 'restauration'],
    forge: ['preparation', 'sources', 'restauration'],
    banc: Object.keys(phases),
};

if (
    process.argv[1] &&
    pathToFileURL(process.argv[1]).href === import.meta.url
) {
    const [mode, given] = process.argv.slice(2);
    assert.ok(
        Object.hasOwn(modes, mode ?? '') && (given || mode === 'forge'),
        'Usage : check-pages.mjs prepare|run|refus|banc <dossier des témoins>, ou forge'
    );
    const directory =
        given ??
        (await mkdtemp(join(await realpath(tmpdir()), 'atelier-pages-')));
    const products = [...profiles].map(([profile, domain]) => ({
        profile,
        domain,
        root: resolve(directory, profile),
        pages: 20,
    }));
    for (const phase of modes[mode])
        await playPhase(products, phase, phases[phase]);
    process.stdout.write(JSON.stringify({ bilan: products }, null, 2) + '\n');
    if (products.some(({ failure }) => failure)) process.exitCode = 1;
    else if (!given) await rm(directory, { recursive: true });
}
