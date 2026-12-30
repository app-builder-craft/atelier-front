import assert from 'node:assert/strict';
import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { renderApplicationWorkspace } from './generator-platform/renderers/application-workspace-renderer.mjs';

test('le produit reçoit les aides de ses seuls profils et du verrou', async () => {
    const packages = Object.fromEntries(
        Object.entries({
            '@angular/core': '22.2.4',
            react: '19.3.1',
            'react-dom': '19.3.1',
            nx: '24.0.7',
            vite: '8.4.6',
            vitest: '5.1.2',
            typescript: '6.0.3',
            '@playwright/test': '1.66.1',
        }).map(([name, version]) => [name, { version, group: 'dependencies' }])
    );
    const render = (profiles) =>
        renderApplicationWorkspace({
            profiles,
            packages,
            githubRepository: 'fixture-lab/product',
            reviewOwner: 'fixture-reviewer',
        });
    const angular = (await render(['angular-pwa']))['AGENTS.md'];
    const react = (await render(['react-spa']))['AGENTS.md'];
    const mixed = (await render(['angular-pwa', 'react-spa']))['AGENTS.md'];
    const workshop = readFileSync(
        new URL('../AGENTS.md', import.meta.url),
        'utf8'
    );
    for (const guide of [workshop, angular, react, mixed])
        assert.match(
            guide.replaceAll('\n', ' '),
            /## Aides officielles\s+Ta mémoire peut être dépassée\. Avant d’utiliser un composant ou une API, lis la page officielle de la version installée et donne-lui la priorité en cas d’écart\./
        );
    assert.match(angular, /angular\/angular\/tree\/v22\.2\.4\/skills/);
    assert.doesNotMatch(angular, /react\.dev\/versions/);
    assert.match(
        react.replaceAll('\n', ' '),
        /react\.dev\/versions.*majeure 19|majeure 19.*react\.dev\/versions/
    );
    assert.match(react, /facebook\/react\/tree\/v19\.3\.1/);
    assert.doesNotMatch(react, /angular\.bestPractices/);
    assert.match(mixed, /angular\.bestPractices/);
    assert.match(mixed, /vite\/tree\/v8\.4\.6\/docs/);
    for (const agents of [angular, react, mixed])
        assert.match(agents, /playwright-core/);
});

test('le contrôle refuse un guide absent ou une installation décalée du verrou', async (t) => {
    const { checkOfficialGuides } = await import('./official-guides.mjs');
    const root = mkdtempSync(join(tmpdir(), 'official-guides-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const put = (path, content) => {
        const file = join(root, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
    };
    const name = '@angular/core';
    const installed = 'node_modules/@angular/core/';
    const decl = { [name]: '22.2.4' };
    const putLock = (version) =>
        put(
            'bun.lock',
            JSON.stringify({
                packages: { [name]: [name + '@' + version] },
            })
        );
    putLock('22.2.4');
    put(
        installed + 'package.json',
        JSON.stringify({
            version: '22.2.4',
            angular: { bestPractices: { path: './resources/guide.md' } },
        })
    );
    assert.throws(() => checkOfficialGuides(root, decl), /guide.*absent/);
    put(installed + 'resources/guide.md', 'Un guide.\n');
    assert.doesNotThrow(() => checkOfficialGuides(root, decl));
    putLock('22.3.4');
    assert.throws(() => checkOfficialGuides(root, decl), /Version installée/);
});

test('le renderer accepte les bancs natifs qui fournissent un espace sans paquets', async () => {
    const files = await renderApplicationWorkspace({
        profiles: ['angular-pwa', 'react-spa'],
        packages: {},
        githubRepository: 'fixture-lab/product',
        reviewOwner: 'fixture-reviewer',
    });
    assert.doesNotMatch(files['AGENTS.md'], /undefined|## Aides officielles/);
});
