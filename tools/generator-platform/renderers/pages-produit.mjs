import { readFile } from 'node:fs/promises';

import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { composedSession } from '../core/session-protocol.mjs';
import { signInContent } from '../core/sign-in-content.mjs';
import { ROOT_PATH_ALIASES, socleRoot } from '../core/socle-names.mjs';
import { externalCspHeader } from './external-content-security-policy.mjs';

export const PAGES_DEV_PACKAGES = [
    '@playwright/test',
    'axe-core',
    'eslint-plugin-playwright',
];
const SUPPORT = SIGNATURE_FILES.support + '/pages';
export const FAULTS_COMMAND = `node ${SUPPORT}/fautes.mjs`;
export const PAGES_COMMAND = `node ${SUPPORT}/run.mjs`;
const SUPPORT_FILES = [
    'core/session-example.mjs',
    'core/synthesize-contract.mjs',
    'proof-support/browser-network.mjs',
    'proof-support/frame-data.mjs',
    'proof-support/frame-service.mjs',
    'pages-support/browser-checks.mjs',
    'pages-support/frame.mjs',
    'pages-support/session.mjs',
    'pages-support/fixture.mjs',
    'pages-support/journey.mjs',
    'pages-support/journey-policy.mjs',
    'pages-support/writing.mjs',
    'pages-support/writing-inventory.mjs',
    'pages-support/matrix.mjs',
    'pages-support/matrix-browser.mjs',
    'pages-support/product.mjs',
    'pages-support/read-data.mjs',
    'pages-support/read-plan.mjs',
    'pages-support/verdict.mjs',
    'pages-support/setup.mjs',
    'pages-support/simulator.mjs',
    'pages-support/reporter.mjs',
    'product-support/fautes.mjs',
];
export const PAGES_SOURCES = [
    'renderers/pages-produit.mjs',
    'renderers/external-product-layout.mjs',
    'renderers/product-test-imports.mjs',
    ...SUPPORT_FILES,
].map((path) => 'tools/generator-platform/' + path);

