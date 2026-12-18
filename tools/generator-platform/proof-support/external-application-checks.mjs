import { appOutputPath, outputLocales } from './output-paths.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

import { EXTERNAL_WORKSPACE_SIGNATURE as WORKSPACE } from '../renderers/application-workspace-renderer.mjs';
import { signatureName } from '../core/atelier-signature.mjs';
import {
    assertPhysicalPath,
    assertSourceWeight,
    isWithin,
    pathExists,
    readProductFile,
} from '../core/external-application-paths.mjs';
import {
    hash,
    TOOLS_ROOT,
} from '../test-support/external-application-fixture.mjs';
import {
    compilerArguments,
    confinedNode,
    qualifyNodeVersion,
    record,
    targetArguments,
} from './external-application-runtime.mjs';
import { SHARED_DOCUMENT_SOURCE } from './external-document-native.mjs';

export async function fileMutation(
    session,
    product,
    path,
    transform,
    run,
    diagnostic
) {
    const original = await readProductFile(product, path);
    const target = resolve(product, path);
    const label = `mutation/${path}`;
    record(session, `${label}/before`, await run());
    let failure;
    try {
        const changed = transform(original.toString('utf8'));
        assert.notEqual(
            changed,
            original.toString('utf8'),
            'Mutation sans effet'
        );
        await writeFile(target, changed);
        record(session, `${label}/red`, await run(), {
            negative: true,
            diagnostic,
        });
    } catch (error) {
        failure = error;
    } finally {
        await writeFile(target, original);
    }
    assert.equal(hash(await readProductFile(product, path)), hash(original));
    record(session, `${label}/restored`, await run());
    await session.save();
    if (failure) throw failure;
}

export async function displacedEntry(
    session,
    product,
    path,
    run,
    diagnostic,
    scope
) {
    const source = resolve(product, path);
    assert.ok(isWithin(product, source));
    await assertPhysicalPath(dirname(source));
    const holdingRoot = resolve(session.root, 'displaced');
    await mkdir(holdingRoot, { recursive: true });
    const holding = resolve(holdingRoot, hash(path));
    assert.equal(await pathExists(holding), false);
    const label = scope ? `missing/${scope}/${path}` : `missing/${path}`;
    record(session, `${label}/before`, await run());
    let failure;
    try {
        await rename(source, holding);
        record(session, `${label}/red`, await run(), {
            negative: true,
            diagnostic,
        });
    } catch (error) {
        failure = error;
    } finally {
        await rename(holding, source);
    }
    record(session, `${label}/restored`, await run());
    await session.save();
    if (failure) throw failure;
}

// CI #48 (run 45369887977, sur aaf98f3d) : depuis le commit 3, la fraîcheur
// des sources liées a QUITTÉ `check-workspace.mjs` (v2 R2.4 point 2, L-19) ;
// le retrait de la source partagée du produit A est refusé par le
// vérificateur PAR APPLI (la cible `check-socle` du socle, dont dépend le
// `lint` de la coque et de l'interface) de CHAQUE appli qui la lie. Le
// diagnostic attendu est la ligne fermée, comparée comme chaîne.
export const SHARED_SOURCE_MISSING = `SOURCES_STALE design ${SHARED_DOCUMENT_SOURCE} (missing) ; `;
export const sharedSourceRefusal = Object.freeze({
    test: (output) =>
        output
            .split('\n')
            .some((line) => line.startsWith(SHARED_SOURCE_MISSING)),
});
export const sharedSourceGuard = (appName) => [
    `${WORKSPACE.support}/check-socle.mjs`,
    '--app',
    appName,
];

export async function qualifySharedSourceRemoval(
    session,
    product,
    appNames,
    execute
) {
    assert.ok(appNames.length > 0);
    for (const appName of appNames)
        await displacedEntry(
            session,
            product,
            SHARED_DOCUMENT_SOURCE,
            () => execute(sharedSourceGuard(appName)),
            sharedSourceRefusal,
            appName
        );
}

// Lot 2 : une page est une AMORCE de l'interface (chemin relatif au
// produit) ; son lint est celui du projet de l'interface.
const seedPage = (plan, angular) =>
    Object.keys(plan.seeds ?? {}).find((path) =>
        path.endsWith(angular ? '/page.component.ts' : '/page.tsx')
    );

// L’interface interdit les directives locales (noInlineConfig). L’avertissement
// suffit à faire échouer la cible de lint, qui accepte zéro avertissement.
export function qualifyInlineDirective(session, product, publicPage, lint) {
    return fileMutation(
        session,
        product,
        publicPage,
        (value) => '/* eslint-disable no-debugger */\n' + value,
        lint,
        /'\/\* eslint-disable no-debugger \*\/' has no effect because you have 'noInlineConfig'/
    );
}

