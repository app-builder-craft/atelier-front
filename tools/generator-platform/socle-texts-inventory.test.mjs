import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import {
    sessionMessages,
    SOCLE_MESSAGES_BY_PROFILE,
} from './core/socle-messages.mjs';
import { renderProductShell } from './core/application-workspace.mjs';
import {
    fixtureParent,
    shellFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import {
    sessionShellOptions,
    writeExternalActionDefinitions,
    writeExternalQueryDefinition,
    writeExternalSessionDesign,
} from './test-support/external-session-fixture.mjs';
import { addAllOperations } from './test-support/session-client-fixture.mjs';
import {
    computeExternalAngularActionRequestTarget,
    computeExternalReactActionRequestTarget,
} from './action-request-v2-targets.mjs';
import {
    computeExternalAngularListQueryTarget,
    computeExternalReactListQueryTarget,
} from './list-query-v2-targets.mjs';

import { inventory } from './test-support/socle-texts-inventory.mjs';
import { sessionComposition } from './test-support/session-composition-texts.mjs';

const host = { module: '@fixture/session', token: 'APPLICATION_SESSION' };

async function catalog(root, design) {
    return JSON.parse(
        await readFile(join(root, design.texts.catalog_uri), 'utf8')
    );
}

for (const profile of ['angular-pwa', 'react-spa'])
    test(
        profile +
            ' : catalogue et textes rendus de la coque et du socle, dans les deux sens',
        async (t) => {
            const used = new Set();
            const fixture = await shellFixture(t, profile);
            const rendered = await renderProductShell({
                ...fixture.shell,
                productRoot: fixture.root,
                toolsRoot: TOOLS_ROOT,
                prefix: fixture.plan.manifest.identity.prefix,
            });
            for (const id of inventory(
                { ...rendered.files, ...rendered.seeds },
                await catalog(fixture.root, fixture.input.design)
            ))
                used.add(id);
            const root = await fixtureParent(t);
            const domain = 'observatory';
            const input = await writeExternalSessionDesign(
                root,
                domain,
                (context) => addAllOperations(context, domain)
            );
            const options = sessionShellOptions(input, profile);
            const session = await renderProductShell({
                ...options,
                productRoot: root,
                toolsRoot: TOOLS_ROOT,
                prefix: 'ns',
            });
            const files = { ...session.files, ...session.seeds };
            const angular = profile === 'angular-pwa';
            const command = angular
                ? computeExternalAngularActionRequestTarget
                : computeExternalReactActionRequestTarget;
            const read = angular
                ? computeExternalAngularListQueryTarget
                : computeExternalReactListQueryTarget;
            const { definitions } = await writeExternalActionDefinitions(
                root,
                domain
            );
            const localized = session.inputs.some(
                ({ genre }) => genre === 'texts'
            );
            for (const [id, definitionPath] of Object.entries(definitions)) {
                const target = await command({
                    artifactRoot: root,
                    definitionPath: join(root, definitionPath),
                    definitionDocument: await readFile(
                        join(root, definitionPath)
                    ),
                    localized,
                    hostBindings: (model) => ({
                        services: {
                            [model.actions[0].transport.service_id]: host,
                        },
                    }),
                });
                for (const [path, content] of Object.entries(target.files))
                    files['/actions/' + id + '/' + path] = content;
            }
            const queryPath = join(
                root,
                await writeExternalQueryDefinition(root, domain)
            );
            const query = await read({
                artifactRoot: root,
                definitionPath: queryPath,
                definitionDocument: await readFile(queryPath),
                localized,
                hostBindings: () => host,
            });
            Object.assign(files, query.files);
            const messages = await catalog(root, input.design);
            for (const id of inventory(files, messages)) used.add(id);
            const composition = await sessionComposition(t, profile);
            for (const id of inventory(composition.files, messages))
                used.add(id);
            assert.deepEqual(
                [...used].sort(),
                [
                    ...Object.keys(SOCLE_MESSAGES_BY_PROFILE[profile]),
                    ...Object.keys(sessionMessages),
                ].sort()
            );
        }
    );

test('la garde refuse les textes sans catalogue indépendamment du nom des classes', () => {
    for (const [file, source] of [
        [
            'erreur.ts',
            "class Autre extends Error { constructor() { super('Texte figé'); } }",
        ],
        ['ecran.ts', "element.textContent = 'Texte figé';"],
        [
            'composition.ts',
            "const state = { message: valid ? result : 'Texte figé' };",
        ],
        ['page.tsx', 'const page = <p>Texte figé</p>;'],
        ['liaison.tsx', "const page = <p>{ready && 'Texte figé'}</p>;"],
        ['page.html', '<p>Texte figé</p>'],
        ['app.ts', "const component = { template: '<p>Texte figé</p>' };"],
    ])
        assert.throws(
            () => inventory({ [file]: source }),
            /SOCLE_TEXTE_EN_DUR/,
            file
        );
});

test('un identifiant absent du catalogue est refusé à chaque forme d’appel', () => {
    for (const [file, source] of [
        ['coque.ts', '$localize`:@@socle.unknown:Exemple`;'],
        ['page.html', '<p i18n="@@socle.unknown">Exemple</p>'],
        ['page.tsx', "m['socle.unknown']();"],
    ])
        assert.throws(
            () => inventory({ [file]: source }),
            /socle\.unknown/,
            file
        );
});

test('seul le diagnostic ESLint de la règle échappe aux textes affichés', () => {
    const path = 'apps/demo/eslint.config.mjs';
    const rule = `const rules = { 'no-restricted-syntax': ['error',
        ...[{ selector: 'ImportExpression', message: 'Import interdit' }]
    ] };`;
    inventory({ [path]: rule });
    const property = rule
        .replace('no-restricted-syntax', 'no-restricted-properties')
        .replace('selector', 'property');
    inventory({ [path]: property });
    for (const [file, source] of [
        ['page.ts', rule],
        // Le repère d'une règle ne vaut pas pour une autre.
        [path, rule.replace('selector', 'property')],
        [path, property.replace('property:', 'selector:')],
        [path, rule.replace('no-restricted-syntax', 'no-console')],
    ])
        assert.throws(
            () => inventory({ [file]: source }),
            /SOCLE_TEXTE_EN_DUR .* Import interdit/,
            source
        );
    assert.throws(
        () =>
            inventory({
                [path]: rule + "const erreur = { message: 'Texte figé' };",
            }),
        /SOCLE_TEXTE_EN_DUR .* Texte figé/
    );
});

test('seul le diagnostic d’une règle scellée de l’interface échappe aux textes affichés', () => {
    const message = "message: 'Texte interdit'";
    for (const [name, sound, altered] of [
        [
            'stylelint.config.mjs',
            `const rows = [{ id: 'hex', primary: true, severity: 'error', ${message} }];`,
            ["severity: 'error', ", ''],
        ],
        [
            'lint-advice.mjs',
            `const rows = [{ id: 'a', rule: 'b', motif: 'c', solution: 'd', ${message} }];`,
            ["motif: 'c', ", ''],
        ],
        [
            'stylelint.advice.config.mjs',
            `export default { rules: { 'color-no-hex': [true, { ${message} }] } };`,
            ['rules', 'autre'],
        ],
    ]) {
        const path = 'libs/demo-interface/' + name;
        inventory({ [path]: sound });
        assert.notEqual(sound.replace(...altered), sound);
        for (const [file, source] of [
            ['libs/demo-socle/' + name, sound],
            ['libs/demo-interface/src/' + name, sound],
            [path, sound.replace(...altered)],
        ])
            assert.throws(
                () => inventory({ [file]: source }),
                /SOCLE_TEXTE_EN_DUR .* Texte interdit/,
                file
            );
    }
});
