// NGINX-FRAICHEUR, suivi de l'alerte : le workflow quotidien ouvre ou actualise
// une issue unique quand la fraîcheur est rouge, et la FERME quand un run
// PLANIFIÉ sur main est vert. Un seul job écrit, `followup`, et seulement
// `issues: write` ; il ne lance aucun code du dépôt.
//
// Ce module est distinct de `issueFollowupErrors` (check-workflow-privileges),
// qui garde le suivi de nx-migrations. Ici deux étapes, chacune avec sa
// condition exacte :
//   - ouvrir ou actualiser : le contrôle n'est PAS vert (`result` différent de
//     `success`, ou `code` ni `0` ni `3`) ; l'absence de `code` (le script n'a
//     pas pu s'exécuter) est donc un échec, jamais « à jour » ; le code 3
//     (EN ATTENTE de Dependabot) n'ouvre rien ;
//   - fermer : run planifié, contrôle réussi ET `code` égal à `0`. Un code 2
//     (vérification impossible), un code 3, un lancement manuel ou une autre
//     branche ne ferment rien.
//
// LISTE BLANCHE, pas liste noire : le job n'a droit qu'aux clés listées ici
// (ni `container`, ni `services`, ni `defaults`, ni `continue-on-error`, ni
// `uses`), à `shell: bash`, à un `env` exact, et ses scripts à `gh issue …`,
// `jq`, `test`, `echo` et `printf` (followup-shell-allowlist.mjs) : ni tube
// vers un interpréteur, ni `BASH_ENV`, ni écriture dans `$GITHUB_ENV`.
// Constantes et garde sont ici pour tenir sous le plafond de lignes de
// check-file-weight.mjs ; check-workflow-privileges.mjs les réexporte.
import {
    hasExactKeys,
    shellAllowlistErrors,
    shellCommandSet,
} from './followup-shell-allowlist.mjs';

export const NGINX_FRESHNESS_WORKFLOW = 'nginx-digest-freshness.yml';
export const NGINX_FOLLOWUP_CONDITION =
    "github.ref == 'refs/heads/main' && !cancelled()";
export const NGINX_OPEN_CONDITION =
    "needs.freshness.result != 'success' || (needs.freshness.outputs.code != '0' && needs.freshness.outputs.code != '3')";
export const NGINX_CLOSE_CONDITION =
    "github.event_name == 'schedule' && needs.freshness.result == 'success' && needs.freshness.outputs.code == '0'";
export const NGINX_FRESHNESS_STEP_ID = 'check';
export const NGINX_FRESHNESS_OUTPUT = '${{ steps.check.outputs.code }}';
export const NGINX_FRESHNESS_SINCE = '${{ steps.check.outputs.since }}';
export const NGINX_CHECK_RUN = [
    'node tools/generator-platform/check-nginx-digest.mjs',
    'bun run check:nginx-digest',
];

const TOKEN = '${{ github.token }}';
const ISSUE = (verb) => `gh issue ${verb}`;
const ALLOWED_COMMANDS = new Set([
    ISSUE('list'),
    ISSUE('create'),
    ISSUE('edit'),
    ISSUE('reopen'),
    ISSUE('close'),
    'jq',
    'test',
    'echo',
    'printf',
]);
const ALLOWED_REDIRECTS = new Set(['> "$body"']);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function stepErrors(step, role, env, commands, forbidden) {
    const errors = [];
    if (
        !hasExactKeys(step, ['name', 'if', 'shell', 'env', 'run']) ||
        step.shell !== 'bash' ||
        !same(step.env, env) ||
        typeof step.run !== 'string'
    )
        return [`${role} : clés, shell ou env hors liste blanche`];
    const shell = shellAllowlistErrors(step.run, ALLOWED_COMMANDS, {
        redirects: ALLOWED_REDIRECTS,
    });
    for (const message of shell) errors.push(`${role} : ${message}`);
    const found = shellCommandSet(step.run);
    if (
        !commands.every((command) => found.has(ISSUE(command))) ||
        forbidden.some((command) => found.has(ISSUE(command)))
    )
        errors.push(`${role} : étape qui sort de son rôle`);
    return errors;
}

