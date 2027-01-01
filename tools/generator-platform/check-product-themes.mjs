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

test(
    'Tailwind et Material prennent la charte du produit en clair et en sombre',
    { timeout: 600_000 },
    async (t) => {
        const { root, options } = await prepareFixture(t, ['angular-pwa']);
        const input = await writeExternalDesign(root);
        const appName = 'product-themes';
        const shell = { ...options, ...input, appName, profile: 'angular-pwa' };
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
        const plan = await planExternalApplicationShell(shell);
        // La preuve de publication des coques a sa propre suite.
        await writePlanRoots(plan);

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
        const ui = interfaceRoot(appName);
        const theme = socleRoot(appName) + '/src/theme';
        await writeFile(
            join(root, 'application.scss'),
            `@use './${theme}/theme.material';
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities) source(none);
@import "./${theme}/theme.tailwind.css";
@source "./${ui}/src";
`
        );
        const pageRoot = join(
            root,
            ui,
            'src/pages',
            input.design.experiences[0].entry_page_id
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
                '<button matButton="filled" type="button">Material</button><span class="bg-primary text-on-primary">Tailwind</span>\n'
        );
        bun('run', 'check:workspace');
        bun('run', 'nx', 'run', appName + ':build:production');

        const browser = await chromium.launch();
        t.after(() => browser.close());
        const { source_locale: locale } = JSON.parse(
            await readFile(join(root, input.design.texts.catalog_uri), 'utf8')
        );
        const dist = join(root, 'dist/apps', appName, 'browser', locale);
        const publicPath = '/' + locale + input.browserFixture.publicPath;
        const colors = [];
        for (const colorScheme of ['light', 'dark']) {
            const page = await browser.newPage({ colorScheme });
            await page.route('**/*', async (route) => {
                const url = new URL(route.request().url());
                const name =
                    url.pathname === publicPath
                        ? 'index.html'
                        : url.pathname.split('/').at(-1) || 'index.html';
                if (
                    url.origin !== 'http://localhost' ||
                    !/^[\w.-]+\.(?:html|js|css)$/.test(name)
                )
                    return route.abort();
                const contentType = {
                    '.css': 'text/css',
                    '.html': 'text/html',
                    '.js': 'text/javascript',
                }[extname(name)];
                await route.fulfill({ path: join(dist, name), contentType });
            });
            await page.goto('http://localhost' + publicPath);
            const material = page.getByRole('button', { name: 'Material' });
            const tailwind = page.getByText('Tailwind', { exact: true });
            await expect(material).toBeVisible();
            await expect(tailwind).toBeVisible();
            const primary = await page.evaluate(() => {
                const probe = document.createElement('span');
                probe.style.color = 'var(--socle-color-primary)';
                document.body.append(probe);
                const color = getComputedStyle(probe).color;
                probe.remove();
                return color;
            });
            await expect(material).toHaveCSS('background-color', primary);
            await expect(tailwind).toHaveCSS('background-color', primary);
            colors.push(primary);
            t.diagnostic(colorScheme + ' : ' + primary);
            await page.close();
        }
        assert.notEqual(
            ...colors,
            'la couleur primaire de la charte change en sombre'
        );
    }
);
