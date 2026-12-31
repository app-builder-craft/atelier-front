import {
    boundCatalog,
    catalogPath,
} from './generator-platform/core/application-catalog.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { repositoryRoot } from './generator-platform/validate-ir.mjs';
import { readOwnedWorkspace } from './generator-platform/core/application-workspace.mjs';
import {
    ownedAppNames,
    readAppManifest,
} from './generator-platform/core/application-workspace-root.mjs';
import {
    assertPhysicalPath,
    assertSourcePath,
    pathExists,
    readProductFile,
} from './generator-platform/core/external-application-paths.mjs';
import { runConfinedProductCommand } from './generator-platform/core/external-product-confinement.mjs';
import {
    renameAndSync,
    withProductWriterLocks,
    writeDocument,
} from './generator-platform/core/generation-transaction.mjs';
import {
    sha256,
    stableStringify,
} from './generator-platform/core/generation-manifest.mjs';
import {
    assertPlainDocumentTitle,
    designMessages,
    mergeMessages,
    messagesFromArb,
} from './generator-platform/core/message-merge.mjs';
import { bindSessionProtocols } from './generator-platform/core/session-protocol.mjs';
import { SIGN_IN_TEXTS } from './generator-platform/core/sign-in-content.mjs';
import { coqueRoot } from './generator-platform/core/socle-names.mjs';

export function parseExtractArguments(args) {
    const fields = {
        '--target-root': 'targetRoot',
        '--repository-root': 'repositoryRoot',
        '--design': 'designPath',
        '--experience': 'experienceId',
        '--app': 'appName',
        '--profile': 'profile',
        '--expect-plan': 'expectedPlanId',
        '--dry-run': 'dryRun',
    };
    const options = {};
    for (let i = 0; i < args.length; ++i) {
        const flag = args[i];
        if (
            !Object.hasOwn(fields, flag) ||
            Object.hasOwn(options, fields[flag])
        )
            throw new Error('EXTRACT_ARGUMENT ' + flag);
        const value = flag === '--dry-run' ? true : args[++i];
        if (!value || String(value).startsWith('--'))
            throw new Error('EXTRACT_ARGUMENT ' + flag);
        options[fields[flag]] = value;
    }
    if (
        !options.targetRoot ||
        Boolean(options.dryRun) === Boolean(options.expectedPlanId) ||
        (options.expectedPlanId &&
            !/^[a-f0-9]{64}$/.test(options.expectedPlanId)) ||
        ([options.designPath, options.experienceId].some(Boolean) &&
            ![options.designPath, options.experienceId, options.appName].every(
                Boolean
            ))
    )
        throw new Error('EXTRACT_ARGUMENTS');
    if (
        (options.appName && !/^[a-z][a-z0-9-]*$/.test(options.appName)) ||
        (options.profile &&
            !['angular-pwa', 'react-spa'].includes(options.profile))
    )
        throw new Error('EXTRACT_ARGUMENTS');
    return options;
}