export function nginxFollowupErrors(workflow) {
    const errors = [];
    const freshness = workflow?.jobs?.freshness;
    const followup = workflow?.jobs?.followup;
    if (
        !hasExactKeys(workflow, [
            'name',
            'on',
            'permissions',
            'concurrency',
            'jobs',
        ]) ||
        !same(workflow?.permissions, { contents: 'read' }) ||
        !hasExactKeys(workflow?.jobs, ['freshness', 'followup'])
    )
        errors.push(
            'workflow : clés racine ou jobs hors liste blanche (ni `env`, ni `defaults`, ni job en plus)'
        );
    const checks = (freshness?.steps ?? []).filter(
        (step) => step?.id === NGINX_FRESHNESS_STEP_ID
    );
    if (
        !hasExactKeys(freshness?.outputs, ['code', 'since']) ||
        freshness.outputs.code !== NGINX_FRESHNESS_OUTPUT ||
        freshness.outputs.since !== NGINX_FRESHNESS_SINCE ||
        checks.length !== 1 ||
        !NGINX_CHECK_RUN.includes(checks[0].run) ||
        !hasExactKeys(checks[0], ['name', 'id', 'env', 'run']) ||
        !same(checks[0].env, { GH_TOKEN: TOKEN })
    )
        errors.push(
            "fraîcheur : le job doit exposer `outputs.code` et `outputs.since` depuis l'étape `check`, qui est elle-même l'appel du contrôle, écrite avant l'échec"
        );
    if (
        !hasExactKeys(freshness, [
            'name',
            'runs-on',
            'timeout-minutes',
            'permissions',
            'outputs',
            'steps',
        ]) ||
        !same(freshness?.permissions, {
            contents: 'read',
            'pull-requests': 'read',
        })
    )
        errors.push(
            'fraîcheur : clés du job ou droits hors liste blanche (contents et pull-requests en lecture seulement)'
        );
    const [open, close, ...rest] = followup?.steps ?? [];
    if (
        !hasExactKeys(followup, [
            'name',
            'needs',
            'if',
            'runs-on',
            'timeout-minutes',
            'permissions',
            'steps',
        ]) ||
        followup.if !== NGINX_FOLLOWUP_CONDITION ||
        !same(followup.needs, ['freshness']) ||
        followup['runs-on'] !== 'ubuntu-24.04' ||
        !same(followup.permissions, { issues: 'write' }) ||
        rest.length > 0 ||
        !open ||
        !close ||
        open.if !== NGINX_OPEN_CONDITION ||
        close.if !== NGINX_CLOSE_CONDITION
    )
        errors.push(
            'suivi privilégié non borné à main et issues:write, ou conditions d’ouverture et de fermeture modifiées, ou clés du job hors liste blanche'
        );
    else
        errors.push(
            ...stepErrors(
                open,
                'suivi (ouvrir)',
                {
                    GH_TOKEN: TOKEN,
                    CODE: '${{ needs.freshness.outputs.code }}',
                    SINCE: '${{ needs.freshness.outputs.since }}',
                },
                ['list', 'create', 'edit', 'reopen', 'close'],
                []
            ),
            ...stepErrors(
                close,
                'suivi (fermer)',
                { GH_TOKEN: TOKEN },
                ['list', 'close'],
                ['create', 'edit', 'reopen']
            )
        );
    if (/secrets|GITHUB_TOKEN/.test(JSON.stringify(followup)))
        errors.push(
            'suivi : seul le jeton GitHub natif de l’étape est autorisé'
        );
    return errors.map((error) => `${NGINX_FRESHNESS_WORKFLOW} : ${error}`);
}
