import { workspaceImportPolicy } from './product-test-imports.mjs';
import { renderProductGuides } from '../../official-guides.mjs';
import { interfaceFileSupport } from '../core/interface-file-types.mjs';
import { codeRules } from '../core/interface-code.mjs';
import { RENAME_TREE, WORKING_TREE } from '../core/application-transaction.mjs';
import {
    INTERFACE_RESTRICTED_SYNTAX,
    inspectedImports,
} from './product-import-policy.mjs';
export { INTERFACE_RESTRICTED_SYNTAX };
import { localPaths } from './client-bundle-config.mjs';
import {
    productSourceWeight,
    sourceGlob,
    sourcePattern,
    reservedSourceName,
    projectSources,
    scriptPattern,
} from './product-source-weight.mjs';
import { interfaceStylesCheck } from './product-interface-styles.mjs';
import { CHECK_STYLES } from './library-project-targets.mjs';
import { messagesCheck } from './product-messages-check.mjs';
import { documentTitleSupport } from './product-document-title.mjs';
import { browserSmoke } from './product-browser-smoke.mjs';
import { reactTextRules } from './react-text-lint-rules.mjs';
import { renderedTextRules } from './text-lint-rules.mjs';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { PRODUCT_HOOKS } from '../core/external-application-paths.mjs';
import {
    canonicalizeGeneratedFiles,
    generatedFormat,
} from '../core/canonicalize-generated.mjs';
import { stableStringify } from '../core/generation-manifest.mjs';
import {
    ALIAS_SCOPES,
    APPS_ROOT,
    INTERFACE_FREE_DIR,
    interfaceLibraryName,
    LIBS_ROOT,
    LAYER_CONSTRAINTS,
    RELAY_API_PREFIX,
    ROOT_PATH_ALIASES,
    SERVICE_WORKER_POLICY,
    socleCoqueAlias,
    socleLibraryName,
    DOCUMENT_TITLE_MODULE,
    DOCUMENT_TITLE_TYPES,
} from '../core/socle-names.mjs';
import {
    EXTERNAL_CSP_HEADER_PATH,
    renderCspHeaderTemplate,
    withCspMeta,
} from './external-content-security-policy.mjs';
import { socleCheck } from './product-socle-check.mjs';
import {
    FAULTS_COMMAND,
    PAGES_COMMAND,
    PAGES_DEV_PACKAGES,
    renderPagesWorkspace,
} from './pages-produit.mjs';
import {
    renderProductProtection,
    VERSIONS_COMMAND,
    versionsScript,
    VERIFY_COMMAND,
} from './product-protection.mjs';
import {
    cliConsumerSupport,
    workspacePluginConsumers,
} from './product-cli-consumers.mjs';
export { workspacePluginConsumers };

// Disposition unique du produit extérieur, consommée aussi par ses preuves et gardes.
export const EXTERNAL_WORKSPACE_SIGNATURE = Object.freeze({
    manifest: SIGNATURE_FILES.workspaceManifest,
    support: SIGNATURE_FILES.support,
    proof: SIGNATURE_FILES.proof,
});

