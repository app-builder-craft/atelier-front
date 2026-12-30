import assert from 'node:assert/strict';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const SKILLS = [
    'playwright-cli',
    'playwright-component-testing',
    'playwright-trace',
];
const GUIDED_PACKAGES = [
    '@angular/core',
    '@angular/material',
    'react',
    'react-dom',
    'nx',
    'vite',
    'vitest',
    'typescript',
    '@playwright/test',
];

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function contained(directory, file) {
    const path = relative(directory, file);
    return (
        path &&
        path !== '..' &&
        !path.startsWith('..' + sep) &&
        !isAbsolute(path)
    );
}

function checkGuide(directory, path) {
    assert.ok(
        typeof path === 'string' && path.endsWith('.md') && !isAbsolute(path),
        'Chemin du guide Markdown invalide'
    );
    const requested = resolve(directory, path);
    assert.ok(
        contained(directory, requested),
        'Chemin du guide hors du paquet'
    );
    assert.ok(
        statSync(requested, { throwIfNoEntry: false })?.isFile(),
        `guide absent : ${path}`
    );
    const file = realpathSync(requested);
    assert.ok(contained(directory, file), 'Guide hors du paquet');
    assert.ok(readFileSync(file, 'utf8').trim(), `guide vide : ${path}`);
}

export function checkOfficialGuides(root, declared) {
    const lock = ts.parseConfigFileTextToJson(
        'bun.lock',
        readFileSync(join(root, 'bun.lock'), 'utf8')
    );
    assert.ok(!lock.error, 'bun.lock illisible');
    const versions = {};
    const modules = join(realpathSync(root), 'node_modules');
    for (const name of GUIDED_PACKAGES.filter((name) =>
        Object.hasOwn(declared, name)
    )) {
        const file = realpathSync(join(modules, name, 'package.json'));
        assert.ok(contained(modules, file), `Paquet hors du dépôt : ${name}`);
        const pkg = readJson(file);
        const identity = lock.config.packages?.[name]?.[0];
        assert.equal(
            identity,
            `${name}@${pkg.version}`,
            `Version installée hors verrou : ${name}`
        );
        versions[name] = pkg.version;
        if (name === '@angular/core')
            checkGuide(dirname(file), pkg.angular?.bestPractices?.path);
        if (name === '@playwright/test') {
            const runner = createRequire(file).resolve(
                'playwright/package.json'
            );
            const core = createRequire(runner).resolve(
                'playwright-core/package.json'
            );
            for (const dependency of [runner, core]) {
                assert.ok(
                    contained(modules, realpathSync(dependency)),
                    'Playwright hors du dépôt'
                );
                assert.equal(
                    readJson(dependency).version,
                    pkg.version,
                    'Version installée de Playwright'
                );
            }
            for (const skill of SKILLS)
                checkGuide(
                    dirname(realpathSync(core)),
                    `lib/tools/skills/${skill}/SKILL.md`
                );
        }
    }
    if (versions.react)
        assert.equal(
            versions['react-dom'],
            versions.react,
            'Versions React et React DOM'
        );
}

// Les règles d’écran, livrées telles quelles à chaque produit.
export const screenRules = () =>
    readFileSync(
        new URL('../conventions/references/regles-ecran.md', import.meta.url),
        'utf8'
    );

export function renderOfficialGuides(profiles, packages) {
    const version = (name) => packages[name]?.version;
    const angular =
        profiles.includes('angular-pwa') && version('@angular/core');
    const react = profiles.includes('react-spa') && version('react');
    const vite = profiles.includes('react-spa') && version('vite');
    const nx = version('nx');
    const vitest = version('vitest');
    const [tsMajor, tsMinor] = version('typescript')?.split('.') ?? [];
    const help = [
        angular &&
            `- Angular. Lis d’abord le Markdown indiqué par \`angular.bestPractices.path\` dans \`node_modules/@angular/core/package.json\`, puis [la skill officielle au tag v${angular}](https://github.com/angular/angular/tree/v${angular}/skills/dev-skills/angular-developer). Si le produit utilise Material, lis ses types et [les sources des composants](https://github.com/angular/components) au tag \`v<version de @angular/material>\`.`,
        angular &&
            '- Dans les gabarits HTML, consulte les suggestions du [Service de langage Angular](https://angular.dev/tools/language-service) pour les entrées, sorties et composants dépréciés, et ouvre la définition d’un tube pour vérifier sa déclaration.',
        react &&
            `- React. Choisis la documentation de la majeure ${react.split('.')[0]} dans [React Versions](https://react.dev/versions) et vérifie les API dans [les sources au tag v${react}](https://github.com/facebook/react/tree/v${react}).`,
        vite &&
            `- Vite. Lis [la documentation au tag v${vite}](https://github.com/vitejs/vite/tree/v${vite}/docs).`,
        nx &&
            `- Lis [les sources de Nx au tag ${nx}](https://github.com/nrwl/nx/tree/${nx}/packages).`,
        vitest &&
            `- Lis [la documentation de Vitest au tag v${vitest}](https://github.com/vitest-dev/vitest/tree/v${vitest}/docs).`,
        tsMinor &&
            `- Lis [les notes de TypeScript ${tsMajor}.${tsMinor}](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-${tsMajor}-${tsMinor}.html).`,
        version('@playwright/test') &&
            '- Playwright. Lis les skills sous `lib/tools/skills` dans le `playwright-core` résolu par `@playwright/test → playwright → playwright-core`.',
    ].filter(Boolean);
    // Les bancs natifs réutilisent le renderer sans paquets à documenter.
    if (help.length === 0) return '';
    return [
        '## Aides officielles',
        '',
        'Ta mémoire peut être dépassée. Avant d’utiliser un composant ou une API, lis la page officielle de la version installée et donne-lui la priorité en cas d’écart.',
        '',
        'Travaille à la racine du produit. `bun run check:workspace` vérifie que les versions installées sont celles du verrou.',
        '',
        ...help,
        '',
        'Utilise les types et commandes locales. Signale toute aide manquante. Garde les données, chemins et code du produit hors des services externes et conserve les dépendances verrouillées.',
        '',
    ].join('\n');
}

function faultGuide() {
    const file = new URL('../docs/agents/module.md', import.meta.url);
    return readFileSync(file, 'utf8')
        .split(/(?=^## )/m)
        .filter((part) =>
            /^## (Fautes surprises|Cinq règles d’écriture des parcours)$/m.test(
                part
            )
        )
        .join('');
}

/** Les consignes livrées à l'agent qui travaille dans un produit. */
export const renderProductGuides = (profiles, packages, screenGuide) => ({
    'AGENTS.md':
        '# Règles du produit\n\nEntrées et contrats approuvés uniquement. Angular et React restent natifs et séparés.\nAucun secret, HAR, environnement réel, appel serveur implicite ni publication sans accord.\nCompiler, linter sans avertissement et tester chaque cible après modification.\nLors d’une grosse mise à jour d’Angular, de React ou d’une bibliothèque d’écrans, prenez des captures avant et après et faites-les regarder par une personne.\nUne PR d’écran ne touche pas aux contrôles.\n\n' +
        renderOfficialGuides(profiles, packages) +
        `\n## Dessiner un écran\n\nLis les [règles d’écran](./${screenGuide}) avant de dessiner et adapte-les à l’écran. Dans ta remise, indique les repères dont tu t’écartes et pourquoi.\n` +
        `\n${faultGuide()}`,
    [screenGuide]: screenRules(),
});
