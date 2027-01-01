import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import test from 'node:test';

import { chromium, expect } from '@playwright/test';

import { planExternalApplicationShell } from './core/application-workspace.mjs';
import { interfaceRoot, socleRoot } from './core/socle-names.mjs';
import {
    prepareFixture,
    writeExternalDesign,
    writePlanRoots,
} from './test-support/external-application-fixture.mjs';

const applications = [
    {
        name: 'product-angular',
        profile: 'angular-pwa',
        output: 'browser',
        classes: 'bg-primary text-on-primary',
        property: 'background-color',
    },
    {
        name: 'product-react',
        profile: 'react-spa',
        output: '',
        classes: 'border border-primary',
        property: 'border-top-color',
    },
];
const tailwind = (attribute, classes) =>
    `<span ${attribute}="${classes}">Tailwind</span>`;

test(
    'Tailwind en Angular et React et Material en Angular reprennent la charte en clair et en sombre',
    { timeout: 600_000 },
    async (t) => {
        const { root, options } = await prepareFixture(
            t,
            applications.map(({ profile }) => profile)
        );
        const input = await writeExternalDesign(root);
        // La preuve porte sur les modes de couleur. Une seule langue suffit
        // pour éviter la construction d'un deuxième bundle Vite.
        const catalogPath = join(root, input.design.texts.catalog_uri);
        const messages = JSON.parse(await readFile(catalogPath, 'utf8'));
        messages.target_locales = [];
        for (const message of Object.values(messages.messages))
            message.translations = {};
        await writeFile(catalogPath, JSON.stringify(messages) + '\n');
        const locale = messages.source_locale;
        const pageId = input.design.experiences[0].entry_page_id;
        const bun = (...args) =>
            execFileSync('bun', args, {
                cwd: root,
                stdio: 'inherit',
                env: {
                    ...process.env,
                    NX_DAEMON: 'false',
                    NX_NO_CLOUD: 'true',
                    NX_ISOLATE_PLUGINS: 'false',
                },
            });
        bun('install', '--frozen-lockfile', '--ignore-scripts');
        const plans = await Promise.all(
            applications.map(({ name, profile }) =>
                planExternalApplicationShell({
                    ...options,
                    ...input,
                    appName: name,
                    profile,
                })
            )
        );
        // La preuve de publication des coques a sa propre suite.
        for (const plan of plans) await writePlanRoots(plan);

        const {
            workspaces: { catalog },
        } = JSON.parse(
            await readFile(
                new URL('../../package.json', import.meta.url),
                'utf8'
            )
        );
        const add = (names, ...args) =>
            bun(
                'add',
                '--exact',
                '--ignore-scripts',
                ...args,
                ...names.map((name) => name + '@' + catalog[name])
            );
        add(['@angular/material', '@angular/cdk']);
        add(['tailwindcss', '@tailwindcss/postcss', 'postcss'], '--dev');
        await writeFile(
            join(root, '.postcssrc.json'),
            '{"plugins":{"@tailwindcss/postcss":{}}}\n'
        );
        const [angular, react] = applications;
        const theme = socleRoot(angular.name) + '/src/theme';
        // La feuille Tailwind livrée est commune aux deux piles.
        assert.deepEqual(
            await readFile(join(root, theme, 'theme.tailwind.css')),
            await readFile(
                join(
                    root,
                    socleRoot(react.name),
                    'src/theme/theme.tailwind.css'
                )
            )
        );
        await writeFile(
            join(root, 'application.scss'),
            `@use './${theme}/theme.material';
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities) source(none);
@import "./${theme}/theme.tailwind.css";
${applications.map(({ name }) => `@source "./${interfaceRoot(name)}/src";`).join('\n')}
`
        );
        const pageRoot = join(
            root,
            interfaceRoot(angular.name),
            'src/pages',
            pageId
        );
        const component = join(pageRoot, 'page.component.ts');
        const template = join(pageRoot, 'page.component.html');
        const source = await readFile(component, 'utf8');
        assert.match(source, /@Component\(\{/);
        const withButton = source.includes('imports: [')
            ? source.replace('imports: [', 'imports: [MatButton, ')
            : source.replace(
                  '@Component({',
                  '@Component({ imports: [MatButton],'
              );
        await writeFile(
            component,
            "import { MatButton } from '@angular/material/button';\n" +
                withButton
        );
        await writeFile(
            template,
            (await readFile(template, 'utf8')) +
                '<button matButton="filled" type="button">Material</button>' +
                tailwind('class', angular.classes) +
                '\n'
        );
        const reactPage = join(
            root,
            interfaceRoot(react.name),
            'src/pages',
            pageId,
            'page.tsx'
        );
        const jsx = await readFile(reactPage, 'utf8');
        assert.match(jsx, /<h1>/);
        await writeFile(
            reactPage,
            jsx.replace('<h1>', tailwind('className', react.classes) + '<h1>')
        );

        bun('run', 'check:workspace');
        bun(
            'run',
            'nx',
            'run-many',
            '--target=build',
            '--configuration=production',
            '--projects=' + applications.map(({ name }) => name).join(',')
        );

        const browser = await chromium.launch();
        t.after(() => browser.close());
        const localePath = '/' + locale + '/';
        const publicPath = '/' + locale + input.browserFixture.publicPath;
        for (const { name, profile, output, property } of applications) {
            const dist = join(root, 'dist/apps', name, output, locale);
            const colors = [];
            for (const colorScheme of ['light', 'dark']) {
                const page = await browser.newPage({ colorScheme });
                try {
                    await page.route('**/*', async (route) => {
                        const url = new URL(route.request().url());
                        const file =
                            url.pathname === publicPath
                                ? 'index.html'
                                : url.pathname.slice(localePath.length);
                        if (
                            url.origin !== 'http://localhost' ||
                            !url.pathname.startsWith(localePath) ||
                            !/^(?:[\w-]+\/)*[\w.-]+\.(?:html|js|css)$/.test(
                                file
                            )
                        )
                            return route.abort();
                        const contentType = {
                            '.css': 'text/css',
                            '.html': 'text/html',
                            '.js': 'text/javascript',
                        }[extname(file)];
                        await route.fulfill({
                            path: join(dist, file),
                            contentType,
                        });
                    });
                    await page.goto('http://localhost' + publicPath);
                    const utility = page.getByText('Tailwind', { exact: true });
                    await expect(utility).toBeVisible();
                    const primary = await page.evaluate(() => {
                        const probe = document.createElement('span');
                        probe.style.color = 'var(--socle-color-primary)';
                        document.body.append(probe);
                        const color = getComputedStyle(probe).color;
                        probe.remove();
                        return color;
                    });
                    await expect(utility).toHaveCSS(property, primary);
                    if (profile === 'angular-pwa')
                        await expect(
                            page.getByRole('button', { name: 'Material' })
                        ).toHaveCSS('background-color', primary);
                    colors.push(primary);
                    t.diagnostic(`${profile} ${colorScheme} ${primary}`);
                } finally {
                    await page.close();
                }
            }
            assert.notEqual(
                ...colors,
                `${profile} : le primaire change en sombre`
            );
        }
    }
);