export const SHELL_PACKAGES = Object.freeze({
    common: {
        dependencies: ['tslib'],
        devDependencies: [
            'nx',
            'typescript',
            'eslint',
            'globals',
            '@eslint/js',
            'typescript-eslint',
            '@nx/eslint',
            // Lot 2, commit 2 : `@nx/enforce-module-boundaries`, importé par
            // l'ESLint racine du produit (v1 §12.3).
            '@nx/eslint-plugin',
            '@nx/web',
            'prettier',
            'stylelint',
            ...PAGES_DEV_PACKAGES,
            'vitest',
            '@vitest/eslint-plugin',
            'jsdom',
            'sass',
            '@types/node',
        ],
    },
    'angular-pwa': {
        dependencies: [
            '@angular/common',
            '@angular/compiler',
            '@angular/core',
            '@angular/localize',
            '@angular/platform-browser',
            '@angular/router',
            'rxjs',
        ],
        devDependencies: [
            '@angular/build',
            '@angular/compiler-cli',
            'angular-eslint',
            '@angular-devkit/core',
            '@angular-devkit/architect',
        ],
    },
    'react-spa': {
        dependencies: ['react', 'react-dom', 'react-router'],
        devDependencies: [
            '@nx/js',
            '@nx/react',
            '@nx/vite',
            '@nx/vitest',
            '@vitejs/plugin-react',
            '@types/react',
            '@types/react-dom',
            'vite',
            'eslint-plugin-react-hooks',
            // Lot 2, étape D, commit 12 : accessibilité bloquante en React
            // (cadrage, point 5 A ; décision du propriétaire Q5).
            'eslint-plugin-jsx-a11y-x',
        ],
    },
});

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function productCheck() {
    return `import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { basename, dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const packageName = (name) => name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0];
const ignored = new Set(['.git', 'node_modules', '.nx', '.angular', 'dist', 'coverage', 'tmp']);
// Lot 2 : disposition des trois racines d'une appli et alias admis, tirés de
// la source unique de l'atelier (socle-names.mjs) au rendu.
const PATHS = ${JSON.stringify(ROOT_PATH_ALIASES)};
const LOCAL_PATHS = ${JSON.stringify([localPaths('<app>', false), localPaths('<app>', true)])};
async function localProjects(name) {
    const tables = JSON.parse(JSON.stringify(LOCAL_PATHS).replaceAll('<app>',name));
    const program = JSON.parse(await readFile(resolve(root,APPS,name,'tsconfig.app.json'),'utf8'));
    assert.deepEqual(program.compilerOptions.paths,{...tables[0],...tables[1]},'Alias du programme '+name);
    for (const [index,project] of [APPS+'/'+name, LIBS+'/'+name+SUFFIXES[1]].entries()) {
        const read = async file => JSON.parse(await readFile(resolve(root,project,file),'utf8'));
        const expected = tables[index];
        assert.deepEqual((await read('tsconfig.json')).compilerOptions.paths,expected,'Alias du projet '+project);
        assert.deepEqual((await read('project.json')).implicitDependencies,[name+SUFFIXES[0]],'Dépendance du projet '+project);
    }
}
// Copies de travail d'une commande de l'atelier, à côté des racines d'une appli :
// son état d'avant ou d'après. Ce ne sont pas des sources du produit.
const workingTrees = [${WORKING_TREE}, ${RENAME_TREE}];
const workingTree = (directory, name) => [APPS, LIBS].some((space) => directory === resolve(root, space)) && workingTrees.some((tree) => tree.test(name));
function sourceProject(path) {
    const relative=path.slice(root.length+1);
    const app=appOf(relative);
    if (!app) return;
    const [space,entry]=relative.split('/');
    const project=space+'/'+entry;
    const ui=space===LIBS && entry===app+SUFFIXES[1];
    const shell=space===APPS;
    if (!ui && !shell) return;
    // Les configurations hors des sources sont scellées par exactApplication.
    if (!relative.startsWith(project+'/'+INTERFACE_FREE)) return;
    return {app,project,ui,shell};
}
${workspaceImportPolicy()}
const ALIAS_SCOPES = ${JSON.stringify(ALIAS_SCOPES)};
const APPS = ${JSON.stringify(APPS_ROOT)};
const LIBS = ${JSON.stringify(LIBS_ROOT)};
const SUFFIXES = ${JSON.stringify([socleLibraryName(''), interfaceLibraryName('')])};
const INTERFACE_FREE = ${JSON.stringify(INTERFACE_FREE_DIR + '/')};
const APP_MANIFEST = ${JSON.stringify(SIGNATURE_FILES.appManifest)};

// Écart nommé : la sortie le cite (chemin relatif au produit, rien de local).
export class WorkspaceDrift extends Error {}
const drift = (message) => { throw new WorkspaceDrift(message); };

${interfaceFileSupport}
${workspacePluginConsumers.toString()}
${cliConsumerSupport}

${stableStringify.toString()}

// Appli d'un chemin relatif au produit : sa coque, ou l'une de ses deux
// bibliothèques.
function appOf(path) {
    const [space, entry] = path.split('/');
    if (space === APPS) return entry ?? null;
    if (space === LIBS && entry) for (const suffix of SUFFIXES) if (entry.endsWith(suffix)) return entry.slice(0, -suffix.length);
    return null;
}

async function treeFiles(directory, prefix, found) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = prefix + entry.name;
        if (entry.isSymbolicLink()) drift('Lien dans une racine de l’appli : ' + path);
        if (entry.isDirectory()) await treeFiles(resolve(directory, entry.name), path + '/', found);
        else if (entry.isFile()) found.push(path);
        else drift('Entrée spéciale dans une racine de l’appli : ' + path);
    }
    return found;
}

// Lot 2 (v1 §4.2, V3.1 point 4) : coque et socle EXACTS ; interface exacte
// hors de ses sources, libres. Tout fichier possédé est vérifié par empreinte.
async function exactApplication(app) {
    const free = [];
    const owned = new Map(app.generated_files.map((file) => [file.path, file]));
    for (const file of app.generated_files) {
        let bytes;
        try { bytes = await readFile(resolve(root, file.path)); }
        catch { drift('Fichier possédé absent : ' + file.path); }
        if (hash(bytes) !== file.sha256) drift('Fichier possédé modifié hors du générateur : ' + file.path);
    }
    const { seal_sha256: seal, ...ownership } = app.ownership ?? {};
    if (!seal || hash(stableStringify({ ...app, ownership })) !== seal) drift('Sceau de l’appli invalide : ' + app.app_name);
    const roots = [APPS + '/' + app.app_name, ...SUFFIXES.map((suffix) => LIBS + '/' + app.app_name + suffix)];
    for (const [index, prefix] of roots.entries()) {
        for (const path of await treeFiles(resolve(root, prefix), prefix + '/', [])) {
            if (owned.has(path) || path === roots[0] + '/' + APP_MANIFEST) continue;
            if (index === 2 && path.startsWith(prefix + '/' + INTERFACE_FREE)) free.push(path);
            else drift('Fichier ajouté hors du générateur : ' + path);
        }
    }
    checkInterfaceFiles(app.profile, roots[2] + '/' + INTERFACE_FREE, free, drift);
    for (const path of free) {
        if (!/\\.(?:${sourcePattern})$/.test(path)) drift('Extension de source inconnue : '+path);
        if (${reservedSourceName}.test(basename(path))) drift('Configuration interdite dans les sources libres : '+path);
    }
    return roots;
}

${productSourceWeight()}
function inspectSources(found,declared,consumers){
    for (const [path, content] of found) {
        if (!/\\.(?:${scriptPattern})$/.test(path)) continue;
        const origin=sourceProject(path);
        const ast = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
        function inspect(node) {
            let name;
            if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) name = node.moduleSpecifier.text;
            ${inspectedImports()}
            if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) name=node.argument.literal.text;
            if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) name=node.moduleReference.expression?.text;
            if (ts.isCallExpression(node) && (node.expression.kind===ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text==='require')) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) name=node.arguments[0].text;
            if (name) {
                if (testingImport(path,name,origin)) { ts.forEachChild(node, inspect); return; }
                localImport(path,name);
                if (name.startsWith('.')) {
                    assert.ok(resolve(dirname(path), name).startsWith(root + '/'), 'Import relatif hors produit');
                } else if (ALIAS_SCOPES.some((scope) => name.startsWith(scope))) {
                    // Alias du socle et de l'interface : résolus par les tsconfig,
                    // jamais un paquet (garde du catalogue de l'atelier).
                } else if (!name.startsWith('node:') && !builtinModules.includes(name)) {
                    assert.ok(!name.startsWith('/') && !name.includes(':'), 'Import extérieur');
                    const consumer = packageName(name);
                    assert.ok(Object.hasOwn(declared, consumer), 'Import non déclaré');
                    consumers.add(consumer);
                    const owner = appOf(path.slice(root.length + 1));
                    if (owner && path.includes('/src/')) {
                        const app = JSON.parse(ts.sys.readFile(resolve(root, APPS, owner, APP_MANIFEST)) ?? '{}');
                        if (app.profile === 'angular-pwa') assert.ok(!/^react(?:$|-|\\/)/.test(name), 'Import React dans Angular');
                        if (app.profile === 'react-spa') assert.ok(!name.startsWith('@angular/'), 'Import Angular dans React');
                    }
                }
            }
            ts.forEachChild(node, inspect);
        }
        inspect(ast);
    }
}
export async function checkWorkspace() {
    const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
    const manifest = JSON.parse(await readFile(resolve(root, '${EXTERNAL_WORKSPACE_SIGNATURE.manifest}'), 'utf8'));
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };
    assert.equal(manifest.kind, 'application-workspace-manifest');
    assert.deepEqual(Object.keys(declared).sort(), Object.keys(manifest.packages).sort(), 'Fermeture des packages');
    for (const file of manifest.files) {
        assert.equal(hash(await readFile(resolve(root, file.path))), file.sha256, 'Configuration modifiée');
    }
    for (const [name, version] of Object.entries(declared)) {
        assert.match(version, /^\\d+\\.\\d+\\.\\d+(?:-[a-zA-Z0-9.-]+)?$/);
        assert.equal(version, manifest.packages[name].version);
        const path = resolve(root, 'node_modules', name, 'package.json');
        const physical = await realpath(path);
        assert.ok(physical.startsWith(resolve(root, 'node_modules') + '/'), 'Dépendance hors produit');
        assert.equal(JSON.parse(await readFile(path, 'utf8')).version, version, 'Version installée');
    }
    const base = JSON.parse(await readFile(resolve(root, 'tsconfig.base.json'), 'utf8'));
    assert.equal(base.compilerOptions.strict, true);
    assert.deepEqual(base.compilerOptions.paths, PATHS, 'Alias du produit');
    assert.equal(base.extends, undefined);
    const found = [];
    const expected=new Map();
    for(const entry of await readdir(resolve(root,APPS),{withFileTypes:true})){
        if(!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const app=JSON.parse(await readFile(resolve(root,APPS,entry.name,APP_MANIFEST),'utf8'));
        assert.equal(app.app_name,entry.name,'Nom du manifeste');
        await exactApplication(app);
        await localProjects(entry.name);
        const prefix=LIBS+'/'+entry.name+SUFFIXES[0]+'/';
        for(const file of app.generated_files) if(file.path.startsWith(prefix)) expected.set(resolve(root,file.path),file.sha256);
    }
    await sources(root,found,expected);
    const nx = JSON.parse(await readFile(resolve(root, 'nx.json'), 'utf8'));
    const consumers = workspacePluginConsumers(nx.plugins, declared);
    inspectSources(found,declared,consumers);
    const profiles = new Set();
    const names = new Set();
    for (const entry of await readdir(resolve(root, 'apps'), { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const appRoot = resolve(root, 'apps', entry.name);
        const app = JSON.parse(await readFile(resolve(appRoot, '${SIGNATURE_FILES.appManifest}'), 'utf8'));
        profiles.add(app.profile);
        names.add(entry.name);
        // Lot 2, commit 3 : la fraîcheur des sources liées est vérifiée par
        // appli, dans \`check-socle.mjs\` (\`staleSources\`, liaison \`sources\`).
        for (const projectRoot of await exactApplication(app)) {
            await collectProjectConsumers({
                root, projectRoot, app, declared, packages: manifest.packages, consumers, hash, drift,
            });
        }
    }
    try {
        for (const entry of await readdir(resolve(root, LIBS), { withFileTypes: true })) {
            if (entry.name.startsWith('.')) continue;
            const owner = appOf(LIBS + '/' + entry.name);
            if (!entry.isDirectory() || !owner || !names.has(owner)) drift('Entrée de bibliothèque sans appli : ' + LIBS + '/' + entry.name);
        }
    } catch (error) {
        if (error instanceof WorkspaceDrift || error?.code !== 'ENOENT') throw error;
    }
    const native = new Set(['nx', 'typescript', 'eslint', 'prettier', 'jsdom', 'sass', 'vite', 'tslib', '@types/node', '@types/react', '@types/react-dom', '@nx/react', '@angular/compiler', '@angular/compiler-cli', '@angular/localize', '@angular-devkit/core', '@angular-devkit/architect', 'rxjs']);
    // The prepared workspace may contain the qualified build-tool union
    // before its second application exists. Enforce actual consumers once
    // each declared profile has an application; never permit an extra package.
    if (manifest.profiles.every((profile) => profiles.has(profile))) {
        for (const name of Object.keys(declared)) assert.ok(consumers.has(name) || native.has(name), 'Paquet direct sans consommateur');
    }
    assert.ok((await lstat(resolve(root, 'bun.lock'))).isFile(), 'Verrou requis');
    process.stdout.write('Workspace : configurations, imports, versions et poids vérifiés.\\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    checkWorkspace().catch((error) => {
        process.stderr.write(error instanceof WorkspaceDrift ? 'Échec du contrat workspace : ' + error.message + '.\\n' : 'Échec du contrat workspace.\\n');
        process.exitCode = 1;
    });
}
`;
}

