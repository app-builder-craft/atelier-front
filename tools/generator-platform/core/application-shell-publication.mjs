import { inputBudget } from './input-budget-options.mjs';
import { parseInputJson, readInputBytes } from './input-limits.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
    access,
    lstat,
    mkdir,
    open,
    readFile,
    readdir,
    realpath,
    rename,
    rm,
} from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';

import { renderAngularPwaShell } from '../renderers/angular-pwa-shell-renderer.mjs';
import { renderReactSpaShell } from '../renderers/react-spa-shell-renderer.mjs';
import { validateApplicationDesignWithDependencies } from './application-design.mjs';
import { retiredAppTombstone } from './atelier-signature.mjs';
import { repositoryRoot } from '../validate-ir.mjs';
import { assertDesignPrefix } from './product-prefix.mjs';
import {
    applicationSources,
    resolveDesignDigests,
} from './application-sources.mjs';
import { readProductFile } from './external-application-paths.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './application-workspace.mjs';
import {
    syncTreeDirectories,
    withGenerationLock,
} from './generation-transaction.mjs';

function fail(message) {
    throw new Error(`application shell publication: ${message}`);
}

function sha256(content) {
    return createHash('sha256').update(content).digest('hex');
}

const PROFILE_CONFIG = new Map([
    [
        'angular-pwa',
        Object.freeze({
            render: renderAngularPwaShell,
            compiler: 'ngc',
            compilerValidation: 'angular-ngc',
        }),
    ],
    [
        'react-spa',
        Object.freeze({
            render: renderReactSpaShell,
            compiler: 'tsc',
            compilerValidation: 'typescript-tsc',
        }),
    ],
]);

async function exists(path) {
    try {
        await access(path);
        return true;
    } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
    }
}

async function entryExists(path) {
    try {
        await lstat(path);
        return true;
    } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
    }
}

function safeChild(root, path) {
    if (
        typeof path !== 'string' ||
        path.startsWith('/') ||
        path.split('/').includes('..') ||
        !/^[a-zA-Z0-9._/-]+$/.test(path)
    ) {
        fail(`unsafe generated path ${path}`);
    }
    const absolute = resolve(root, path);
    if (!absolute.startsWith(`${resolve(root)}${sep}`))
        fail(`generated path escapes app root: ${path}`);
    return absolute;
}

async function readDesign(root, path) {
    const absolute = resolve(root, path);
    if (absolute === root || !absolute.startsWith(`${root}${sep}`))
        fail('design must be inside workspace');
    const parts = relative(root, absolute).split(sep).filter(Boolean);
    let current = root;
    for (const part of parts) {
        current = resolve(current, part);
        const metadata = await lstat(current);
        if (metadata.isSymbolicLink())
            fail('symbolic design path is forbidden');
    }
    const content = await readInputBytes(absolute);
    let design;
    try {
        design = parseInputJson(content, 'design');
    } catch (error) {
        fail(`design is not valid JSON (${error.message})`);
    }
    return {
        design,
        content,
        relative: relative(root, absolute).split(sep).join('/'),
    };
}

async function writeFileDurably(path, content) {
    await mkdir(dirname(path), { recursive: true });
    const handle = await open(path, 'wx', 0o644);
    try {
        await handle.writeFile(content);
        await handle.sync();
    } finally {
        await handle.close();
    }
}

async function inventory(root) {
    const result = [];
    async function visit(directory) {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const absolute = resolve(directory, entry.name);
            const path = relative(root, absolute).split(sep).join('/');
            if (entry.isSymbolicLink())
                fail(`symbolic generated entry ${path}`);
            if (entry.isDirectory()) await visit(absolute);
            else if (entry.isFile()) result.push(path);
            else fail(`special generated entry ${path}`);
        }
    }
    await visit(root);
    return result.sort();
}

async function verifyTree(root, files) {
    const expected = Object.keys(files).sort();
    const actual = await inventory(root);
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        fail(`generated tree inventory drifted at ${root}`);
    for (const path of expected) {
        const content = await readFile(safeChild(root, path));
        if (sha256(content) !== sha256(files[path]))
            fail(`generated file drifted: ${path}`);
    }
}

async function stageCandidate(candidate, files) {
    if (await exists(candidate)) {
        try {
            await verifyTree(candidate, files);
            return;
        } catch {
            await rm(candidate, { recursive: true, force: true });
        }
    }
    await mkdir(candidate, { recursive: false, mode: 0o700 });
    try {
        for (const path of Object.keys(files).sort())
            await writeFileDurably(safeChild(candidate, path), files[path]);
        await syncTreeDirectories(candidate);
        await verifyTree(candidate, files);
    } catch (error) {
        await rm(candidate, { recursive: true, force: true });
        throw error;
    }
}

