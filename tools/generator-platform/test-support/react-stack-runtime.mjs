import { CLIENT_REPORT } from '../core/application-client.mjs';
// Lot 2, étape D, commit 12 (v1 § 12.8 : banc de pile React) : produits du
// banc React, créés et publiés par les COMMANDES de l'atelier (rien n'est
// rendu à la main) : pour chaque domaine de la fixture de session, un
// produit fictif React à session, à toutes les opérations de l'entité
// (`create-app`, client sur tout le contrat), puis, sous plan, les commandes
// de session, la lecture « catalogue », le plan et la composition de chaque
// page qui en a. Le banc copie ensuite chaque appli dans une vue native
// unique, ajoute au socle de chacune le module de la fixture et les specs de
// pile (`stack-tests/react/`), et lance la cible `test` NATIVE du socle (liste
// unique des contrôles, C-B2).
import { addChildPage } from './own-pages.mjs';
import { wideCommandFixture } from './wide-command-fixture.mjs';
import {
    cp,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    planApplicationWorkspace,
    planExternalApplicationShell,
    publishApplicationWorkspace,
    publishExternalApplicationShell,
} from '../core/application-workspace.mjs';
import { applicationProjectRoots } from '../core/application-native-controls.mjs';
import { signatureName } from '../core/atelier-signature.mjs';
import {
    planExternalActionRequest,
    publishExternalActionRequest,
} from '../core/external-action-request.mjs';
import {
    planExternalListQuery,
    publishExternalListQuery,
} from '../core/external-list-query.mjs';
import {
    planExternalPageComposition,
    publishExternalPageComposition,
} from '../core/external-page-composition.mjs';
import {
    planExternalPagePlan,
    publishExternalPagePlan,
} from '../core/external-page-plan.mjs';
import { queryExecutionModelPath } from '../core/external-publication-paths.mjs';
import { sampleResponse } from '../core/list-query-conformance.mjs';
import {
    LIBS_ROOT as LIBS,
    SOCLE_QUERIES_DIR,
    SOCLE_CLIENT_DIR,
    socleRoot,
} from '../core/socle-names.mjs';
import { renderApplicationWorkspace } from '../renderers/application-workspace-renderer.mjs';
import { pascalCase } from '../renderers/shared.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './application-session-fixture.mjs';
import {
    installMetadataOnly,
    TOOLS_ROOT,
    workspaceOptions,
} from './external-application-fixture.mjs';
import {
    sessionShellOptions,
    writeExternalActionDefinitions,
    writeExternalQueryDefinition,
    writeExternalSessionDesign,
} from './external-session-fixture.mjs';
import {
    addAllOperations,
    contractPath,
    editSessionClientInputs,
    probeOperation,
    sessionCoverage,
} from './session-client-fixture.mjs';

// Dossier du banc dans le socle de chaque appli de la vue (jamais dans un
// produit) : specs de pile et module de la fixture.
export const STACK_DIR = 'src/stack';
const quiet = { run: () => undefined };

async function published(plan, publish, options) {
    const reviewed = await plan(options);
    await publish({ ...options, expectedPlanId: reviewed.plan_id }, quiet);
}

const camel = (name) =>
    name.replace(/[._-]+([A-Za-z0-9])/g, (_match, letter) =>
        letter.toUpperCase()
    );

// Données neutres de la fixture d'un domaine, lues par les specs du banc :
// celles de la fixture de session, et, lues dans le PRODUIT, les chemins de
// ses opérations, l'échantillon de la lecture publiée et le téléchargement
// de l'entité (paramètres du contrat, champs d'entrée du client).
async function fixtureData(domain, product) {
    const data = await createApplicationSessionFixture({ domain });
    try {
        const contract = JSON.parse(
            await readFile(join(product.root, contractPath(domain)), 'utf8')
        );
        const operation = (role) =>
            contract.operations.find(
                (entry) => entry.id === `${domain}-${role}`
            );
        const retrieve = operation('retrieve');
        const report = JSON.parse(
            await readFile(
                join(
                    product.root,
                    socleRoot(product.appName),
                    SOCLE_CLIENT_DIR,
                    CLIENT_REPORT
                ),
                'utf8'
            )
        );
        const [queryId] = await readdir(
            join(product.root, socleRoot(product.appName), SOCLE_QUERIES_DIR)
        );
        const model = JSON.parse(
            await readFile(
                join(
                    product.root,
                    queryExecutionModelPath(product.appName, queryId)
                ),
                'utf8'
            )
        );
        return {
            domain,
            names: data.names,
            access: data.design.experiences[0].session.protected_operations[0],
            sessionResult: data.sessionResult,
            wireResponse: data.wireResponse,
            commandResult: data.commandResult,
            enterInput: data.enterInput,
            endpoint: {
                contract_id: data.contract.contract.id,
                service_id: `${domain}-service`,
                base_url: `https://${domain}.example/api`,
            },
            operations: Object.fromEntries(
                contract.operations.map((entry) => [
                    entry.id.slice(domain.length + 1),
                    entry.path,
                ])
            ),
            catalogueSample: sampleResponse(model.queries[0]),
            retrieve: {
                module: report.operations.find(
                    (entry) => entry.operation_id === retrieve.id
                ).module,
                path: retrieve.path,
                parameters: retrieve.request.parameters.map((parameter) => ({
                    name: parameter.name,
                    in: parameter.in,
                    required: parameter.required,
                    field: camel(parameter.name),
                    type: parameter.type.name,
                })),
                mediaType: retrieve.responses.find(
                    (entry) => entry.outcome === 'success'
                ).body.media_type,
                protected: retrieve.access.mode !== 'public',
            },
        };
    } finally {
        await rm(data.root, { recursive: true, force: true });
    }
}