export async function renderApplicationWorkspace(options) {
    const {
        profiles,
        packages,
        packageManager,
        engines,
        githubRepository,
        reviewOwner,
        repositoryRoot,
    } = options;
    const group = (key) =>
        Object.fromEntries(
            Object.entries(packages)
                .filter(([, value]) => value.group === key)
                .map(([name, value]) => [name, value.version])
                .sort(([a], [b]) => a.localeCompare(b))
        );
    const modules = profiles.map((profile, index) => ({
        profile,
        name: 'interfaceRules' + index,
        path: `${EXTERNAL_WORKSPACE_SIGNATURE.support}/eslint-${profile}.mjs`,
    }));
    const screenGuide = `${EXTERNAL_WORKSPACE_SIGNATURE.support}/regles-ecran.md`;
    const files = {
        ...(await renderPagesWorkspace(profiles)),
        ...(await renderProductProtection(options)),
        ...Object.fromEntries(
            modules.map(({ profile, path }) => [
                path,
                `export default ${JSON.stringify(codeRules(profile))};\n`,
            ])
        ),
        'package.json': json({
            name: `@${githubRepository.toLowerCase()}`,
            version: '0.0.0',
            private: true,
            type: 'module',
            packageManager,
            engines,
            overrides: options.packageOverrides,
            workspaces: ['apps/*'],
            scripts: {
                verify: VERIFY_COMMAND,
                'check:workspace': `node ${EXTERNAL_WORKSPACE_SIGNATURE.support}/check-workspace.mjs`,
                [VERSIONS_COMMAND]: versionsScript,
                build: 'node node_modules/nx/dist/bin/nx.js run-many -t build --configuration=production --skipNxCache',
                lint: 'node node_modules/nx/dist/bin/nx.js run-many -t lint --skipNxCache',
                test: 'node node_modules/nx/dist/bin/nx.js run-many -t test --skipNxCache',
                'test:pages': PAGES_COMMAND,
                'test:fautes': FAULTS_COMMAND,
                'format:check':
                    'node node_modules/prettier/bin/prettier.cjs --check .',
            },
            dependencies: group('dependencies'),
            devDependencies: group('devDependencies'),
        }),
        'nx.json': json({
            $schema: './node_modules/nx/schemas/nx-schema.json',
            analytics: false,
            defaultBase: 'main',
            workspaceLayout: { appsDir: 'apps', libsDir: 'libs' },
            namedInputs: {
                default: [
                    '{projectRoot}/**/*',
                    '{workspaceRoot}/tsconfig.base.json',
                    '{workspaceRoot}/eslint.config.mjs',
                    ...modules.map(({ path }) => '{workspaceRoot}/' + path),
                ],
            },
            targetDefaults: {
                build: { cache: false },
                test: { cache: false },
                lint: { cache: false, options: { 'max-warnings': 0 } },
                typecheck: { cache: false },
            },
            plugins: [
                {
                    plugin: '@nx/eslint/plugin',
                    options: { targetName: 'lint' },
                },
                ...(profiles.includes('react-spa')
                    ? [
                          {
                              plugin: '@nx/js/typescript',
                              options: {
                                  typecheck: { targetName: 'typecheck' },
                              },
                          },
                          { plugin: '@nx/vite/plugin' },
                          {
                              plugin: '@nx/vitest',
                              options: {
                                  testTargetName: 'test',
                                  testMode: 'run',
                              },
                          },
                      ]
                    : []),
            ],
        }),
        'tsconfig.base.json': json({
            compilerOptions: {
                target: 'ES2022',
                module: 'ESNext',
                moduleResolution: 'bundler',
                lib: ['ES2022', 'DOM', 'DOM.Iterable'],
                strict: true,
                noImplicitOverride: true,
                noFallthroughCasesInSwitch: true,
                noPropertyAccessFromIndexSignature: true,
                forceConsistentCasingInFileNames: true,
                skipLibCheck: true,
                isolatedModules: true,
                experimentalDecorators: true,
                importHelpers: true,
                resolveJsonModule: true,
                esModuleInterop: true,
                allowSyntheticDefaultImports: true,
                // Lot 2 (V3.4 point 1) : deux motifs FIXES, sans préfixe ni nom
                // d'appli ; aucune commande n'a plus à toucher ce fichier.
                paths: ROOT_PATH_ALIASES,
            },
        }),
        'eslint.config.mjs': `import js from '@eslint/js';
import nx from '@nx/eslint-plugin';
import ts from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';
${modules.map(({ name, path }) => `import ${name} from './${path}';`).join('\n')}

// Frontières natives (lot 2, commit 2) : contraintes de COUCHE, fixes, en
// DONNÉES ; chaque projet redéclare la règle en entier avec la contrainte de
// son appli. Entrée \`no-restricted-imports\` de l'interface, en DONNÉES.
export const LAYER_CONSTRAINTS = ${JSON.stringify(LAYER_CONSTRAINTS)};
export const SOCLE_COQUE_RESTRICTION = { patterns: [{ group: [${JSON.stringify(socleCoqueAlias('*'))}, '@socle-client/**/../**'], message: "L'entrée de la coque n'est pas une API de l'interface." }] };
// Revue Fable de l'étape A, B-3 : des formes de Vite que la règle de Nx ne
// voit pas (chemin passé à \`import.meta.glob\`, \`new Worker(new URL(…))\`,
// types de Vite tirés par une directive) atteindraient le socle depuis
// l'interface ; deux règles STANDARD les ferment, en DONNÉES. Invariant :
// AUCUN \`import.meta\` dans l'interface (une URL relative à
// \`import.meta.url\` fait publier le fichier visé par la construction).
export const INTERFACE_RESTRICTED_SYNTAX = ${JSON.stringify(INTERFACE_RESTRICTED_SYNTAX)};
export const INTERFACE_CODE = { ${modules.map(({ profile, name }) => `'${profile}': ${name}`).join(', ')} };
export const TEXT_RULES = ${renderedTextRules(profiles.includes('react-spa') ? { react: reactTextRules() } : {})};

export default [
    { files: ['libs/*-interface/src/**/*.e2e.ts'], plugins: { playwright }, rules: { 'playwright/no-page-pause': 'error' } },
    { ignores: ['node_modules/**', 'dist/**', 'coverage/**', '.nx/**', '.angular/**', 'tmp/**', 'apps/.*-candidate-*/**', 'apps/.*-previous-*/**', 'libs/.*-candidate-*/**', 'libs/.*-previous-*/**'] },
    { ...js.configs.recommended, files: ['**/*.mjs', '**/*.js'], languageOptions: { globals: { process: 'readonly', Buffer: 'readonly', URL: 'readonly', self: 'readonly', caches: 'readonly', fetch: 'readonly' } } },
    ...ts.configs.recommended,
    { files: ['${sourceGlob}'], rules: { 'no-console': 'error', 'no-debugger': 'error', '@typescript-eslint/no-explicit-any': 'error' } },
    { files: ['${sourceGlob}'], plugins: { '@nx': nx } },
    { files: ['${projectSources}'], rules: { '@nx/enforce-module-boundaries': ['error', { allow: [], depConstraints: LAYER_CONSTRAINTS }] } },
];
`,
        '.prettierrc.json': json(generatedFormat),
        '.prettierignore':
            'node_modules/\ndist/\ncoverage/\n.nx/\n.angular/\nbun.lock\ntmp/\n# Entrées liées par leur empreinte : les remettre en forme casserait le lien.\ndescriptions/\n',
        '.gitignore':
            'node_modules/\ndist/\ncoverage/\n.nx/\n.angular/\ntmp/\n.env\n.env.*\n*.har\napps/.*-candidate-*/\napps/.*-previous-*/\napps/.*.generation-lock*/\nlibs/.*-candidate-*/\nlibs/.*-previous-*/\nlibs/.*.generation-lock*/\n',
        'README.md': `# Workspace applicatif\n\nProfils natifs : ${profiles.join(', ')}.\n\nDépôt : ${githubRepository}. Relecture : @${reviewOwner}.\n\nInstaller les dépendances avec bun install --frozen-lockfile --ignore-scripts depuis cette racine ; le verrou candidat attend sa qualification native.\nLes entrées approuvées vivent ici. Aucun lien vers les outils de création.\nActivez le crochet dans chaque clone avec \`git config --local core.hooksPath ${repositoryRoot ? 'web/' : ''}${PRODUCT_HOOKS}\`, puis lancez \`bun run verify\`.\n\n## Versions de l’atelier\n\n${repositoryRoot ? 'Dans ce dépôt, lance les commandes depuis `web/`. Les deux workflows livrés ici servent de modèles pour la configuration GitHub à la racine. La veille interroge atelier-web.\n\nPour revoir une mise à jour depuis l’atelier, lance `bun run update-app --repository-root "$P" --target-root "$P/web" --dry-run`, avec `$P` le chemin absolu physique du dépôt. Garde ces deux chemins à l’application du plan et à la reprise.\n\n' : ''}Chaque lundi, GitHub ouvre une issue si l’atelier a des versions plus récentes et la ferme une fois le produit à jour. Lance \`bun run ${VERSIONS_COMMAND}\` à tout moment pour la même comparaison des versions communes aux deux verrous.\n`,
        ...renderProductGuides(profiles, packages, screenGuide),
        [`${EXTERNAL_WORKSPACE_SIGNATURE.support}/${DOCUMENT_TITLE_MODULE}`]:
            documentTitleSupport(),
        [`${EXTERNAL_WORKSPACE_SIGNATURE.support}/${DOCUMENT_TITLE_TYPES}`]:
            'export function insertDocumentTitle(html: string, titles: Record<string, string>, locale: string): string;\n',
        [`${EXTERNAL_WORKSPACE_SIGNATURE.support}/check-workspace.mjs`]:
            productCheck(),
        [`${EXTERNAL_WORKSPACE_SIGNATURE.support}/check-socle.mjs`]:
            socleCheck(),
        [`${EXTERNAL_WORKSPACE_SIGNATURE.support}/${CHECK_STYLES}.mjs`]:
            interfaceStylesCheck(),
        [`${EXTERNAL_WORKSPACE_SIGNATURE.support}/browser-smoke.mjs`]:
            browserSmoke(),
    };
    if (profiles.includes('angular-pwa')) {
        files[`${EXTERNAL_WORKSPACE_SIGNATURE.support}/check-messages.mjs`] =
            messagesCheck();
        files[
            `${EXTERNAL_WORKSPACE_SIGNATURE.support}/angular-unit-test.config.mjs`
        ] = `import { fileURLToPath } from 'node:url';
export default {
    server: { host: '127.0.0.1' },
    // Le cache Vitest reste dans le worktree qui exécute les essais.
    test: { fsModuleCachePath: fileURLToPath(new URL('../../.angular/vitest-module-cache', import.meta.url)) },
};
`;
    }
    return canonicalizeGeneratedFiles(files);
}