export function runApplicationShellCommand(command, args, root) {
    execFileSync(command, args, {
        cwd: root,
        // stdout appartient au contrat JSON de create-app. Les diagnostics des
        // sous-commandes restent visibles, mais uniquement sur stderr.
        stdio: ['ignore', process.stderr, process.stderr],
        env: {
            ...process.env,
            CI: 'true',
            NX_DAEMON: 'false',
            NX_TASKS_RUNNER_DYNAMIC_OUTPUT: 'false',
            ...(!process.env.NX_CLOUD_ACCESS_TOKEN
                ? { NX_NO_CLOUD: 'true' }
                : {}),
        },
    });
    return '';
}

async function syncParent(path) {
    const handle = await open(path, 'r');
    try {
        await handle.sync();
    } finally {
        await handle.close();
    }
}

async function verifyPublishedApp({
    root,
    output,
    candidate,
    plan,
    run,
    rollbackOnFailure,
}) {
    try {
        await verifyTree(output, plan.files);
        run(
            'bunx',
            [
                'nx',
                'run',
                `${plan.app_name}:build:production`,
                '--verbose',
                '--outputStyle=stream',
                '--skipNxCache',
            ],
            root
        );
        run(
            'bunx',
            [
                'nx',
                'run',
                `${plan.app_name}:lint`,
                '--verbose',
                '--outputStyle=stream',
                '--skipNxCache',
            ],
            root
        );
        await verifyTree(output, plan.files);
    } catch (error) {
        if (
            rollbackOnFailure &&
            !(await exists(candidate)) &&
            (await exists(output))
        ) {
            await rename(output, candidate);
            await syncParent(dirname(output));
        }
        const details = [
            error.stdout,
            error.stderr,
            error.message,
            `exit_status=${error.status ?? 'unknown'} signal=${error.signal ?? 'none'}`,
        ]
            .filter(Boolean)
            .join('\n');
        fail(`verification failed and app was rolled back:\n${details}`);
    }
}

// Empreinte de l'arbre rendu de la coque : chemins triés et empreintes des
// contenus. Exportée pour le recalcul des paliers du lot MARQUE.
export function shellTreeSha256(files) {
    return sha256(
        Object.entries(files)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([path, content]) => `${path}\0${sha256(content)}`)
            .join('\0')
    );
}

export async function planApplicationShell({
    workspaceRoot,
    targetRoot,
    repositoryRoot: parent,
    designPath,
    experienceId,
    appName,
    profile = 'angular-pwa',
    applicationDesignSchema,
    backendContractSchema,
}) {
    if (targetRoot !== undefined) {
        return planExternalApplicationShell({
            workspaceRoot,
            targetRoot,
            repositoryRoot: parent,
            designPath,
            experienceId,
            appName,
            profile,
            applicationDesignSchema,
            backendContractSchema,
        });
    }
    const profileConfig = PROFILE_CONFIG.get(profile);
    if (!profileConfig) fail(`unsupported profile ${profile}`);
    if (!/^[a-z][a-z0-9-]*$/.test(appName ?? ''))
        fail('app name must be kebab-case');
    const root = await realpath(resolve(workspaceRoot));
    const tombstone = resolve(root, retiredAppTombstone(appName));
    if (await entryExists(tombstone))
        fail(
            `retired app tombstone forbids implicit recreation: ${relative(root, tombstone)}`
        );
    const source = await readDesign(root, designPath);
    // Lot 2, commit 3 (V3.3) : banc interne, empreintes de contrat déclarées.
    await resolveDesignDigests(source.design, {
        mode: 'internal',
        read: (path) => readProductFile(root, path),
    });
    let refresh;
    const errors = await validateApplicationDesignWithDependencies({
        onSessionRefresh: (id, value) => {
            if (id === experienceId) refresh = value;
        },
        design: source.design,
        applicationDesignSchema,
        backendContractSchema,
        workspaceRoot: root,
    });
    if (errors.length > 0) fail(`design rejected:\n${errors.join('\n')}`);
    // Banc interne : le préfixe est porté par la conception, obligatoire. Les
    // portées réservées sont celles du catalogue de l'atelier qui génère.
    const prefix = await assertDesignPrefix({
        toolsRoot: repositoryRoot,
        design: source.design,
        fail,
    });
    const designSha256 = sha256(source.content);
    // Lot 2, commit 3 (V3.5 f) : liaison des sources, rendue dans les deux
    // modes par le même code.
    const sources = await applicationSources(
        source.design,
        source.relative,
        (path) => readProductFile(root, path)
    );
    const rendered = await profileConfig.render({
        design: source.design,
        experienceId,
        refresh,
        appName,
        designPath: source.relative,
        designSha256,
        sources,
        prefix,
    });
    const treeSha256 = shellTreeSha256(rendered.files);
    const planId = sha256(
        JSON.stringify({
            app_name: appName,
            design: source.relative,
            design_sha256: designSha256,
            experience_id: experienceId,
            profile,
            tree_sha256: treeSha256,
            input_budget: inputBudget(),
        })
    );
    return {
        plan_id: planId,
        app_name: appName,
        output: `apps/${appName}`,
        design: source.relative,
        design_sha256: designSha256,
        experience_id: experienceId,
        profile,
        compiler: profileConfig.compiler,
        compiler_validation: profileConfig.compilerValidation,
        tree_sha256: treeSha256,
        // Préfixe du produit et sa provenance, affichés au `--dry-run`.
        identity: { prefix, provenance: 'déclaré dans la conception' },
        files: rendered.files,
        outputAbsolute: resolve(root, `apps/${appName}`),
        candidate: resolve(
            root,
            `apps/.${appName}.create-app-candidate-${planId}`
        ),
        root,
    };
}

