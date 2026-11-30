// NGINX-FRAICHEUR, suivi de l'alerte : le workflow quotidien ouvre ou actualise
// une issue unique quand la fraîcheur est rouge, et la FERME quand un run
// PLANIFIÉ sur main est vert. Un seul job écrit, `followup`, et seulement
// `issues: write` ; il ne lance aucun code du dépôt.
//
// Ce module est distinct de `issueFollowupErrors` (check-workflow-privileges),
// qui garde le suivi de nx-migrations : celui-ci n'ouvre qu'en échec et ne
// ferme jamais. Ici deux étapes, chacune avec sa condition exacte :
//   - ouvrir ou actualiser : le contrôle n'est PAS vert (`result` différent de
//     `success`, ou `code` différent de `0`) ; l'absence de `code` (le script
//     n'a pas pu s'exécuter) est donc un échec, jamais « à jour » ;
//   - fermer : run planifié, contrôle réussi ET `code` égal à `0`. Un code 2
//     (vérification impossible), un lancement manuel ou une autre branche ne
//     ferment rien.
// Constantes et garde sont ici pour tenir sous le plafond de lignes de
// check-file-weight.mjs ; check-workflow-privileges.mjs les réexporte.
export const NGINX_FRESHNESS_WORKFLOW = 'nginx-digest-freshness.yml';
export const NGINX_FOLLOWUP_CONDITION =
    "github.ref == 'refs/heads/main' && always()";
export const NGINX_OPEN_CONDITION =
    "needs.freshness.result != 'success' || needs.freshness.outputs.code != '0'";
export const NGINX_CLOSE_CONDITION =
    "github.event_name == 'schedule' && needs.freshness.result == 'success' && needs.freshness.outputs.code == '0'";
export const NGINX_FRESHNESS_STEP_ID = 'check';
export const NGINX_FRESHNESS_OUTPUT = '${{ steps.check.outputs.code }}';

const CODE_CANDIDATE =
    /\b(?:node|bun|bunx|nx|python[0-9.]*)\s|(?:^|\n)\s*(?:source|eval|bash|sh)\b|\bgh\s+(?:pr|workflow)\b|\bgit\b/;

export function nginxFollowupErrors(workflow) {
    const errors = [];
    const freshness = workflow?.jobs?.freshness;
    const followup = workflow?.jobs?.followup;
    if (
        freshness?.outputs?.code !== NGINX_FRESHNESS_OUTPUT ||
        !(freshness?.steps ?? []).some(
            (step) => step?.id === NGINX_FRESHNESS_STEP_ID
        )
    )
        errors.push(
            "fraîcheur : le job doit exposer `outputs.code` depuis l'étape `check`, écrite avant l'échec"
        );
    const [open, close, ...rest] = followup?.steps ?? [];
    if (
        followup?.if !== NGINX_FOLLOWUP_CONDITION ||
        followup?.needs?.join() !== 'freshness' ||
        JSON.stringify(followup?.permissions) !==
            JSON.stringify({ issues: 'write' }) ||
        rest.length > 0 ||
        !open ||
        !close ||
        open.uses ||
        close.uses ||
        open.if !== NGINX_OPEN_CONDITION ||
        close.if !== NGINX_CLOSE_CONDITION
    )
        errors.push(
            'suivi privilégié non borné à main et issues:write, ou conditions d’ouverture et de fermeture modifiées'
        );
    const openRun = open?.run ?? '';
    const closeRun = close?.run ?? '';
    if (
        CODE_CANDIDATE.test(openRun) ||
        CODE_CANDIDATE.test(closeRun) ||
        !['gh issue list', 'gh issue create', 'gh issue edit'].every((form) =>
            openRun.includes(form)
        ) ||
        !openRun.includes('gh issue reopen') ||
        /gh issue close/.test(openRun) ||
        !closeRun.includes('gh issue list') ||
        !closeRun.includes('gh issue close') ||
        /gh issue (?:create|edit|reopen)/.test(closeRun)
    )
        errors.push(
            'suivi : code candidat, déduplication absente ou étape qui sort de son rôle (ouvrir ou fermer)'
        );
    if (
        /secrets|GITHUB_TOKEN/.test(JSON.stringify(followup)) ||
        open?.env?.GH_TOKEN !== '${{ github.token }}' ||
        close?.env?.GH_TOKEN !== '${{ github.token }}'
    )
        errors.push(
            'suivi : seul le jeton GitHub natif de l’étape est autorisé'
        );
    return errors.map((error) => `${NGINX_FRESHNESS_WORKFLOW} : ${error}`);
}