async function nativeMessages(root, toolsRoot, app) {
    await assertPhysicalPath(join(root, 'tmp'), { missing: true });
    await mkdir(join(root, 'tmp'), { recursive: true });
    await assertPhysicalPath(join(root, 'tmp'));
    const directory = await mkdtemp(join(root, 'tmp', 'messages-'));
    try {
        await runConfinedProductCommand(
            process.execPath,
            [
                join(root, 'node_modules/nx/dist/bin/nx.js'),
                'run',
                app + ':extract-i18n',
                '--skip-nx-cache',
                '--outputPath=' + relative(root, directory),
            ],
            root,
            { workspaceRoot: toolsRoot }
        );
        return messagesFromArb(
            JSON.parse(await readFile(join(directory, 'messages.arb'), 'utf8'))
        );
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

// Avant l'interface libre (ADR 0118), la coque rendait la connexion par code
// depuis la conception : dans un tel produit, le code en place peut dater
// d'avant elle, et update-app le réécrit. Il ne la contredit pas. Ensuite, la
// page appartient à l'application : un texte qui diffère de la conception est
// refusé, comme dans toute autre page.
export const interfaceMessages = (messages, { generated_files, app_name }) =>
    generated_files.some(({ path }) =>
        path.startsWith(`${coqueRoot(app_name)}/src/app/sign-in-`)
    )
        ? Object.fromEntries(
              Object.entries(messages).filter(
                  ([id]) => !id.startsWith(SIGN_IN_TEXTS)
              )
          )
        : messages;

async function plan(options) {
    const { productRoot: root, toolsRoot } = await readOwnedWorkspace({
        workspaceRoot: repositoryRoot,
        targetRoot: options.targetRoot,
        repositoryRoot: options.repositoryRoot,
        command: 'extract:messages',
    });
    const installed = new Map();
    for (const name of await ownedAppNames(root))
        installed.set(
            name,
            JSON.parse(await readAppManifest(join(root, 'apps', name)))
        );
    const apps = options.designPath
        ? [
              {
                  design_ref: { path: options.designPath },
                  experience_id: options.experienceId,
                  app_name: options.appName,
                  profile:
                      installed.get(options.appName)?.profile ??
                      options.profile,
              },
          ]
        : [...installed.values()].filter(
              (app) => !options.appName || app.app_name === options.appName
          );
    if (!apps.length) throw new Error('EXTRACT_NO_APPLICATION');
    const plans = [];
    for (const app of apps) {
        const owner = installed.get(app.app_name);
        if (
            owner &&
            (owner.design_ref.path !== app.design_ref.path ||
                owner.experience_id !== app.experience_id)
        )
            throw new Error('EXTRACT_APP_MISMATCH ' + app.app_name);
        const sets = [];
        const uri = await assertSourcePath(root, app.design_ref.path, {
            label: 'document',
        });
        const bytes = await readProductFile(root, uri);
        const design = JSON.parse(bytes);
        const experience = design.experiences.find(
            ({ id }) => id === app.experience_id
        );
        if (!experience || !design.texts?.catalog_uri)
            throw new Error('EXTRACT_DESIGN ' + uri);
        const declared = await assertSourcePath(
            root,
            design.texts.catalog_uri,
            { missing: true, label: 'document' }
        );
        const bound = await boundCatalog(owner?.sources, async (path) => {
            await assertSourcePath(root, path);
            return JSON.parse(await readProductFile(root, path));
        });
        const catalogUri = await assertSourcePath(
            root,
            catalogPath(declared, app.app_name, bound),
            { missing: true, label: 'document' }
        );
        if (catalogUri === design.texts.glossary_uri)
            throw new Error('TEXTS_CATALOG_SHARED ' + catalogUri);
        for (const [name, other] of installed) {
            if (name === app.app_name) continue;
            for (const { path } of other.sources)
                if (path === catalogUri || path === bound)
                    throw new Error('TEXTS_CATALOG_SHARED ' + path);
        }
        if (plans.some((plan) => plan.result.catalog_uri === catalogUri))
            throw new Error('TEXTS_CATALOG_SHARED ' + catalogUri);
        await bindSessionProtocols(design, async (path) => {
            await assertSourcePath(root, path);
            return readProductFile(root, path);
        });
        sets.push(designMessages(design, experience));

        if (app.profile === 'angular-pwa' && installed.has(app.app_name))
            sets.push(
                interfaceMessages(
                    await nativeMessages(root, toolsRoot, app.app_name),
                    owner
                )
            );

        const previous = (await pathExists(join(root, catalogUri)))
            ? await readProductFile(root, catalogUri)
            : null;
        // À la première extraction après déplacement, reprendre seulement
        // les traductions de cette application. L'ancien fichier reste intact.
        const seed =
            !previous && bound ? await readProductFile(root, bound) : null;
        const catalog =
            previous || seed
                ? JSON.parse(previous ?? seed)
                : {
                      schema_version: '1.0.0',
                      kind: 'message-catalog',
                      source_locale: 'fr',
                      target_locales: [],
                      messages: {},
                  };
        if (catalog.kind !== 'message-catalog')
            throw new Error('TEXTS_CATALOG_INVALID ' + catalogUri);
        const next = mergeMessages(catalog, sets);
        assertPlainDocumentTitle(next);
        const result = {
            app_name: app.app_name,
            catalog_uri: catalogUri,
            added: Object.keys(next.messages).filter(
                (id) => !Object.hasOwn(catalog.messages, id)
            ),
            removed: Object.keys(catalog.messages).filter(
                (id) => !Object.hasOwn(next.messages, id)
            ),
            changed: Object.keys(next.messages).filter(
                (id) =>
                    Object.hasOwn(catalog.messages, id) &&
                    next.messages[id].source !== catalog.messages[id].source
            ),
        };
        plans.push({
            result,
            uri,
            design: sha256(bytes),
            previous: previous && sha256(previous),
            seed: seed && { path: bound, sha256: sha256(seed) },
            next,
        });
    }
    const planId = sha256(stableStringify([root, plans]));
    const changes =
        plans.length === 1
            ? plans[0].result
            : { applications: plans.map((plan) => plan.result) };
    return { root, plans, visible: { ...changes, plan_id: planId } };
}

export async function extractMessages(options) {
    const initial = await plan(options);
    if (options.dryRun) return initial.visible;
    return withProductWriterLocks(initial.root, [], async () => {
        const current = await plan(options);
        if (current.visible.plan_id !== options.expectedPlanId)
            throw new Error('EXTRACT_PLAN_STALE');
        for (const { result, next } of current.plans) {
            const path = join(current.root, result.catalog_uri);
            const staged = path + '.extract-' + randomUUID();
            try {
                await writeDocument(
                    staged,
                    JSON.stringify(next, null, 2) + '\n'
                );
                await renameAndSync(staged, path);
            } finally {
                await rm(staged, { force: true });
            }
        }
        return current.visible;
    });
}

if (
    process.argv[1] &&
    pathToFileURL(process.argv[1]).href === import.meta.url
) {
    try {
        const result = await extractMessages(
            parseExtractArguments(process.argv.slice(2))
        );
        console.log(JSON.stringify(result, null, 2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
