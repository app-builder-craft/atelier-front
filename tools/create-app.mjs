#!/usr/bin/env node
import {
    extractInputBudget,
    withInputBudget,
} from './generator-platform/core/input-budget-options.mjs';
import { pathToFileURL } from 'node:url';

import {
    planApplicationShell,
    publicApplicationShellPlan,
    publicApplicationShellResult,
    publishApplicationShell,
} from './generator-platform/core/application-shell-publication.mjs';
import { commandSuffix } from './generator-platform/core/product-command-error.mjs';
import { toolEnv } from './generator-platform/core/atelier-signature.mjs';
import { loadJson, repositoryRoot } from './generator-platform/validate-ir.mjs';

// Code d'erreur d'usage de la ligne de commande.
const CLI_USAGE = toolEnv('CLI_USAGE');

function fail(message) {
    throw Object.assign(new Error(message), { code: CLI_USAGE });
}

export function parseArgs(argv) {
    let parsed;
    try {
        parsed = extractInputBudget(argv);
    } catch (error) {
        fail(error.message);
    }
    const options = parseCommandArgs(parsed.args);
    Object.defineProperty(options, 'inputBudget', { value: parsed.budget });
    return options;
}
function parseCommandArgs(argv) {
    if (argv.includes('--explain')) {
        if (argv.length !== 1)
            fail('--explain doit être utilisé seul, sans autre argument.');
        return { explain: true };
    }
    const options = { dryRun: false, profile: 'angular-pwa' };
    const seen = new Set();
    const valueOptions = new Set([
        '--design',
        '--experience',
        '--app',
        '--profile',
        '--expect-plan',
        '--target-root',
        '--repository-root',
    ]);
    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (seen.has(argument)) fail('Une option ne peut pas être répétée.');
        seen.add(argument);
        if (
            valueOptions.has(argument) &&
            (!argv[index + 1] || argv[index + 1].startsWith('--'))
        ) {
            if (argument === '--expect-plan')
                fail('--expect-plan exige un plan_id SHA-256.');
            fail('Valeur d’option requise.');
        }
        if (argument === '--design') options.designPath = argv[++index];
        else if (argument === '--experience')
            options.experienceId = argv[++index];
        else if (argument === '--app') options.appName = argv[++index];
        else if (argument === '--profile') options.profile = argv[++index];
        else if (argument === '--target-root')
            options.targetRoot = argv[++index];
        else if (argument === '--repository-root')
            options.repositoryRoot = argv[++index];
        else if (argument === '--dry-run') options.dryRun = true;
        else if (argument === '--expect-plan') {
            options.expectedPlanId = argv[++index];
            if (!options.expectedPlanId)
                fail('--expect-plan exige un plan_id SHA-256.');
        } else if (argument === '--apply')
            fail(
                '--apply a été retiré : la création est directe. Utiliser --expect-plan <plan_id> pour vérifier un plan revu.'
            );
        else
            fail(
                argv.includes('--target-root')
                    ? 'Argument inconnu ou option interdite.'
                    : `Argument inconnu : ${argument}`
            );
    }
    if (!options.designPath || !options.experienceId || !options.appName)
        fail('--design, --experience et --app sont requis.');
    if (options.repositoryRoot && !options.targetRoot)
        fail('--repository-root exige --target-root.');
    if (options.dryRun && options.expectedPlanId)
        fail('--dry-run et --expect-plan sont exclusifs.');
    if (
        options.expectedPlanId !== undefined &&
        !/^[a-f0-9]{64}$/.test(options.expectedPlanId)
    )
        fail('--expect-plan exige un plan_id SHA-256 valide.');
    if (options.targetRoot && !options.dryRun && !options.expectedPlanId)
        fail('Le mode extérieur exige --dry-run ou --expect-plan <plan_id>.');
    return options;
}

async function schemas() {
    return Promise.all([
        loadJson(
            new URL(
                './generator-platform/schemas/application-design.schema.json',
                import.meta.url
            )
        ),
        loadJson(
            new URL(
                './generator-platform/schemas/backend-contract.schema.json',
                import.meta.url
            )
        ),
    ]);
}

export async function main(argv = process.argv.slice(2)) {
    const options = parseArgs(argv);
    return withInputBudget(options.inputBudget, () => runCommand(options));
}
async function runCommand(options) {
    if (options.explain) {
        const { formatCommandExplanation } =
            await import('./command-explanations.mjs');
        process.stdout.write(formatCommandExplanation('create-app'));
        return;
    }
    const [applicationDesignSchema, backendContractSchema] = await schemas();
    const common = {
        workspaceRoot: repositoryRoot,
        repositoryRoot: options.repositoryRoot,
        ...(options.targetRoot ? { targetRoot: options.targetRoot } : {}),
        designPath: options.designPath,
        experienceId: options.experienceId,
        appName: options.appName,
        profile: options.profile,
        applicationDesignSchema,
        backendContractSchema,
    };
    if (options.dryRun) {
        console.log(
            JSON.stringify(
                publicApplicationShellPlan(await planApplicationShell(common)),
                null,
                2
            )
        );
        return;
    }
    const result = await publishApplicationShell({
        ...common,
        expectedPlanId: options.expectedPlanId,
    });
    console.log(JSON.stringify(publicApplicationShellResult(result), null, 2));
}

if (
    process.argv[1] &&
    pathToFileURL(process.argv[1]).href === import.meta.url
) {
    main().catch((error) => {
        const external = process.argv.includes('--target-root');
        const known =
            error.code === CLI_USAGE ||
            /^INPUT_TOO_(DEEP|LARGE)/.test(error.message) ||
            error.message.startsWith('external application:') ||
            error.message.startsWith('library dependency resolution:');
        const message =
            external && !known
                ? 'Création extérieure refusée ; inspecter les entrées localement.'
                : error.message;
        console.error(`❌ ${message}${commandSuffix(error)}`);
        process.exitCode = 1;
    });
}