// Coque extérieure : le service worker s'enregistre sous Trusted Types par la
// politique `<préfixe>-sw`, créée avant tout autre code et locale au module.
const WORKSHOP_MAIN = `import { bootstrapApplication } from '@angular/platform-browser';

import { App } from './app/app';
import { appConfig } from './app/app.config';

bootstrapApplication(App, appConfig)
    .then(() => {
        if ('serviceWorker' in navigator) {
            void navigator.serviceWorker.register('/sw.js');
        }
    })
    .catch((error: unknown) => console.error(error));
`;

function externalMain(workshop) {
    if (workshop !== WORKSHOP_MAIN)
        throw new Error('application shell: main.ts is not the shell main');
    return `import { bootstrapApplication } from '@angular/platform-browser';

import { App } from './app/app';
import { appConfig } from './app/app.config';

// Politique Trusted Types du service worker (politique de la coque) :
// \`register\` est un puits TrustedScriptURL. \`${SERVICE_WORKER_POLICY}\` est créée avant tout
// autre code, n'accepte que l'URL exacte du service worker et reste locale à ce
// module. Si Trusted Types existe et que la création échoue, l'erreur remonte :
// aucun repli. Sans Trusted Types dans le navigateur, il n'y a pas de puits :
// la chaîne littérale est enregistrée, et worker-src 'self' borne l'URL.
interface ServiceWorkerUrlPolicy {
    createScriptURL(input: string): unknown;
}
interface TrustedTypesFactory {
    createPolicy(
        name: string,
        rules: { createScriptURL(input: string): string }
    ): ServiceWorkerUrlPolicy;
}
const SERVICE_WORKER_URL = '/sw.js';
const serviceWorkerPolicy = (
    globalThis as { trustedTypes?: TrustedTypesFactory }
).trustedTypes?.createPolicy('${SERVICE_WORKER_POLICY}', {
    createScriptURL: (input) => {
        if (input !== SERVICE_WORKER_URL)
            throw new TypeError('${SERVICE_WORKER_POLICY}: service worker URL refused');
        return input;
    },
});
const serviceWorkerScript = serviceWorkerPolicy
    ? serviceWorkerPolicy.createScriptURL(SERVICE_WORKER_URL)
    : SERVICE_WORKER_URL;

bootstrapApplication(App, appConfig)
    .then(() => {
        if ('serviceWorker' in navigator) {
            // Le navigateur accepte un TrustedScriptURL ; le type DOM de
            // TypeScript ne connaît que string | URL.
            void navigator.serviceWorker.register(serviceWorkerScript as string);
        }
    })
    .catch(() => {
        const message = document.createElement('p');
        message.setAttribute('role', 'alert');
        message.textContent = 'L’application n’a pas pu démarrer.';
        document.body.replaceChildren(message);
    });
`;
}

