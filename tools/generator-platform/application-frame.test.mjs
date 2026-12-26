// Interface libre (ADR 0118) : l'atelier fournit le moteur du cadre et de la
// connexion, l'application les dessine. Oracles écrits ici :
// - le moteur ne rend rien ; la coque ne dessine que ses deux écrans scellés ;
// - le modèle est une amorce : jamais possédé, donc jamais réécrit ;
// - il n'emploie que des textes du catalogue de l'application ;
// - les pages restent sous la garde, dans le cadre ; deux limites d'erreur.
// Le comportement est prouvé dans un navigateur (`session-browser-challenge`)
// et par les tests natifs des piles (`stack-tests`).
import assert from 'node:assert/strict';
import test from 'node:test';

import ts from 'typescript';

import { canonicalOperationPath } from './core/application-design-session.mjs';
import { designMessages } from './core/message-merge.mjs';
import { compileChallenge } from './core/session-challenge.mjs';
import {
    bindSessionProtocols,
    composedSession,
} from './core/session-protocol.mjs';
import { interfaceIndex } from './renderers/external-product-layout.mjs';
import { CURRENT_ENTRY } from './renderers/frame-content.mjs';
import { applicationDesign } from './test-support/application-design-fixture.mjs';
import { externalDesign } from './test-support/external-application-fixture.mjs';
import { renderFrameFiles } from './test-support/frame-files.mjs';
import { addOwnPages } from './test-support/own-pages.mjs';
import { challengeFixture } from './test-support/session-challenge-fixture.mjs';
import { bytesOf } from './test-support/session-fixture-contract.mjs';
import { nativeProduct } from './test-support/native-product.mjs';

async function withChallenge(stack, options = {}) {
    const f = challengeFixture({
        shape: 'account',
        mode: 'members',
        ...options,
    });
    addOwnPages(f.design);
    await bindSessionProtocols(f.design, async () => bytesOf(f.protocol));
    const [experience] = f.design.experiences;
    const contracts = new Map([
        [
            f.contract.contract.id,
            { ...f.design.backend_contracts[0], contract: f.contract },
        ],
    ]);
    return {
        ...f,
        messages: designMessages(f.design, experience),
        ...renderFrameFiles(
            stack,
            f.design,
            compileChallenge(
                composedSession(experience.session),
                f.design,
                contracts,
                canonicalOperationPath
            )
        ),
    };
}
const plain = (stack) => {
    const design = externalDesign(
        applicationDesign('a'.repeat(64), 'b'.repeat(64)),
        'observatory'
    );
    return {
        ...renderFrameFiles(stack, design),
        messages: designMessages(design, design.experiences[0]),
    };
};
const joined = (files) => Object.values(files).join('\n');
// Balises d'un gabarit ou d'un JSX, hors commentaires et types génériques.
const tags = (text) =>
    [
        ...text
            .replace(/^\s*\/\/.*$/gm, '')
            .matchAll(
                /<(header|footer|nav|main|section|form|input|button|a|ul|select|h1)[\s>]/g
            ),
    ].map(([, name]) => name);

test('menu : la page affichée, sinon celle qui la contient ; la plus précise l’emporte', () => {
    const { outputText } = ts.transpileModule(CURRENT_ENTRY, {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
    });
    const currentPath = new Function(`${outputText}; return currentPath;`)();
    const item = (path, ...children) => ({ path, children });
    const menu = [
        item('/'),
        item(null, item('/regions/archives'), item('/regions')),
        item('/regions-voisines'),
    ];
    for (const [page, marked] of [
        ['/regions', '/regions'],
        ['/regions/12', '/regions'],
        ['/regions/archives', '/regions/archives'],
        ['/regions/archives/3', '/regions/archives'],
        ['/regions-voisines/1', '/regions-voisines'],
        ['/', '/'],
        ['/compte', null],
    ])
        assert.equal(currentPath(menu, page), marked, page);
});

