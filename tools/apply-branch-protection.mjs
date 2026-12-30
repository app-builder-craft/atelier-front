#!/usr/bin/env node
/**
 * apply-branch-protection.mjs — audit G-2 / P1-13
 *
 * Applique la protection de branche `main` et les réglages de fusion depuis
 * `.github/branch-protection.main.json` et `.github/repository-settings.json`
 * via `gh api` :
 * - status checks requis = jobs bloquants de `ci.yml`
 * - 1 approbation CODEOWNERS indépendante du dernier push
 * - historique linéaire et fusion par squash uniquement
 * - suppression automatique des branches après fusion
 * - pas de force-push / pas de suppression de branche
 * - enforce_admins : true (la règle s'applique aussi aux admins)
 *
 * Prérequis :
 *   1. `gh auth login` (scope `repo` / admin sur le dépôt)
 *   2. remote GitHub configuré, ou la variable `toolEnv('GITHUB_REPO')`
 *      valant `owner/name`
 *   3. les checks listés ont déjà tourné au moins une fois sur le dépôt
 *      (sinon GitHub refuse de les enregistrer comme required)
 *
 * Usage :
 *   bun run protect:main
 *   bun run protect:main -- --dry-run
 *   bun run protect:main -- --product owner/name --dry-run
 *   <variable toolEnv('GITHUB_REPO')>=owner/name bun run protect:main
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { toolEnv } from './generator-platform/core/atelier-signature.mjs';

const REPOSITORY_VARIABLE = toolEnv('GITHUB_REPO');

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const CONFIG_PATH = join(ROOT, '.github/branch-protection.main.json');
const REPOSITORY_CONFIG_PATH = join(ROOT, '.github/repository-settings.json');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const targetArgs = args.filter((arg) => arg !== '--dry-run');
const product = targetArgs[0] === '--product' ? targetArgs[1] : undefined;
if (
    targetArgs.length &&
    (targetArgs.length !== 2 ||
        !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(product ?? ''))
) {
    console.error('Usage : protect:main [--product owner/name] [--dry-run]');
    process.exit(1);
}

function gh(args, { input, ignoreFail = false } = {}) {
    try {
        return execFileSync('gh', args, {
            cwd: ROOT,
            encoding: 'utf8',
            input,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: process.env,
        });
    } catch (err) {
        if (ignoreFail) return null;
        const detail =
            String(err.stderr || '') ||
            String(err.stdout || '') ||
            String(err.message || '');
        throw new Error(`gh ${args.join(' ')} failed:\n${detail}`, {
            cause: err,
        });
    }
}

function resolveRepo() {
    if (process.env[REPOSITORY_VARIABLE]) {
        return process.env[REPOSITORY_VARIABLE].trim();
    }
    try {
        const out = gh([
            'repo',
            'view',
            '--json',
            'nameWithOwner',
            '-q',
            '.nameWithOwner',
        ]);
        return out.trim();
    } catch {
        throw new Error(
            'Dépôt GitHub introuvable. Configurez un remote (`gh repo set-default`)\n' +
                `ou exportez ${REPOSITORY_VARIABLE}=owner/name, après \`gh auth login\`.`
        );
    }
}

function readPayload(path) {
    const payload = JSON.parse(readFileSync(path, 'utf8'));
    delete payload.$comment;
    return payload;
}

const payload = readPayload(CONFIG_PATH);
if (product)
    payload.required_status_checks = {
        strict: payload.required_status_checks.strict,
        checks: [{ context: 'product-verify', app_id: 15368 }], // GitHub Actions
    };
const repositoryPayload = readPayload(REPOSITORY_CONFIG_PATH);

console.log(`Branche  : main`);
console.log(`Cible    : ${product ?? CONFIG_PATH}`);
console.log(
    `Checks   : ${product ? payload.required_status_checks.checks[0].context : payload.required_status_checks.contexts.join(' · ')}`
);
console.log(
    `Reviews  : ${payload.required_pull_request_reviews.required_approving_review_count} approval(s), CODEOWNERS=${payload.required_pull_request_reviews.require_code_owner_reviews}`
);
console.log(
    `Force-push : ${payload.allow_force_pushes ? 'autorisé' : 'interdit'}`
);
console.log(`Admins liés : ${payload.enforce_admins}`);
if (!product)
    console.log(
        `Fusion   : squash=${repositoryPayload.allow_squash_merge}, merge=${repositoryPayload.allow_merge_commit}, rebase=${repositoryPayload.allow_rebase_merge}`
    );
if (!product)
    console.log(
        `Branches : suppression après fusion=${repositoryPayload.delete_branch_on_merge}`
    );

if (dryRun) {
    console.log('\n--dry-run : protection de main qui serait envoyée :\n');
    console.log(JSON.stringify(payload, null, 2));
    if (!product) {
        console.log('\n--dry-run : réglages du dépôt qui seraient envoyés :\n');
        console.log(JSON.stringify(repositoryPayload, null, 2));
    }
    process.exit(0);
}

try {
    gh(['auth', 'status']);
} catch {
    console.error(
        '✖ gh non authentifié. Lancez :\n\n  gh auth login\n\npuis réessayez `bun run protect:main`.'
    );
    process.exit(1);
}

const repo = product ?? resolveRepo();
// Public ou privé, au choix de l'application. L'atelier, lui, n'a pas ce
// workflow : ses propres contrôles requis ne peuvent pas être remplacés ici.
const workflow = `repos/${repo}/contents/.github/workflows/verify.yml?ref=main`;
if (product && !gh(['api', workflow, '--jq', '.sha'], { ignoreFail: true }))
    throw new Error(
        `${repo} : .github/workflows/verify.yml illisible sur main. Poussez d'abord l'application, ou vérifiez l'accès au dépôt.`
    );
console.log(`Repo     : ${repo}`);

const body = JSON.stringify(payload);
const protect = (args, options) => {
    try {
        gh(args, options);
    } catch (error) {
        if (!/Upgrade to GitHub/.test(error.message)) throw error;
        throw new Error(
            `${repo} : GitHub ne protège un dépôt privé qu'avec une offre payante (Pro ou Team). Un dépôt public n'en a pas besoin.`,
            { cause: error }
        );
    }
};
protect(
    [
        'api',
        '--method',
        'PUT',
        '-H',
        'Accept: application/vnd.github+json',
        '-H',
        'X-GitHub-Api-Version: 2022-11-28',
        `repos/${repo}/branches/main/protection`,
        '--input',
        '-',
    ],
    { input: body }
);

if (!product)
    gh(
        [
            'api',
            '--method',
            'PATCH',
            '-H',
            'Accept: application/vnd.github+json',
            '-H',
            'X-GitHub-Api-Version: 2022-11-28',
            `repos/${repo}`,
            '--input',
            '-',
        ],
        { input: JSON.stringify(repositoryPayload) }
    );

console.log(
    product
        ? '\n✔ Protection de `main` appliquée.'
        : '\n✔ Protection de `main` et réglages du dépôt appliqués.'
);
console.log(
    `  Vérifier : gh api repos/${repo}/branches/main/protection --jq '{checks:.required_status_checks.contexts,reviews:.required_pull_request_reviews.required_approving_review_count,force:.allow_force_pushes}'`
);
if (!product)
    console.log(
        '\nNote : 1 approbation CODEOWNERS est requise et `enforce_admins` est\n' +
            'actif — personne ne peut approuver sa propre PR. La fusion dépend\n' +
            "donc d'au moins deux CODEOWNERS actifs (voir .github/CODEOWNERS)."
    );