export async function publishApplicationShell(options, dependencies = {}) {
    if (options.targetRoot !== undefined)
        return publishExternalApplicationShell(options, dependencies);
    const plan = await planApplicationShell(options);
    if (
        options.expectedPlanId !== undefined &&
        options.expectedPlanId !== plan.plan_id
    )
        fail('reviewed plan id is stale or invalid');
    const run = dependencies.run ?? runApplicationShellCommand;
    return withGenerationLock(plan.outputAbsolute, async () => {
        if (await exists(plan.outputAbsolute)) {
            // Ne jamais déplacer un arbre préexistant avant d’avoir prouvé
            // octet par octet qu’il appartient exactement à ce plan.
            await verifyTree(plan.outputAbsolute, plan.files);
            await verifyPublishedApp({
                root: plan.root,
                output: plan.outputAbsolute,
                candidate: plan.candidate,
                plan,
                run,
                rollbackOnFailure: true,
            });
            return { plan, recovered: true };
        }
        await stageCandidate(plan.candidate, plan.files);
        run(
            'bunx',
            [
                plan.compiler,
                '-p',
                `${plan.candidate}/tsconfig.app.json`,
                '--noEmit',
            ],
            plan.root
        );
        await verifyTree(plan.candidate, plan.files);
        await rename(plan.candidate, plan.outputAbsolute);
        await syncParent(dirname(plan.outputAbsolute));
        await verifyPublishedApp({
            root: plan.root,
            output: plan.outputAbsolute,
            candidate: plan.candidate,
            plan,
            run,
            rollbackOnFailure: true,
        });
        return { plan, recovered: false };
    });
}

export function publicApplicationShellPlan(plan) {
    return {
        plan_id: plan.plan_id,
        app_name: plan.app_name,
        output: plan.output,
        design: plan.design,
        design_sha256: plan.design_sha256,
        experience_id: plan.experience_id,
        profile: plan.profile,
        tree_sha256: plan.tree_sha256,
        identity: plan.identity,
        // Lot 2 : en extérieur, fichiers possédés et amorces de l'interface
        // (écrites, jamais possédées), chemins relatifs au produit.
        ...(plan.external_workspace
            ? {
                  external_workspace: plan.external_workspace,
                  files: Object.keys(plan.files).sort(),
                  seeds: Object.keys(plan.seeds).sort(),
              }
            : {}),
    };
}

export function publicApplicationShellResult(result) {
    const { plan, recovered } = result;
    return {
        schema_version: '1.0.0',
        status: recovered ? 'recovered' : 'created',
        phase: 'finalized',
        plan_id: plan.plan_id,
        output: plan.output,
        files: plan.external_workspace
            ? Object.keys(plan.files).sort()
            : Object.keys(plan.files)
                  .sort()
                  .map((path) => `${plan.output}/${path}`),
        ...(plan.external_workspace
            ? {
                  external_workspace: plan.external_workspace,
                  seeds: Object.keys(plan.seeds).sort(),
              }
            : {}),
        validations: [
            'application-design',
            'candidate-tree-sha256',
            plan.compiler_validation,
            'nx-build-production',
            'nx-lint',
            'published-tree-sha256',
            ...(plan.external_workspace
                ? [
                      'qualified-product-lock',
                      'product-input-closure',
                      'native-workspace-contract',
                      'nx-test',
                  ]
                : []),
        ],
        recovery: recovered
            ? 'La sortie existante exacte a été revérifiée.'
            : plan.external_workspace
              ? 'Aucune action : publication terminée. En cas d’échec avant succès : recover:application-publication, puis la même commande.'
              : 'Aucune action : publication terminée. En cas d’échec avant succès, relancer la même commande.',
    };
}
