import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

// Contrat des étapes natives de runtime, partagé avec les gardes et leurs
// mutants. Node et Bun ne sont lus que depuis `.nvmrc` et `package.json`.
export const expr = (text) => '$' + '{{ ' + text + ' }}';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isMapping = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
const show = (value) => JSON.stringify(value) ?? 'rien';

// Versions des actions natives, lues dans ci.yml (une seule version par
// action), source unique des workflows écrits sous forme exacte : une montée
// de Dependabot, qui touche tous les workflows à la fois, reste verte.
export const CI_WORKFLOW = 'ci.yml';
export const VERSIONED_ACTIONS = ['actions/checkout', 'actions/setup-node'];

// `{ 'actions/checkout': 'actions/checkout@<sha40>', … }`, ou une erreur par action
// que ci.yml emploie en plusieurs versions (ou n'emploie pas). `consumer`
// nomme, dans le message, le workflow qui dépend de ces versions.
export function ciActionVersions(ci, consumer, actions = VERSIONED_ACTIONS) {
    const versions = {};
    const errors = [];
    const jobs = isMapping(ci?.jobs) ? Object.values(ci.jobs) : [];
    for (const action of actions) {
        const found = new Set();
        for (const job of jobs)
            for (const step of Array.isArray(job?.steps) ? job.steps : [])
                if (
                    typeof step?.uses === 'string' &&
                    step.uses.startsWith(`${action}@`)
                )
                    found.add(step.uses);
        if (found.size === 1) versions[action] = [...found][0];
        else
            errors.push(
                `${CI_WORKFLOW} : une seule version de ${action} attendue (source des versions ${consumer}), trouvé ${show([...found].sort())}`
            );
    }
    return { versions, errors };
}

function workflowActionVersions(file, consumer, actions) {
    const workflow = parse(
        readFileSync(
            new URL('../.github/workflows/' + file, import.meta.url),
            'utf8'
        )
    );
    const result = ciActionVersions(workflow, consumer, actions);
    return {
        ...result,
        errors: result.errors.map((message) => message.replace(/^[^:]+/, file)),
    };
}

function downloadArtifactVersion(consumer) {
    return workflowActionVersions('security-overrides-repair.yml', consumer, [
        'actions/download-artifact',
    ]);
}

export function nxActionVersions() {
    const consumer = 'du workflow Nx';
    const ci = workflowActionVersions(CI_WORKFLOW, consumer, [
        ...VERSIONED_ACTIONS,
        'oven-sh/setup-bun',
    ]);
    const download = downloadArtifactVersion(consumer);
    return {
        versions: { ...ci.versions, ...download.versions },
        errors: [...ci.errors, ...download.errors],
    };
}

export function runtimeAssertion(
    runtime,
    prefix = '',
    condition,
    nodeSeen = false
) {
    const lines = ['set -euo pipefail'];
    if (runtime === 'node' || nodeSeen)
        lines.push('test "$(node --version)" = "v$(cat ' + prefix + '.nvmrc)"');
    if (runtime === 'bun')
        lines.push(
            'expected="$(node -p \'require("./' +
                prefix +
                'package.json").packageManager.slice(4)\')"',
            'test "$(bun --version)" = "$expected"'
        );
    return {
        name: 'Verify ' + runtime + ' runtime against source',
        ...(condition === undefined ? {} : { if: condition }),
        shell: 'bash',
        run: lines.join('\n') + '\n',
    };
}

export function runtimeWorkflowErrors(entries) {
    const errors = [];
    let ci;
    for (const { file, workflow: w } of entries) {
        if (file === 'ci.yml') ci = w;
        if (/\b(?:NODE_VERSION|BUN_VERSION)\b/.test(JSON.stringify(w)))
            errors.push(file + ': pin de runtime concurrent');
        if (/\bdocker\s+(?:image\s+)?(?:push|login)\b/.test(JSON.stringify(w)))
            errors.push(file + ': publication/login Docker interdit');
        for (const [jobId, job] of Object.entries(w?.jobs ?? {})) {
            let nodeSeen = false;
            for (const [index, step] of (job.steps ?? []).entries()) {
                const type = step.uses?.startsWith('actions/setup-node@')
                    ? 'node'
                    : step.uses?.startsWith('oven-sh/setup-bun@')
                      ? 'bun'
                      : null;
                if (!type) continue;
                const source = type === 'node' ? '.nvmrc' : 'package.json';
                const key =
                    type === 'node' ? 'node-version-file' : 'bun-version-file';
                const qualification =
                    file === 'nx-migrations.yml' && jobId === 'qualification';
                const candidateRuntime =
                    qualification &&
                    (type === 'bun' ||
                        (type === 'node' &&
                            index >
                                job.steps.findIndex(
                                    (s) => s.id === 'qualification-checkout'
                                )));
                const candidate =
                    expr('runner.temp') + '/nx-qualified-candidate';
                if (
                    !same(step.with, {
                        [key]: candidateRuntime
                            ? candidate + '/' + source
                            : source,
                    }) ||
                    step['continue-on-error'] !== undefined
                )
                    errors.push(
                        file +
                            ': sélection native unique manquante (' +
                            type +
                            ')'
                    );
                const expected = runtimeAssertion(type, '', step.if, nodeSeen);
                if (candidateRuntime) expected['working-directory'] = candidate;
                if (!same(job.steps[index + 1], expected))
                    errors.push(
                        file +
                            ': assertion immédiate manquante/neutralisée (' +
                            type +
                            ')'
                    );
                if (type === 'node') nodeSeen = true;
            }
        }
    }
    if (
        !same(ci?.on, {
            push: { branches: ['main'] },
            pull_request: { branches: ['main'] },
            merge_group: { types: ['checks_requested'], branches: ['main'] },
            workflow_dispatch: null,
        })
    )
        errors.push('CI: événements ou chemins filtrés');
    const oracle = ci?.jobs?.oracle;
    if (
        oracle?.if !== undefined ||
        oracle?.['continue-on-error'] !== undefined ||
        oracle?.['timeout-minutes'] !== 45 ||
        oracle.steps?.find((s) => s.uses?.startsWith('actions/checkout@'))
            ?.with?.['persist-credentials'] !== false
    )
        errors.push('Oracle: plafond ou checkout non conformes');
    return errors;
}