// Coque extérieure : le relais de même origine sert /api/ ; le service worker
// ne met jamais une réponse /api/ en cache, quelle que soit sa destination
// (image, document...). La variante avec session remplace ce fichier par le
// sien, limité au document, au manifeste et à l'icône.
const WORKER_ORIGIN_GUARD =
    '    if (requestUrl.origin !== self.location.origin) return;\n';

export function externalWorker(worker) {
    if (worker?.split(WORKER_ORIGIN_GUARD).length !== 2)
        throw new Error('application shell: sw.js is not the shell worker');
    return worker.replace(
        WORKER_ORIGIN_GUARD,
        `${WORKER_ORIGIN_GUARD}    if (/^${new RegExp(RELAY_API_PREFIX).source}(?:\\/|$)/.test(requestUrl.pathname)) return;\n`
    );
}

// Coque React sous sa politique (lot 2, étape D, commit 13 ; mesures du
// commit, guide CSP de Vite) :
// - Vite inline par défaut les petits fichiers en `data:` ; une police
//   inlinée est refusée par `font-src 'self'` : `build.assetsInlineLimit: 0` ;
// - le serveur de DÉVELOPPEMENT de Vite injecte les styles en éléments
//   `<style>`, refusés par `style-src 'self'` : lui seul sert `index.html`
//   sans la balise (greffon `apply: 'serve'`) ; la construction et l'aperçu
//   la gardent, et le relais sert l'en-tête.
const REACT_VITE_PLUGINS = '    plugins: [react(), nxReadySignal()],';
const REACT_VITE_EXPORT = 'export default defineConfig(';
const REACT_VITE_BUILD = '        emptyOutDir: true,\n';
const REACT_CSP_DEVELOPMENT_PLUGIN = `// Politique de sécurité de contenu (ADR-0103) : la balise de index.html vaut
// pour la construction et l'aperçu. Le serveur de développement injecte les
// styles en éléments <style>, refusés par style-src 'self' : lui seul sert
// index.html sans elle.
const CSP_META = /\\n[ \\t]*<meta\\s+http-equiv="Content-Security-Policy"\\s+content="[^"]*"\\s*\\/>/;
const developmentWithoutCspMeta = {
    name: 'csp-meta-development',
    apply: 'serve' as const,
    transformIndexHtml: {
        order: 'pre' as const,
        handler(html: string): string {
            if (html.split(CSP_META).length !== 2) throw new Error('index.html : politique de sécurité de contenu absente ou répétée');
            return html.replace(CSP_META, '');
        },
    },
};

`;