// Un produit du banc : créé, puis ses publications, par les commandes de
// l'atelier, sous plan relu. Rend la racine du produit, le nom de l'appli et
// les pages composées (par rôle : chemin de la page sans `/`). Lot 2, étape
// D, commit 14 : au profil donné (la preuve en navigateur crée aussi un
// produit Angular de la même façon) ; React par défaut.
export async function createReactStackProduct(
    parent,
    domain,
    profile = 'react-spa',
    messages,
    revoke = false,
    editDesign,
    editInputs
) {
    const root = join(parent, domain);
    const workspace = workspaceOptions(root, [profile]);
    const plan = await planApplicationWorkspace(workspace);
    await publishApplicationWorkspace({
        ...workspace,
        expectedPlanId: plan.plan_id,
    });
    const input = await writeExternalSessionDesign(
        root,
        domain,
        (context) => {
            addAllOperations(context, domain);
            editDesign?.(context.design);
        },
        { logos: true }
    );
    if (messages) {
        const catalogPath = join(root, input.design.texts.catalog_uri);
        const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
        Object.assign(catalog.messages, messages);
        await writeFile(catalogPath, JSON.stringify(catalog) + '\n');
    }
    await installMetadataOnly(plan);
    const shell = sessionShellOptions(input, profile);
    if (revoke) {
        await editSessionClientInputs(
            { root, input },
            domain,
            ({ contract, protocol }) => {
                const id = domain + '-revoke';
                probeOperation(contract, domain + '-agree', id, (op) => {
                    op.path = '/revoke';
                });
                protocol.protected_operations.push(
                    ...sessionCoverage(contract, [id])
                );
                protocol.logout_operation_ref = {
                    contract_id: contract.contract.id,
                    operation_id: id,
                };
            }
        );
    }
    await editInputs?.({ root, input });
    const created = await planExternalApplicationShell(shell);
    await publishExternalApplicationShell(
        { ...shell, expectedPlanId: created.plan_id },
        quiet
    );
    const base = {
        workspaceRoot: TOOLS_ROOT,
        targetRoot: root,
        appName: shell.appName,
    };
    const { definitions } = await writeExternalActionDefinitions(root, domain);
    for (const definitionPath of Object.values(definitions).sort())
        await published(
            planExternalActionRequest,
            publishExternalActionRequest,
            { ...base, definitionPath }
        );
    await published(planExternalListQuery, publishExternalListQuery, {
        ...base,
        definitionPath: await writeExternalQueryDefinition(root, domain),
    });
    const pages = {};
    for (const page of input.design.pages) {
        const composed =
            page.loads.length > 0 ||
            page.actions.some((action) => action.kind === 'backend');
        pages[page.path.slice(1)] = { id: page.id, composed };
        if (!composed) continue;
        const options = { ...base, pageId: page.id };
        await published(planExternalPagePlan, publishExternalPagePlan, options);
        await published(
            planExternalPageComposition,
            publishExternalPageComposition,
            options
        );
    }
    return { root, appName: shell.appName, pages };
}

// Module de la fixture du banc, dans le socle de l'appli de la vue : les
// données neutres, la page par rôle (composition), le client de l'entité.
function fixtureModule(data, appName, pages) {
    const composed = Object.entries(pages).filter(([, page]) => page.composed);
    const pascal = (name) =>
        name.replace(/(?:^|-)([a-z])/g, (_match, letter) =>
            letter.toUpperCase()
        );
    return `// Généré par le banc de pile React (lot 2, étape D, commit 12) : jamais
// dans un produit. Données neutres de la fixture, compositions par rôle.
${composed
    .map(
        ([role, page]) =>
            `export { usePageComposition as use${pascal(role)}Composition } from '../pages/${page.id}/composition/src';`
    )
    .join('\n')}
export { ${pascalCase(`${data.domain}-retrieve`)}Facade as RetrieveFileFacade, use${pascalCase(`${data.domain}-retrieve`)}Facade as useRetrieveFileFacade } from '../client/${data.retrieve.module}';

export const fixture = ${JSON.stringify(
        {
            ...data,
            app: appName,
            pages: Object.fromEntries(
                Object.entries(pages).map(([role, page]) => [role, page.id])
            ),
        },
        null,
        4
    )} as const;
`;
}

