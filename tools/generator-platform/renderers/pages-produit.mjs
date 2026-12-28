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
    'pages-support/product.mjs',
    'pages-support/read-plan.mjs',
    'pages-support/setup.mjs',
    'pages-support/simulator.mjs',
    'pages-support/reporter.mjs',
];
export const PAGES_SOURCES = [
    'renderers/pages-produit.mjs',
    'renderers/external-product-layout.mjs',
    'renderers/product-test-imports.mjs',
    ...SUPPORT_FILES,
].map((path) => 'tools/generator-platform/' + path);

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
        'playwright.config.ts': `import { rmSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { applications, playArguments, projectOf, reportPath } from './${SUPPORT}/product.mjs';

let list = false;
if (process.argv[2] === 'test') {
    rmSync(reportPath, { force: true });
    list = playArguments(process.argv.slice(3));
}

export default defineConfig({
    testDir: '.',
    tsconfig: './tsconfig.e2e.json',
    globalSetup: './${SUPPORT}/setup.mjs',
    reporter: list ? 'list' : [['line'], ['./${SUPPORT}/reporter.mjs']],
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
        [folder + 'cadre.json']: JSON.stringify({
            session,
            challenge,
            links: session?.challenge
                ? signInContent(design, experience.session).links
                : [],
            header: externalCspHeader(prefix, profile),
        }),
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