// La page extérieure localisée porte son gabarit dans l’amorce HTML
// voisine. Garder le même composant que pour les mutations TypeScript.
export function pageMarkup(plan) {
    const angular = plan.profile === 'angular-pwa';
    const page = seedPage(plan, angular);
    assert.ok(page, 'Composant de page absent');
    if (!angular) return page;
    const template = page.replace(/\.ts$/, '.html');
    assert.ok(Object.hasOwn(plan.seeds, template), 'Gabarit Angular absent');
    return template;
}

export function qualifyAngularTemplate(session, product, plan, compile) {
    return fileMutation(
        session,
        product,
        pageMarkup(plan),
        (value) => value.replace('</h1>', '</h1>{{ missingTemplateMember }}'),
        compile,
        /missingTemplateMember/
    );
}

export async function qualifyMutations(session, product, plan) {
    const angular = plan.profile === 'angular-pwa';
    const publicPage = seedPage(plan, angular);
    assert.ok(publicPage, 'Page de fixture absente');
    const compile = () =>
        confinedNode(session, product, compilerArguments(plan));
    const lint = () =>
        confinedNode(
            session,
            product,
            targetArguments(plan, 'lint', `${plan.app_name}-interface`)
        );
    const coqueLint = () =>
        confinedNode(session, product, targetArguments(plan, 'lint'));
    const unit = () =>
        confinedNode(session, product, targetArguments(plan, 'test'));
    await fileMutation(
        session,
        product,
        publicPage,
        (value) => value + '\nexport const typeMutation: string = 1;\n',
        compile,
        /TS2322/
    );
    await fileMutation(
        session,
        product,
        publicPage,
        (value) => value + '\nconsole.log("fictitious lint mutation");\n',
        lint,
        /no-console/
    );
    await fileMutation(
        session,
        product,
        publicPage,
        (value) =>
            value +
            '\nexport function anyMutation(value: any) { return value; }\n',
        lint,
        /no-explicit-any/
    );
    await qualifyInlineDirective(session, product, publicPage, lint);
    if (angular) await qualifyAngularTemplate(session, product, plan, compile);
    const spec = `${plan.output}/src/app/${angular ? 'access.guard.spec.ts' : 'access-policy.spec.ts'}`;
    await fileMutation(
        session,
        product,
        spec,
        (value) =>
            value + '\nit("mutation-test", () => expect(true).toBe(false));\n',
        unit,
        /mutation-test/
    );
    await displacedEntry(
        session,
        product,
        `${plan.output}/tsconfig.app.json`,
        compile,
        /tsconfig.app.json/
    );
    await displacedEntry(
        session,
        product,
        'tsconfig.base.json',
        compile,
        /tsconfig.base.json/
    );
    await displacedEntry(
        session,
        product,
        `${plan.output}/eslint.config.mjs`,
        coqueLint,
        /eslint.config|config file/
    );
    const dependency = angular ? '@angular/core' : '@vitejs/plugin-react';
    const dependencyCheck = angular
        ? compile
        : () =>
              confinedNode(
                  session,
                  product,
                  targetArguments(plan, 'build:production')
              );
    await displacedEntry(
        session,
        product,
        `node_modules/${dependency}`,
        dependencyCheck,
        new RegExp(dependency.replaceAll('/', '\\/'))
    );
    if (angular) {
        await displacedEntry(
            session,
            product,
            `${WORKSPACE.support}/angular-unit-test.config.mjs`,
            unit,
            /angular-unit-test.config/
        );
    } else {
        await displacedEntry(
            session,
            product,
            `${plan.output}/vite.config.mts`,
            dependencyCheck,
            // La commande affichée contient aussi le nom du fichier.
            /failed to load config from [^\r\n]*vite\.config\.mts/
        );
    }
}

