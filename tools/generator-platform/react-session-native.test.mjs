// Lot 2, étape D, commit 12 (v1 § 4.6, v3 V3.9 ligne 12) : preuve NATIVE du
// socle React à session, sur un produit fictif aux dépendances liées (aucune
// installation) : vérification de types du socle et de l'interface, lint des
// trois projets (frontières de Nx, React Hooks et jsx-a11y-x BLOQUANT, décision
// du propriétaire, cadrage point 5 A), specs RENDUES du socle (garde de route
// sans session, navigation bornée aux routes déclarées, connectivité) sous
// jsdom, et construction de production de la coque par Vite (alias résolus
// par `resolve.tsconfigPaths`). Puis une page de l'interface fautive pour
// l'accessibilité : le lint de l'interface est ROUGE, règles nommées. Lot 2,
// étape D, commit 13 : la construction de production GARDE la politique React
// dans son `index.html` (le greffon qui l'ôte ne vaut qu'au service) et
// n'inline aucun fichier en `data:` (`font-src 'self'`).
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { nativeControls } from './core/application-native-controls.mjs';
import { externalCspMeta } from './renderers/external-content-security-policy.mjs';
import { FIXTURE_PREFIX } from './test-support/application-design-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/application-session-fixture.mjs';
import { nativeProduct, nxTarget } from './test-support/native-product.mjs';

const PAGE =
    /^libs\/app-interface\/src\/pages\/(page_[a-f0-9]{16})\/page\.tsx$/;
const SPECS = [
    'session.guard.spec.tsx',
    'session.navigation.spec.ts',
    'connectivity.spec.ts',
];

for (const domain of SESSION_FIXTURE_DOMAINS)
    test(
        `socle React à session, natif : typecheck, lint (jsx-a11y-x), test, build : ${domain}`,
        { timeout: 900_000 },
        async (t) => {
            const { root, files } = await nativeProduct(t, 'react-spa', {
                domain,
                session: true,
            });
            assert.ok(
                Object.hasOwn(
                    files,
                    'libs/app-socle/src/session/session.store.ts'
                ),
                'session React absente du socle'
            );
            assert.ok(Object.hasOwn(files, 'libs/app-socle/vite.config.mts'));
            assert.doesNotMatch(
                files['apps/app/vite.config.mts'],
                /\btest:\s*\{/,
                'L-5 : la coque à session garde une section test'
            );
            // C-B2 : la liste unique des contrôles natifs de l'appli, lue dans
            // ses configurations rendues : un seul projet `test`, le socle.
            assert.deepEqual(
                nativeControls('app', files).map(({ label }) => label),
                [
                    'app:lint',
                    'app-socle:lint',
                    'app-interface:lint',
                    'app:build:production',
                    'app-socle:test',
                ]
            );
            for (const [project, target] of [
                ['app-socle', 'typecheck'],
                ['app-interface', 'typecheck'],
                ['app-socle', 'lint'],
                ['app-interface', 'lint'],
                ['app', 'lint'],
                ['app-socle', 'test'],
                ['app', 'build:production'],
            ]) {
                const result = await nxTarget(root, project, target);
                assert.equal(
                    result.code,
                    0,
                    `${project}:${target} rouge :\n${result.output.slice(-4000)}`
                );
                if (target === 'test')
                    for (const spec of SPECS)
                        assert.match(
                            result.output,
                            new RegExp(
                                `src/session/${spec.replaceAll('.', '\\.')}`
                            ),
                            `spec rendue non lancée : ${spec}`
                        );
            }
            // Commit 13 : politique du document CONSTRUIT, une fois, exacte ;
            // aucun fichier inliné en `data:` dans les styles construits.
            const catalog = JSON.parse(files['descriptions/texts/app.json']);
            for (const locale of [
                catalog.source_locale,
                ...catalog.target_locales,
            ]) {
                const built = join(root, 'dist/apps/app', locale);
                const document = await readFile(
                    join(built, 'index.html'),
                    'utf8'
                );
                assert.ok(document.includes(`<html lang="${locale}">`), locale);
                const metas = [
                    ...document.matchAll(
                        /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/g
                    ),
                ].map((match) => match[1]);
                assert.deepEqual(
                    metas,
                    [externalCspMeta(FIXTURE_PREFIX, 'react-spa')],
                    'index.html construit : politique React absente ou fausse'
                );
                const assets = await readdir(join(built, 'assets'));
                assert.ok(assets.some((name) => name.endsWith('.js')));
                for (const name of assets.filter((entry) =>
                    entry.endsWith('.css')
                ))
                    assert.doesNotMatch(
                        await readFile(join(built, 'assets', name), 'utf8'),
                        /url\(\s*["']?data:/,
                        `styles construits : fichier inliné en data: (${name})`
                    );
            }
            // Accessibilité bloquante : une amorce de l'interface rendue
            // fautive (image sans alternative, élément statique cliquable).
            const [page] = Object.keys(files).filter((path) => PAGE.test(path));
            assert.ok(page, 'amorce de page absente');
            const seed = await readFile(join(root, page), 'utf8');
            assert.equal(seed.split('<p>').length, 2);
            await writeFile(
                join(root, page),
                seed.replace(
                    '<p>',
                    '<img src="/logo.svg" /><div onClick={() => undefined}>clic</div><p>'
                )
            );
            const lint = await nxTarget(root, 'app-interface', 'lint');
            assert.notEqual(lint.code, 0, 'jsx-a11y-x : page fautive acceptée');
            for (const rule of [
                'jsx-a11y-x/alt-text',
                'jsx-a11y-x/click-events-have-key-events',
                'jsx-a11y-x/no-static-element-interactions',
            ])
                assert.ok(
                    lint.output.includes(rule),
                    `jsx-a11y-x : règle ${rule} absente du refus\n${lint.output.slice(-3000)}`
                );
        }
    );