export async function faultGuide() {
    const file = new URL('../../../docs/agents/module.md', import.meta.url);
    const sections = (await readFile(file, 'utf8')).split(/(?=^## )/m);
    const heading =
        /^## (Fautes surprises|Cinq règles d’écriture des parcours)$/m;
    return sections.filter((section) => heading.test(section)).join('');
}

export async function renderPagesWorkspace(profiles) {
    const files = await Promise.all(
        SUPPORT_FILES.map(async (path) => {
            const name = path.split('/').at(-1);
            let source = await readFile(
                new URL('../' + path, import.meta.url),
                'utf8'
            );
            if (name === 'read-plan.mjs' && !profiles.includes('angular-pwa'))
                source = source.replace(
                    /^[^\n]*await import\('@angular\/compiler'\);\n/gm,
                    ''
                );
            return [
                SUPPORT + '/' + name,
                source
                    .replaceAll(IMPORTS, "from './$1")
                    .replace('__APP_MANIFEST__', SIGNATURE_FILES.appManifest),
            ];
        })
    );
    return {
        ...Object.fromEntries(files),
        [SUPPORT + '/run.mjs']:
            `import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { journeysIn } from './journey-policy.mjs';
import { applications, playArguments, productRoot, reportPath } from './product.mjs';

rmSync(reportPath, { force: true });
const args = process.argv.slice(2);
const mode = playArguments(args);
try {
    if (mode === 'list')
        for (const { app } of applications()) await journeysIn(productRoot, app);
    execFileSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...args], { stdio: 'inherit' });
} catch (error) {
    if (!error.status) console.error(error.message);
    process.exitCode = error.status || 1;
} finally {
    if (mode === 'partial') console.log('Essai partiel : ne remplace pas la suite entière');
}
`,
        'playwright.config.ts': `import { rmSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { applications, playArguments, projectOf, reportPath } from './${SUPPORT}/product.mjs';

let mode = 'full';
if (process.argv[2] === 'test') {
    rmSync(reportPath, { force: true });
    mode = playArguments(process.argv.slice(3));
}

export default defineConfig({
    testDir: '.',
    tsconfig: './tsconfig.e2e.json',
    globalSetup: './${SUPPORT}/setup.mjs',
    reporter: mode === 'list' ? 'list' : [['line'], ['./${SUPPORT}/reporter.mjs', { partial: mode === 'partial' }]],
    outputDir: 'tmp/pages/playwright',
    fullyParallel: true,
    workers: 2,
    retries: 0,
    forbidOnly: true,
    projects: applications().map(({ app }) => projectOf(app)),
});
`,
        'tsconfig.e2e.json': JSON.stringify({
            extends: './tsconfig.base.json',
            compilerOptions: {
                allowJs: true,
                allowImportingTsExtensions: true,
                noEmit: true,
                types: ['node'],
                paths: {
                    ...ROOT_PATH_ALIASES,
                    '@socle-testing/*': ['./libs/*-socle/testing/index.ts'],
                },
            },
            include: [
                'playwright.config.ts',
                'libs/*-socle/testing/*.pw.ts',
                'libs/*-interface/src/**/*.e2e.ts',
                'libs/*-interface/src/essais/**/*.ts',
            ],
        }),
    };
}

const IMPORTS =
    /from '\.\.\/(?:core|pages-support|proof-support)\/(session-example|synthesize-contract|simulator|frame-data|browser-network|frame-service)(?=\.mjs')/g;

export function renderPagesApp({
    appName,
    design,
    experience,
    challenge,
    prefix,
    profile,
}) {
    const session = composedSession(experience.session);
    const folder = socleRoot(appName) + '/testing/';
    return {
        [folder + 'index.ts']:
            `import type { Page, TestType } from '@playwright/test';
import { journeys } from '../../../${SUPPORT}/journey.mjs';
export { expect } from '../../../${SUPPORT}/journey.mjs';

type Operation = string | { contract_id: string; operation_id: string };
type Answer = {
    exemple?: string;
    statut?: number;
    corps?: unknown;
    envoi?: unknown;
    issue?: 'refus' | 'coupure';
    retenir?: Promise<unknown>;
};
type Fixtures = {
    page: Page;
    connecter: (options?: { paths?: string[]; due?: string; without?: string | string[]; withoutPath?: string; subject?: Record<string, string | number | boolean> }) => Promise<void>;
    preparerDeconnexion: () => void;
    ouvrir: (page: string, params?: Record<string, string | number>) => Promise<void>;
    verifierVisuel: () => Promise<void>;
    servir: (operation: Operation, answer: Answer) => void;
    appels: (operation?: Operation) => { id: string; body?: unknown; params: Record<string, string>; query: Record<string, unknown>; status?: number }[];
    refuser: (operation: Operation, answer?: Answer) => void;
};
export const test = journeys(${JSON.stringify(appName)}) as unknown as TestType<Fixtures, object>;
`,
        [folder + 'cadre.json']: JSON.stringify({
            session,
            challenge,
            links: session?.challenge
                ? signInContent(design, experience.session).links
                : [],
            header: externalCspHeader(prefix, profile),
        }),
        [folder + 'pages.pw.ts']: `import { test } from '@playwright/test';
import { matrix } from '../../../${SUPPORT}/matrix.mjs';
import { playMatrix } from '../../../${SUPPORT}/matrix-browser.mjs';
import { readSubject } from '../../../${SUPPORT}/product.mjs';
import { readExamples, exampleDecoder } from '../../../${SUPPORT}/read-plan.mjs';
import { validateExample } from '../../../${SUPPORT}/read-data.mjs';

const app = ${JSON.stringify(appName)};
const subject = readSubject(app);
const cases = matrix(subject, subject.experience.page_ids);

test('Exemples de données', async ({}, info) => {
    for (const example of await readExamples(subject)) {
        const decode = example.body === undefined ? undefined : await exampleDecoder(subject, example);
        const validation = validateExample(example, decode, example.path);
        if (!decode && validation?.warning)
            info.annotations.push({ type: 'pages-warning', description: validation.warning });
    }
});

for (const item of cases) {
    test(item.title, async ({ browser }, info) => {
        const warnings = await playMatrix(test, browser, readSubject(app, item.locale), item, await readExamples(subject));
        for (const warning of new Set(warnings)) info.annotations.push({ type: 'pages-warning', description: warning });
    });
}
`,
        [folder + 'cadre.pw.ts']: `import { test } from '@playwright/test';
import { casesOf, playCase } from '../../../${SUPPORT}/frame.mjs';
import { readExamples } from '../../../${SUPPORT}/read-plan.mjs';
import { readSubject } from '../../../${SUPPORT}/product.mjs';

for (const name of casesOf(${JSON.stringify(!session ? 'none' : session.challenge ? 'code' : 'direct')})) {
    test('Cadre ' + name, async ({ browser }) => {
        const subject = readSubject(${JSON.stringify(appName)});
        await playCase(browser, name, subject, await readExamples(subject));
    });
}
`,
    };
}
