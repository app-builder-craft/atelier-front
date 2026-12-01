// NGINX-FRAICHEUR, garde du workflow quotidien de fraîcheur
// (.github/workflows/nginx-digest-freshness.yml). Décision « 1 » du
// propriétaire (2026-12-01) : la logique du suivi est sortie du shell
// (tools/nginx-digest-followup.mjs, tools/issue-followup.mjs). Cette garde ne
// vérifie que la FORME, sans analyser aucun script :
//   - le workflow : clés racine exactes (ni `env`, ni `defaults`, qui
//     atteindraient le job qui écrit), droits racine en lecture, deux jobs ;
//   - le job de contrôle : sorties `code` et `since` tirées de l'étape `check`,
//     qui est l'appel exact du contrôle, droits en lecture seulement ;
//   - le job de suivi : ÉGAL à NGINX_FOLLOWUP_JOB, clé par clé et valeur par
//     valeur (droits, runner, condition, étapes, `env`). Chaque écart est
//     nommé par son chemin ; une expression `${{ }}` dans un `run` a son
//     message propre.
// La 3e étape est la vérification du runtime que runtime-version-workflow.mjs
// impose après tout `setup-node` : elle est comparée à runtimeAssertion('node'),
// sa source unique, et non recopiée ici.
//
// check-workflow-privileges.mjs ne charge ce module que dans sa CLI (import
// dynamique) : les copies d'outils des tests de nx-migration-plan n'en
// dépendent pas.
import { parse as parseYaml } from 'yaml';

import { NGINX_FRESHNESS_WORKFLOW } from './check-workflow-privileges.mjs';
import { runtimeAssertion } from './runtime-version-workflow.mjs';

export const NGINX_FOLLOWUP_CONDITION =
    "github.ref == 'refs/heads/main' && !cancelled()";
export const NGINX_FOLLOWUP_RUN = 'node tools/nginx-digest-followup.mjs';
export const NGINX_FRESHNESS_STEP_ID = 'check';
export const NGINX_FRESHNESS_OUTPUT = '${{ steps.check.outputs.code }}';
export const NGINX_FRESHNESS_SINCE = '${{ steps.check.outputs.since }}';
export const NGINX_CHECK_RUN = [
    'node tools/generator-platform/check-nginx-digest.mjs',
    'bun run check:nginx-digest',
];

const TOKEN = '${{ github.token }}';

// Forme exacte du job qui écrit. Toute clé absente d'ici est refusée
// (`shell`, `container`, `services`, `continue-on-error`, `defaults`, `env`
// de job, `if` d'étape, `working-directory`...).
export const NGINX_FOLLOWUP_JOB = Object.freeze({
    name: 'Issue unique de suivi (main seulement)',
    needs: ['freshness'],
    if: NGINX_FOLLOWUP_CONDITION,
    'runs-on': 'ubuntu-24.04',
    'timeout-minutes': 10,
    permissions: { issues: 'write' },
    steps: [
        { uses: 'actions/checkout@v7', with: { 'persist-credentials': false } },
        {
            uses: 'actions/setup-node@v7',
            with: { 'node-version-file': '.nvmrc' },
        },
        runtimeAssertion('node'),
        {
            name: "Ouvrir, actualiser ou fermer l'issue unique",
            env: {
                GH_TOKEN: TOKEN,
                CODE: '${{ needs.freshness.outputs.code }}',
                SINCE: '${{ needs.freshness.outputs.since }}',
            },
            run: NGINX_FOLLOWUP_RUN,
        },
    ],
});

const isMapping = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = (value) => JSON.stringify(value) ?? 'rien';

function hasExactKeys(value, keys) {
    return (
        isMapping(value) && same(Object.keys(value).sort(), [...keys].sort())
    );
}

// Écarts entre `actual` et `expected`, nommés par leur chemin : clé non
// admise, clé manquante, nombre d'éléments, valeur. Aucune lecture du texte
// des scripts : un `run` est une valeur comme une autre, comparée à
// l'identique ; seule une expression `${{ }}` y reçoit un message propre.
export function exactShapeErrors(actual, expected, path) {
    if (isMapping(expected)) {
        if (!isMapping(actual)) return [`${path} : objet attendu`];
        const errors = [];
        for (const key of Object.keys(actual))
            if (!Object.hasOwn(expected, key))
                errors.push(`${path} : clé non admise « ${key} »`);
        for (const key of Object.keys(expected))
            if (!Object.hasOwn(actual, key))
                errors.push(`${path} : clé manquante « ${key} »`);
            else
                errors.push(
                    ...exactShapeErrors(
                        actual[key],
                        expected[key],
                        `${path}.${key}`
                    )
                );
        return errors;
    }
    if (Array.isArray(expected)) {
        if (!Array.isArray(actual)) return [`${path} : liste attendue`];
        if (actual.length !== expected.length)
            return [
                `${path} : ${actual.length} éléments, ${expected.length} attendus`,
            ];
        return expected.flatMap((item, index) =>
            exactShapeErrors(actual[index], item, `${path}[${index}]`)
        );
    }
    if (
        path.endsWith('.run') &&
        typeof actual === 'string' &&
        actual.includes('${{')
    )
        return [`${path} : expression \${{ }} interdite dans un run`];
    return actual === expected
        ? []
        : [`${path} : ${show(expected)} attendu, trouvé ${show(actual)}`];
}

export function nginxFollowupErrors(workflow) {
    const errors = [];
    const freshness = workflow?.jobs?.freshness;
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
    errors.push(
        ...exactShapeErrors(
            workflow?.jobs?.followup,
            NGINX_FOLLOWUP_JOB,
            'jobs.followup'
        )
    );
    return errors.map((error) => `${NGINX_FRESHNESS_WORKFLOW} : ${error}`);
}

// Point d'entrée de la CLI check-workflow-privileges : `workflows` est la
// liste { file, content } qu'elle a lue.
export function nginxFollowupContentErrors(workflows) {
    const entry = workflows.find(
        ({ file }) => file === NGINX_FRESHNESS_WORKFLOW
    );
    if (!entry) return [`${NGINX_FRESHNESS_WORKFLOW} : workflow absent`];
    let workflow;
    try {
        workflow = parseYaml(entry.content);
    } catch {
        return [`${NGINX_FRESHNESS_WORKFLOW} : YAML illisible`];
    }
    return nginxFollowupErrors(workflow);
}