// Vue native du banc : l'espace rendu, les trois racines de chaque appli,
// au socle de chacune le module de la fixture et les specs de pile ; les
// dépendances de l'atelier liées. Rend les noms des applis.
export async function prepareReactStackView({
    view,
    workspaceFiles,
    specs,
    domains,
}) {
    await rm(view, { recursive: true, force: true });
    for (const [path, content] of Object.entries(workspaceFiles)) {
        await mkdir(join(view, path, '..'), { recursive: true });
        await writeFile(join(view, path), content);
    }
    // Chemin PHYSIQUE : les commandes de l'atelier refusent un chemin
    // symbolique (`/var` est un lien vers `/private/var` sous macOS).
    const parent = await realpath(
        await mkdtemp(join(tmpdir(), signatureName('react-stack-')))
    );
    const apps = [];
    try {
        for (const domain of domains) {
            const product = await createReactStackProduct(
                parent,
                domain,
                'react-spa',
                undefined,
                false,
                addChildPage
            );
            for (const root of applicationProjectRoots(product.appName))
                await cp(join(product.root, root), join(view, root), {
                    recursive: true,
                });
            const stack = join(view, socleRoot(product.appName), STACK_DIR);
            await mkdir(stack, { recursive: true });
            await writeFile(
                join(stack, 'fixture.ts'),
                fixtureModule(
                    await fixtureData(domain, product),
                    product.appName,
                    product.pages
                )
            );
            await writeFile(
                join(stack, 'wide-command.ts'),
                wideCommandFixture()
            );
            for (const [name, content] of Object.entries(specs))
                await writeFile(join(stack, name), content);
            apps.push(product.appName);
        }
    } finally {
        await rm(parent, { recursive: true, force: true });
    }
    return apps;
}

// Specs de pile React du dépôt, par nom.
export async function readStackSpecs(directory, names) {
    return Object.fromEntries(
        await Promise.all(
            names.map(async (name) => [
                name,
                await readFile(join(directory, name), 'utf8'),
            ])
        )
    );
}

// Specs du banc React, lancées par la cible `test` native du socle de chaque
// appli de la vue.
export const REACT_STACK_SPECS = Object.freeze([
    'action-request-command.spec.ts',
    'application-frame.spec.ts',
    'application-session-tab.spec.ts',
    'entity-files.spec.ts',
    'page-composition-session.spec.ts',
]);
export const REACT_STACK_VIEW = 'application-session-react-native';

// `prepare-stack-tests.mjs react` : la vue native (espace rendu, applis des
// deux domaines, specs du banc), les dépendances de l'atelier liées, puis la
// configuration de vérification de types des sources et des specs du banc.
export async function prepareReactStack({
    generatorRoot,
    outputRoot,
    targetRoot,
}) {
    const workspaceRoot = join(generatorRoot, '..', '..');
    const view = join(outputRoot, REACT_STACK_VIEW);
    const packageSource = await readFile(join(workspaceRoot, 'package.json'));
    const packageModel = JSON.parse(packageSource.toString('utf8'));
    const workspace = await renderApplicationWorkspace({
        profiles: ['react-spa'],
        packages: {},
        packageManager: packageModel.packageManager,
        engines: packageModel.engines,
        githubRepository: 'fixtures/session-stack-tests',
        reviewOwner: 'fixture-reviewer',
    });
    const apps = await prepareReactStackView({
        view,
        workspaceFiles: {
            ...workspace,
            'package.json': packageSource,
            'bun.lock': await readFile(join(workspaceRoot, 'bun.lock')),
        },
        specs: await readStackSpecs(
            join(generatorRoot, 'stack-tests', 'react'),
            REACT_STACK_SPECS
        ),
        domains: SESSION_FIXTURE_DOMAINS,
    });
    // Les dépendances acquises de l'atelier ; jamais une installation.
    await symlink(
        join(workspaceRoot, 'node_modules'),
        join(view, 'node_modules'),
        'dir'
    );
    await rm(targetRoot, { recursive: true, force: true });
    await mkdir(targetRoot, { recursive: true });
    const sources = (extension) =>
        `../${REACT_STACK_VIEW}/${LIBS}/*-socle/src/**/*.${extension}`;
    await writeFile(
        join(targetRoot, 'tsconfig.typecheck.json'),
        `${JSON.stringify(
            {
                extends: `../${REACT_STACK_VIEW}/tsconfig.base.json`,
                // Les options du `tsconfig.spec.json` rendu d'un socle React.
                compilerOptions: {
                    jsx: 'react-jsx',
                    allowJs: false,
                    allowSyntheticDefaultImports: true,
                    strict: true,
                    noEmit: true,
                    types: ['vitest/globals', 'vite/client', 'node'],
                },
                include: [sources('ts'), sources('tsx')],
            },
            null,
            4
        )}\n`
    );
    await writeFile(
        join(targetRoot, 'stack-provenance.json'),
        `${JSON.stringify(
            {
                fixtureOnly: true,
                networkVerified: false,
                createdBy: 'commandes de l’atelier (create-app, publications)',
                apps,
                specs: REACT_STACK_SPECS,
                installs: false,
            },
            null,
            4
        )}\n`
    );
}