function reactCspViteConfig(config) {
    for (const anchor of [
        REACT_VITE_PLUGINS,
        REACT_VITE_EXPORT,
        REACT_VITE_BUILD,
    ])
        if (config.split(anchor).length !== 2)
            throw new Error(
                'application shell: vite.config is not the shell config'
            );
    return config
        .replace(
            REACT_VITE_EXPORT,
            `${REACT_CSP_DEVELOPMENT_PLUGIN}${REACT_VITE_EXPORT}`
        )
        .replace(
            REACT_VITE_PLUGINS,
            '    plugins: [react(), nxReadySignal(), developmentWithoutCspMeta],'
        )
        .replace(
            REACT_VITE_BUILD,
            `${REACT_VITE_BUILD}        // Aucun fichier inliné en data: (font-src 'self').\n        assetsInlineLimit: 0,\n`
        );
}

export function adaptExternalShellFiles(files, { profile, appName, prefix }) {
    const root = `apps/${appName}`;
    const project = JSON.parse(files['project.json']);
    const angular = profile === 'angular-pwa';
    project.targets ??= {};
    project.targets.lint = {
        options: {
            config: 'eslint.config.mjs',
            'max-warnings': 0,
        },
    };
    if (angular) {
        project.targets.test.options.runnerConfig = `${EXTERNAL_WORKSPACE_SIGNATURE.support}/angular-unit-test.config.mjs`;
        for (const [path, content] of Object.entries(files)) {
            if (!path.endsWith('.ts') || !content.includes('@Component({'))
                continue;
            files[path] = content
                .replace(
                    "import { Component } from '@angular/core';",
                    "import { ChangeDetectionStrategy, Component } from '@angular/core';"
                )
                .replace(
                    '@Component({',
                    '@Component({\n    changeDetection: ChangeDetectionStrategy.OnPush,'
                );
        }
        // L'ESLint de la coque extérieure (pile et frontières) est rendu par la
        // disposition des trois racines (`projectEslint`, lot 2, commit 2).
        // X4-sécurité : politique de sécurité de contenu générée, scellée.
        files['src/index.html'] = withCspMeta(
            files['src/index.html'],
            prefix,
            profile
        );
        files[EXTERNAL_CSP_HEADER_PATH] = renderCspHeaderTemplate(
            prefix,
            profile
        );
        // L'inlining du CSS critique ajoute un gestionnaire `onload` en ligne,
        // refusé par `script-src 'self'` ; l'inlining des polices joindrait le
        // réseau au build. Les deux sont coupés explicitement.
        project.targets.build.configurations.production.optimization = {
            scripts: true,
            styles: { minify: true, inlineCritical: false },
            fonts: false,
        };
        files['src/main.ts'] = externalMain(files['src/main.ts']);
        files['public/sw.js'] = externalWorker(files['public/sw.js']);
    } else {
        project.targets.build = {
            // Keep the native Vite command even if its inference input is
            // missing. An options-only target would become nx:noop.
            command: 'vite build',
            defaultConfiguration: 'production',
            dependsOn: ['^build', 'typecheck'],
            options: { cwd: root, config: 'vite.config.mts' },
            configurations: { production: { mode: 'production' } },
        };
        project.targets.test = {
            options: { config: 'vite.config.mts', watch: false },
        };
        project.targets['serve-static'] = {
            executor: '@nx/web:file-server',
            continuous: true,
            options: {
                buildTarget: `${appName}:build:production`,
                staticFilePath: `dist/${root}`,
                spa: true,
            },
            readyWhen: { signal: true },
            dependsOn: ['build'],
        };
        files['vite.config.mts'] = files['vite.config.mts'].replace(
            "import { defineConfig } from 'vite';",
            "import { defineConfig } from 'vitest/config';"
        );
        // Lot 2, étape D, commit 13 (v1 § 12.5) : politique de la coque React,
        // générée et scellée comme l'Angular, et la configuration de Vite
        // qui la tient (mesures du commit).
        files['index.html'] = withCspMeta(files['index.html'], prefix, profile);
        files[EXTERNAL_CSP_HEADER_PATH] = renderCspHeaderTemplate(
            prefix,
            profile
        );
        files['vite.config.mts'] = reactCspViteConfig(files['vite.config.mts']);
    }
    files['project.json'] = json(project);
    for (const name of ['tsconfig.app.json', 'tsconfig.spec.json']) {
        const config = JSON.parse(files[name]);
        config.compilerOptions.outDir = `../../dist/out-tsc/${appName}/${name.includes('spec') ? 'spec' : 'app'}`;
        files[name] = json(config);
    }
}
