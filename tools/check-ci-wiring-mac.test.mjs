// Preuves Mac : la machine dépend de l'impact, jamais la garantie. Importé par
// check-ci-wiring.test.mjs (plafond de lignes de check:weight).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

import { macProofErrors } from './check-ci-wiring.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const workflow = parse(read('../.github/workflows/ci.yml'));
const { contexts } = JSON.parse(
    read('../.github/branch-protection.main.json')
).required_status_checks;

const errors = (mutate, required = contexts) => {
    const copy = structuredClone(workflow);
    mutate?.(copy.jobs);
    return macProofErrors(copy, required);
};

// Attendus écrits à la main, hors de la liste de la garde.
const PROOFS = [
    ['publication-durability', 'durability', 'check:publication-durability'],
    [
        'library-candidate-isolation',
        'isolation',
        'check:library-candidate-isolation',
    ],
];
const stepOf = (job, pattern) =>
    job.steps.find(({ run }) => run && pattern.test(run));
const SELECTOR = /-ci-impact\.mjs --base/;
const MACHINE = /process\.platform/;

test('preuves Mac : ci.yml respecte le contrat', () => {
    assert.deepEqual(errors(), []);
});

test('preuves Mac : chaque job obligatoire garde sa preuve, sur sa machine', () => {
    for (const [id, impact, script] of PROOFS) {
        const proof = new RegExp(`${script}$`);
        const linux = "'ubuntu-24.04'";
        const mutants = {
            'job absent': (jobs) => delete jobs[id],
            'profil Mac retiré': (jobs) =>
                jobs[id].strategy.matrix.include.pop(),
            'profil Mac toujours sur Linux': (jobs) => {
                jobs[id].strategy.matrix.include[1].runner = 'ubuntu-24.04';
            },
            'impact ignoré : toujours Linux': (jobs) => {
                jobs[id]['runs-on'] =
                    `\${{ matrix.platform == 'darwin' && ${linux} || matrix.runner }}`;
            },
            'sortie vide prise pour « pas d’impact »': (jobs) => {
                jobs[id]['runs-on'] =
                    `\${{ matrix.platform == 'darwin' && needs.secrets.outputs.${impact} != 'true' && ${linux} || matrix.runner }}`;
            },
            'preuve sautée sur une sortie vide': (jobs) => {
                const step = stepOf(jobs[id], proof);
                step.if = step.if.replace("!= 'false'", "== 'true'");
            },
            'preuve sautée malgré l’impact': (jobs) => {
                stepOf(jobs[id], proof).if = "matrix.platform == 'linux'";
            },
            'preuve tolérée': (jobs) => {
                stepOf(jobs[id], proof)['continue-on-error'] = true;
            },
            'preuve masquée': (jobs) => {
                stepOf(jobs[id], proof).run += ' || true';
            },
            'preuve retirée': (jobs) => {
                jobs[id].steps = jobs[id].steps.filter(
                    (step) => step !== stepOf(jobs[id], proof)
                );
            },
            'preuve Mac lancée sur Linux sans impact': (jobs) => {
                delete stepOf(jobs[id], proof).if;
            },
            'machine non vérifiée': (jobs) => {
                jobs[id].steps = jobs[id].steps.filter(
                    (step) => step !== stepOf(jobs[id], MACHINE)
                );
            },
            'machine vérifiée après la preuve': (jobs) => {
                const step = stepOf(jobs[id], MACHINE);
                jobs[id].steps = [
                    ...jobs[id].steps.filter((other) => other !== step),
                    step,
                ];
            },
            'machine vérifiée sur Linux seulement': (jobs) => {
                stepOf(jobs[id], MACHINE).if = "matrix.platform == 'linux'";
            },
            'machine attendue erronée': (jobs) => {
                jobs[id].strategy.matrix.include[1].platform = 'linux';
            },
            'contrôle de machine toléré': (jobs) => {
                stepOf(jobs[id], MACHINE)['continue-on-error'] = true;
            },
            'impact non recalculé dans le job': (jobs) => {
                stepOf(jobs[id], SELECTOR).run =
                    `echo ${impact}=false >> "$GITHUB_OUTPUT"`;
            },
            'erreur du calcul tolérée dans le job': (jobs) => {
                stepOf(jobs[id], SELECTOR)['continue-on-error'] = true;
            },
            'job conditionnel': (jobs) => {
                jobs[id].if = "github.event_name == 'push'";
            },
            'needs retiré': (jobs) => delete jobs[id].needs,
            'needs vers un job non obligatoire': (jobs) => {
                jobs.sast.outputs = jobs.secrets.outputs;
                jobs.sast.steps.push(stepOf(jobs.secrets, SELECTOR));
                jobs[id].needs = 'sast';
                jobs[id]['runs-on'] = jobs[id]['runs-on'].replace(
                    'needs.secrets',
                    'needs.sast'
                );
            },
            'needs qui ne calcule rien': (jobs) => {
                jobs[id].needs = 'duplicates';
                jobs[id]['runs-on'] = jobs[id]['runs-on'].replace(
                    'needs.secrets',
                    'needs.duplicates'
                );
            },
            'sortie du calcul écrite en dur': (jobs) => {
                jobs.secrets.outputs[impact] = 'false';
            },
            'sortie du calcul croisée': (jobs) => {
                jobs.secrets.outputs[impact] =
                    '${{ steps.mac-impact.outputs.integration }}';
            },
            'calcul conditionnel': (jobs) => {
                stepOf(jobs.secrets, SELECTOR).if = 'always()';
            },
            'erreur du calcul tolérée': (jobs) => {
                stepOf(jobs.secrets, SELECTOR)['continue-on-error'] = true;
            },
            'erreur du calcul masquée': (jobs) => {
                const step = stepOf(jobs.secrets, SELECTOR);
                step.run = step.run.replace(
                    /(-ci-impact\.mjs --base .*)$/gm,
                    '$1 || true'
                );
            },
            'réponse du calcul réécrite': (jobs) => {
                stepOf(jobs.secrets, SELECTOR).run +=
                    `\necho "${impact}=false" >> "$GITHUB_OUTPUT"`;
            },
            'réponse du calcul réécrite dans le job': (jobs) => {
                stepOf(jobs[id], SELECTOR).run +=
                    `\necho "${impact}=false" >> $GITHUB_OUTPUT`;
            },
            'erreurs du shell coupées': (jobs) => {
                const step = stepOf(jobs.secrets, SELECTOR);
                step.run = `set +e\n${step.run}\ntrue`;
            },
        };
        for (const [name, mutate] of Object.entries(mutants))
            assert.notDeepEqual(errors(mutate), [], `accepté : ${id}, ${name}`);
    }
});

test('preuves Mac : le job du calcul et les deux jobs sont obligatoires', () => {
    for (const context of [
        'Secret scan (gitleaks)',
        'Publication durability (macos-apfs)',
        'Library candidate isolation (macos-sandbox)',
    ])
        assert.notDeepEqual(
            errors(
                undefined,
                contexts.filter((name) => name !== context)
            ),
            [],
            context
        );
});