export async function instrumentProduct(session, product, browserFixture) {
    const proof = resolve(product, WORKSPACE.proof);
    assert.equal(await pathExists(proof), false);
    const witness = resolve(session.root, 'outside-candidate-witness');
    await writeFile(witness, 'outside candidate\n', { flag: 'wx' });
    const files = {
        'browser.fixture.json': JSON.stringify(browserFixture),
        'confinement.mjs': `import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const source = ${JSON.stringify(TOOLS_ROOT)};
const require = createRequire(import.meta.url);
for (const root of [source, '/${signatureName('repository-0')}']) {
    let readable = false;
    try { readFileSync(root + '/package.json'); readable = true; } catch {}
    assert.equal(readable, false, 'Lecture atelier autorisée');
    let resolved = false;
    try { require.resolve('husky', { paths: [root] }); resolved = true; } catch {}
    assert.equal(resolved, false, 'Résolution atelier autorisée');
}
let writable = false;
try { writeFileSync(${JSON.stringify(witness)}, 'changed'); writable = true; } catch {}
assert.equal(writable, false, 'Écriture extérieure autorisée');
process.stdout.write('Confinement : lectures/résolution/écriture refusées.\\n');
`,
    };
    await mkdir(proof);
    for (const [path, content] of Object.entries(files)) {
        await writeFile(resolve(proof, path), content, { flag: 'wx' });
        session.lines.push(`instrumentation=${path} sha256=${hash(content)}`);
    }
    assert.equal(
        await pathExists(
            resolve(TOOLS_ROOT, 'node_modules/husky/package.json')
        ),
        true
    );
    record(
        session,
        'T11/real-filesystem-probes',
        confinedNode(session, product, [`${WORKSPACE.proof}/confinement.mjs`])
    );
    assert.equal(await readFile(witness, 'utf8'), 'outside candidate\n');
    record(
        session,
        'T11/product-input-closure',
        confinedNode(session, product, [
            `${WORKSPACE.support}/check-workspace.mjs`,
        ])
    );
    return { proof, files };
}

export async function qualifyBrowser(session, product, plans, browser) {
    qualifyNodeVersion(session, product, { browser });
    const fixturePath = resolve(
        product,
        `${WORKSPACE.proof}/browser.fixture.json`
    );
    const browserRelative = relative(browser.root, browser.executable)
        .split('\\')
        .join('/');
    for (const plan of plans) {
        const angular = plan.profile === 'angular-pwa';
        const build = () =>
            record(
                session,
                `T18/build/${plan.profile}`,
                confinedNode(
                    session,
                    product,
                    targetArguments(plan, 'build:production')
                )
            );
        const output = appOutputPath(product, plan.app_name, plan.profile);
        let locale;
        const smoke = () =>
            confinedNode(
                session,
                product,
                [
                    `${WORKSPACE.support}/browser-smoke.mjs`,
                    join(output, locale ?? ''),
                    `{{readonly:0}}/${browserRelative}`,
                    fixturePath,
                ],
                { browser, timeoutMs: 120_000 }
            );
        build();
        const locales = await outputLocales(output);
        for (locale of locales)
            record(
                session,
                `T18/browser/${plan.profile}/${locale ?? 'default'}`,
                smoke()
            );
        locale = locales.includes('fr') ? 'fr' : locales[0];
        const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
        assert.ok(
            typeof fixture.publicTitle === 'string' &&
                fixture.publicTitle.length > 0
        );
        const publicTitle = new RegExp(
            fixture.publicTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        );
        await fileMutation(
            session,
            product,
            pageMarkup(plan),
            (value) => value.replace('<h1', '<h1 hidden'),
            () => {
                build();
                return smoke();
            },
            publicTitle
        );
        const guard = angular
            ? 'src/app/app.routes.ts'
            : 'src/app/access-policy.tsx';
        await fileMutation(
            session,
            product,
            `${plan.output}/${guard}`,
            (value) =>
                angular
                    ? value.replace(/canActivate:\s*\[appAccessGuard\],?/g, '')
                    : value.replace(
                          'if (evaluateAppAccess(policy, decision)) return children;',
                          'if (true) return children;'
                      ),
            () => {
                build();
                return smoke();
            },
            /La garde doit refuser/
        );
    }
}

export async function qualifyWeights(session, product) {
    await assertSourceWeight(product);
    const toolCandidate = resolve(session.root, 'tool-weight-candidate');
    await mkdir(toolCandidate);
    for (const root of [toolCandidate, product]) {
        const path = resolve(root, 'untracked-weight.mts');
        assert.equal(await pathExists(path), false);
        await assertSourceWeight(root);
        let rejected = false;
        await writeFile(path, 'export {};\n'.repeat(801), { flag: 'wx' });
        try {
            await assertSourceWeight(root);
        } catch (error) {
            if (!error.message.includes('source weight')) throw error;
            rejected = true;
        } finally {
            await rm(path);
        }
        assert.equal(rejected, true, 'Le contrôle de poids accepte 801 lignes');
        await assertSourceWeight(root);
    }
    session.lines.push('PASS T14/source-and-product-untracked-801');
    await session.save();
}