for (const stack of ['angular', 'react']) {
    test(
        stack +
            ' : le bouton d’affichage et les deux groupes suivent le moteur, avec ou sans session',
        async () => {
            for (const { model, engine, messages } of [
                await withChallenge(stack),
                plain(stack),
            ]) {
                const view = joined(model.frame);
                const header = /<header[^>]*>([\s\S]+?)<\/header>/.exec(
                    view
                )[1];
                assert.doesNotMatch(
                    header,
                    /<select|mouseover|mouseenter|pointerenter/i
                );
                assert.equal(
                    header.match(/aria-controls="cadre-affichage"/g)?.length,
                    1
                );
                assert.equal(header.match(/<fieldset/g)?.length, 2);
                assert.equal(header.match(/<legend/g)?.length, 2);
                for (const [name, values] of [
                    ['scheme', ['system', 'light', 'dark']],
                    ['spacing', ['comfortable', 'compact']],
                ]) {
                    const setter =
                        name === 'scheme' ? 'setScheme' : 'setSpacing';
                    const read =
                        stack === 'angular'
                            ? `frame.${name}()`
                            : `frame.${name}`;
                    assert.ok(joined(engine).includes(setter));
                    for (const value of values) {
                        assert.ok(
                            header.includes(
                                `type="radio" name="cadre-${name}" value="${value}"`
                            )
                        );
                        assert.ok(header.includes(`${read} === '${value}'`));
                        assert.ok(
                            header.includes(`frame.${setter}('${value}')`)
                        );
                    }
                }
                for (const [id, source] of Object.entries({
                    'display.label': 'Affichage',
                    'color-scheme.label': 'Couleurs',
                    'color-scheme.system': 'Automatique',
                    'color-scheme.light': 'Clair',
                    'color-scheme.dark': 'Sombre',
                    'spacing.label': 'Espacement',
                    'spacing.comfortable': 'Confortable',
                    'spacing.compact': 'Compact',
                })) {
                    assert.ok(header.includes('socle.' + id));
                    assert.equal(messages['socle.' + id].source, source);
                }
                assert.match(view, /\.cadre-espacement \{\s+display: none;/);
                assert.match(
                    view,
                    /@media \(min-width: 48rem\) and \(pointer: fine\) \{\s+\.cadre-panneau \.cadre-espacement \{\s+display: block;/
                );
                assert.doesNotMatch(view, /:hover|44px/);
                assert.match(
                    view,
                    /min-block-size: var\(--socle-control-height\)/
                );
                assert.doesNotMatch(joined(model.signIn), /44px/);
            }
        }
    );

    test(`${stack} : le moteur ne rend rien`, async () => {
        for (const { engine } of [await withChallenge(stack), plain(stack)])
            for (const [path, text] of Object.entries(engine)) {
                assert.deepEqual(tags(text), [], path);
                assert.doesNotMatch(text, /@Component|template:|className/);
            }
    });

    test(`${stack} : la coque ne dessine que le démarrage et la page non chargée`, async () => {
        const { shell } = await withChallenge(stack);
        const text = joined(shell);
        assert.deepEqual(
            [...new Set(tags(text))].sort(),
            ['button', 'h1', 'main'],
            text
        );
        assert.match(text, /socle-boot/);
        // Quand le cadre manque : réessayer, et fermer sa session.
        const failure = Object.entries(shell).find(([path]) =>
            path.includes('frame-failure')
        )[1];
        for (const id of [
            'socle.page.failed',
            'socle.page.retry',
            'app.logout',
        ])
            assert.ok(failure.includes(id), id);
        assert.match(failure, /signOut\(\)/);
        assert.doesNotMatch(joined(plain(stack).shell), /signOut|app\.logout/);
    });

    test(`${stack} : le modèle n’emploie que des textes du catalogue, tous présents`, async () => {
        for (const { model, messages } of [
            await withChallenge(stack),
            plain(stack),
        ]) {
            const text = joined({ ...model.frame, ...model.signIn });
            const ids = new Set(
                [
                    ...text.matchAll(
                        stack === 'angular'
                            ? /@@([\w.-]+)"/g
                            : /m\['([\w.-]+)'\]/g
                    ),
                ].map(([, id]) => id)
            );
            assert.ok(ids.size >= 4);
            for (const id of ids) assert.ok(Object.hasOwn(messages, id), id);
        }
    });

    test(`${stack} : le modèle porte ce qu’un cadre ne peut pas retirer`, async () => {
        const { model, own } = await withChallenge(stack);
        const frame = joined(model.frame);
        for (const part of [
            /signOut\(\)/,
            /frame\.notice/,
            /aria-current/,
            /aria-expanded/,
            /socle\.navigation\.skip/,
            stack === 'angular'
                ? /<main appFrameContent/
                : /<main \{\.\.\.frame\.content\}/,
            stack === 'angular'
                ? /appFrameMenuButton/
                : /\{\.\.\.frame\.menuButton\}/,
        ])
            assert.match(frame, part);
        // Styles : aucun élément nu en React, où ils atteindraient les pages.
        if (stack === 'react')
            for (const css of [
                model.frame['cadre.css'],
                model.signIn['page.css'],
            ])
                for (const [, selectors] of css.matchAll(
                    /(?:^|\})\s*([^{}@]+)\{/g
                ))
                    for (const selector of selectors.split(','))
                        assert.match(selector.trim(), /^\.(cadre-|connexion )/);
        assert.equal(own, undefined);
        assert.ok(
            Object.values({ ...model.frame, ...model.signIn }).every(
                (text) => text.split('\n').length <= 200
            )
        );
    });

    test(`${stack} : renvoi et durée seulement quand le protocole les déclare`, async () => {
        for (const resend of [true, false]) {
            const { model, engine, protocol } = await withChallenge(stack, {
                shape: 'nested',
                mode: 'status',
                resend,
            });
            assert.equal(Boolean(protocol.challenge.resend), resend);
            assert.equal(/signIn\.resend/.test(joined(model.signIn)), resend);
            assert.equal(
                /canResend: (?:computed\(\(\) => )?false/.test(
                    engine['sign-in.ts']
                ),
                !resend
            );
        }
    });
}

test('Angular : une limite d’erreur autour du cadre et une autour de la page, dans le bloc différé', async () => {
    const { shell } = await withChallenge('angular');
    const template = /template: `([\s\S]*?)`,/.exec(shell['src/app/app.ts'])[1];
    const order = [
        ...template.matchAll(
            /@defer|@boundary|<app-cadre>|<router-outlet|<app-page-error|<\/app-cadre>|<app-frame-failure|@placeholder|socle-boot"/g
        ),
    ].map(([part]) => part);
    assert.deepEqual(order, [
        '@defer',
        '@boundary',
        '<app-cadre>',
        '@boundary',
        '<router-outlet',
        '<app-page-error',
        '</app-cadre>',
        '<app-frame-failure',
        '@placeholder',
        'socle-boot"',
        '<app-frame-failure',
    ]);
});

test('React : le moteur au-dessus du filet, le filet au-dessus du cadre, la page sous sa propre limite', async () => {
    const { shell } = await withChallenge('react');
    const text = shell['src/app/app.tsx'];
    assert.deepEqual(
        [...text.matchAll(/<([A-Z]\w+)[ >]/g)].map(([, name]) => name),
        [
            'FrameProvider',
            'FrameFailure',
            'Suspense',
            'BootScreen',
            'Cadre',
            'PageFailure',
            'AppRoutes',
        ]
    );
});

for (const profile of ['angular-pwa', 'react-spa'])
    test(`${profile} : le modèle est une amorce, le moteur est au socle, la carte charge le cadre à la demande`, async (t) => {
        const { files } = await nativeProduct(t, profile, { session: true });
        const extension = profile === 'angular-pwa' ? 'ts' : 'tsx';
        for (const app of ['app', 'other']) {
            const manifest = JSON.parse(
                files[`apps/${app}/.atelier/app-manifest.json`]
            );
            const owned = manifest.generated_files.map(({ path }) => path);
            assert.ok(
                owned.includes(`libs/${app}-socle/src/cadre/frame.${extension}`)
            );
            assert.deepEqual(
                owned.filter((path) =>
                    path.startsWith(`libs/${app}-interface/src/`)
                ),
                [`libs/${app}-interface/src/index.ts`]
            );
            assert.ok(
                Object.keys(files).some((path) =>
                    path.startsWith(`libs/${app}-interface/src/cadre/cadre.`)
                )
            );
            assert.match(
                files[`libs/${app}-interface/src/index.ts`],
                profile === 'angular-pwa'
                    ? /export \{ CadreComponent \} from '\.\/cadre\/cadre\.component';/
                    : /export const cadre = \(\) => import\('\.\/cadre\/cadre'\)/
            );
        }
        assert.match(interfaceIndex(profile, []), /adre/);
    });
