// Suites découpées par le lanceur natif (`node --test --test-shard`), revues
// A (A-1) et B (B-2) de l'étape D du lot 2 : forme canonique des tranches,
// appel exact et bloquant dans ci.yml. Importé par check-ci-wiring.test.mjs
// (plafond de lignes de check:weight).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

import { commandInvokes, shardFamilyErrors } from './check-ci-wiring.mjs';

// Suites découpées par le lanceur natif (`node --test --test-shard=k/N`) :
// une tranche oubliée, non canonique ou masquée perdrait des fichiers de test
// sans aucun rouge.
const CANONICAL_HINT =
    '(attendu : une seule commande « node --test … --test-shard=k/N … », sans NODE_OPTIONS, sans forme à deux arguments, sans opérateur du shell)';
const MASKED_HINT =
    '(if, continue-on-error, shell, working-directory, defaults.run ou chaîne needs)';
const nonCanonical = (script, definition) =>
    `package.json › ${script} : tranche non canonique « ${definition} » ${CANONICAL_HINT}`;
const inexact = (file, job, run) =>
    `${file} › ${job} : appel inexact d'une tranche « ${run} » (attendu : « bun run <tranche> », seul)`;
const masked = (file, job, script) =>
    `${file} › ${job} : tranche ${script} masquée ou conditionnelle ${MASKED_HINT}`;
const unlaunched = (family, index, total, script) =>
    `${family} : tranche ${index}/${total} (${script}) sans appel exact et bloquant dans ci.yml`;

test('tranches natives : famille complète admise ; tranche manquante, N différent, répétée, non lancée, non canonique ou masquée : refusées, nommées', () => {
    const suite = 'node --test tools/suite/*.test.mjs';
    const shard = (index, total) =>
        `node --test --test-shard=${index}/${total} tools/suite/*.test.mjs`;
    // `ci.yml` fictif : un job par étape donnée (texte du `run`, ou étape).
    const ci = (...steps) => [
        {
            file: 'ci.yml',
            workflow: {
                on: ['pull_request', 'push'],
                jobs: Object.fromEntries(
                    steps.map((step, at) => [
                        `j${at + 1}`,
                        {
                            'runs-on': 'ubuntu-latest',
                            steps: [
                                typeof step === 'string' ? { run: step } : step,
                            ],
                        },
                    ])
                ),
            },
        },
    ];
    const launched = ci('bun run check:suite:1', 'bun run check:suite:2');
    const family = {
        'check:suite': suite,
        'check:suite:1': shard(1, 2),
        'check:suite:2': shard(2, 2),
    };
    assert.deepEqual(
        shardFamilyErrors(family, launched),
        [],
        'famille complète refusée'
    );
    assert.deepEqual(
        shardFamilyErrors({ 'check:suite:1': shard(1, 2) }, launched),
        [`${suite} : tranches 1 sur 2 (attendu : 1, 2, chacune une fois)`],
        'tranche manquante non vue'
    );
    assert.deepEqual(
        shardFamilyErrors(
            { 'check:suite:1': shard(1, 2), 'check:suite:2': shard(2, 3) },
            launched
        ),
        [`${suite} : nombres de tranches différents (2, 3)`],
        'N différent non vu'
    );
    assert.deepEqual(
        shardFamilyErrors(
            { ...family, 'check:suite:1b': shard(1, 2) },
            ci(...['1', '1b', '2'].map((at) => `bun run check:suite:${at}`))
        ),
        [
            `${suite} : tranches 1, 1, 2 sur 2 (attendu : 1, 2, chacune une fois)`,
        ],
        'tranche répétée non vue'
    );
    assert.deepEqual(
        shardFamilyErrors(family, ci('bun run check:suite:1')),
        [unlaunched(suite, 2, 2, 'check:suite:2')],
        'tranche non lancée non vue'
    );
    // Lancée hors de ci.yml (workflow d'un autre événement) : non lancée.
    assert.deepEqual(
        shardFamilyErrors(family, [
            ...ci('bun run check:suite:1'),
            { ...ci('bun run check:suite:2')[0], file: 'quotidien.yml' },
        ]),
        [unlaunched(suite, 2, 2, 'check:suite:2')],
        'tranche lancée hors de ci.yml admise'
    );
    // Deux suites différentes sont deux familles : aucune ne complète l'autre.
    assert.equal(
        shardFamilyErrors(
            {
                'check:a:1': shard(1, 2),
                'check:b:2': shard(2, 2).replace('suite', 'autre'),
            },
            ci('bun run check:a:1', 'bun run check:b:2')
        ).length,
        2,
        'deux suites prises pour une famille'
    );
    // Revue A (A-1) et formes voisines : une tranche que la garde ne verrait
    // pas comme telle, ou dont le code de sortie serait masqué, est refusée
    // ET nommée ; la famille, privée d'elle, est incomplète.
    for (const [label, definition] of [
        [
            'A : forme à deux arguments',
            'node --test --test-shard 1/2 tools/suite/*.test.mjs',
        ],
        [
            'A : NODE_OPTIONS',
            'NODE_OPTIONS=--test-shard=1/2 node --test tools/suite/*.test.mjs',
        ],
        ['séparateur ;', `${shard(1, 2)}; true`],
        ['|| true', `${shard(1, 2)} || true`],
        ['chaîne &&', `${shard(1, 2)} && node tools/autre.mjs`],
        ['tuyau', `${shard(1, 2)} | cat`],
        [
            'développement $',
            'node --test --test-shard=$K/2 tools/suite/*.test.mjs',
        ],
        ['tranche 0', shard(0, 2)],
        ['deux options', `${shard(1, 2)} --test-shard=2/2`],
        ['préfixe', `env ${shard(1, 2)}`],
    ])
        assert.deepEqual(
            shardFamilyErrors(
                { ...family, 'check:suite:1': definition },
                launched
            ),
            [
                nonCanonical('check:suite:1', definition),
                `${suite} : tranches 2 sur 2 (attendu : 1, 2, chacune une fois)`,
            ],
            label
        );
    // Seule, la forme de A était ADMISE (aucune famille vue) : refusée.
    for (const definition of [
        'node --test --test-shard 1/2 tools/suite/*.test.mjs',
        'NODE_OPTIONS=--test-shard=1/2 node --test tools/suite/*.test.mjs',
    ])
        assert.deepEqual(
            shardFamilyErrors({ 'check:suite:1': definition }, launched),
            [nonCanonical('check:suite:1', definition)],
            `seule : ${definition}`
        );
    // Revue B (B-2) : l'appel de la tranche dans la CI est EXACT et
    // BLOQUANT ; une sortie masquée, une condition ou un job toléré en échec
    // est refusé, nommé.
    const run = 'bun run check:suite:2';
    for (const [label, step, expected] of [
        [
            'B : || true',
            `${run} || true`,
            inexact('ci.yml', 'j2', `${run} || true`),
        ],
        [
            'B : ; exit 0',
            `${run}; exit 0`,
            inexact('ci.yml', 'j2', `${run}; exit 0`),
        ],
        [
            'B : continue-on-error',
            { run, 'continue-on-error': true },
            masked('ci.yml', 'j2', 'check:suite:2'),
        ],
        ['B : if', { run, if: false }, masked('ci.yml', 'j2', 'check:suite:2')],
        [
            'shell',
            { run, shell: 'true {0}' },
            masked('ci.yml', 'j2', 'check:suite:2'),
        ],
    ])
        assert.deepEqual(
            shardFamilyErrors(family, ci('bun run check:suite:1', step)),
            [expected, unlaunched(suite, 2, 2, 'check:suite:2')],
            label
        );
    const tolerated = ci('bun run check:suite:1', run);
    tolerated[0].workflow.jobs.j2['continue-on-error'] = true;
    assert.deepEqual(
        shardFamilyErrors(family, tolerated),
        [
            masked('ci.yml', 'j2', 'check:suite:2'),
            unlaunched(suite, 2, 2, 'check:suite:2'),
        ],
        'job toléré en échec admis'
    );
    // L'option ne passe jamais par l'environnement d'un workflow.
    assert.deepEqual(
        shardFamilyErrors(
            family,
            ci('bun run check:suite:1', {
                run,
                env: { NODE_OPTIONS: '--test-shard=1/2' },
            })
        ),
        [
            'ci.yml › jobs.j2.steps.0.env.NODE_OPTIONS : « --test-shard » hors de package.json ; une tranche se lance par « bun run <tranche> »',
        ],
        'NODE_OPTIONS du workflow admis'
    );
});

test('tranches du moteur de l’étape B : la suite cœur entière, en trois jobs de ci.yml, chaque tranche lancée par un appel exact et bloquant ; formes fautives des revues A et B refusées', () => {
    const directory = new URL('../.github/workflows/', import.meta.url);
    // Workflows RÉELS du dépôt, relus à chaque appel (copie neuve).
    const workflows = () =>
        readdirSync(directory)
            .filter((file) => /\.ya?ml$/.test(file))
            .sort()
            .map((file) => ({
                file,
                workflow: parse(readFileSync(new URL(file, directory), 'utf8')),
            }));
    const { scripts } = JSON.parse(
        readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    );
    const shards = [
        'check:generator-platform:core:shard-1',
        'check:generator-platform:core:shard-2',
        'check:generator-platform:core:shard-3',
    ];
    // La famille des trois tranches est la commande de la suite cœur entière.
    for (const [index, script] of shards.entries())
        assert.equal(
            scripts[script],
            scripts['check:generator-platform:core'].replace(
                'node --test ',
                `node --test --test-shard=${index + 1}/${shards.length} `
            ),
            script
        );
    const ci = workflows().find(({ file }) => file === 'ci.yml').workflow;
    const jobs = Object.entries(ci.jobs).filter(([, job]) =>
        (job.steps ?? []).some(
            (step) =>
                typeof step.run === 'string' &&
                shards.some((script) =>
                    commandInvokes(step.run, `bun run ${script}`)
                )
        )
    );
    // Une tranche par job : les trois tournent en parallèle, chacune sous le
    // délai de son job.
    assert.deepEqual(
        jobs.map(([id]) => id),
        ['guardrails', 'generator-core-shard-2', 'generator-core-shard-3'],
        'une tranche par job'
    );
    // Parade de la revue B (B-2), sur le modèle du câblage de
    // `check:session-browser` : chaque étape de tranche est un appel EXACT,
    // ni masqué ni conditionnel, dans un job ni toléré ni conditionnel.
    for (const [index, [, job]] of jobs.entries()) {
        assert.equal(job.needs, undefined, 'tranches indépendantes');
        assert.deepEqual(
            job.steps
                .filter((step) =>
                    shards.some((script) =>
                        commandInvokes(step.run ?? '', 'bun run ' + script)
                    )
                )
                .map((step) => step.run.trim()),
            ['bun run ' + shards[index]],
            'un seul appel de la tranche prévue par job'
        );
        assert.equal(
            job['continue-on-error'],
            undefined,
            'tranche : job masqué'
        );
        assert.equal(job.if, undefined, 'tranche : job conditionnel');
        for (const step of job.steps ?? [])
            if (
                typeof step.run === 'string' &&
                shards.some((script) =>
                    commandInvokes(step.run, `bun run ${script}`)
                )
            ) {
                assert.ok(
                    shards.some(
                        (script) => step.run.trim() === `bun run ${script}`
                    ),
                    `tranche : appel inexact « ${step.run.trim()} »`
                );
                assert.equal(
                    step['continue-on-error'],
                    undefined,
                    'tranche : étape masquée'
                );
                assert.equal(
                    step.if,
                    undefined,
                    'tranche : étape conditionnelle'
                );
            }
    }
    assert.deepEqual(
        shardFamilyErrors(scripts, workflows()),
        [],
        'tranches du moteur incomplètes ou non lancées'
    );
    for (const script of shards)
        assert.ok(
            scripts['check:all'].includes(`bun run ${script} `),
            `check:all : ${script}`
        );
    // Formes fautives des relecteurs, rejouées sur le dépôt RÉEL : rouges,
    // nommées.
    const family = 'node --test tools/generator-platform/*.test.mjs';
    const jobOf = (script) =>
        jobs.find(([, job]) =>
            job.steps.some((step) => step.run === `bun run ${script}`)
        )[0];
    const mutated = (script, change) => {
        const all = workflows();
        const step = Object.values(
            all.find(({ file }) => file === 'ci.yml').workflow.jobs
        )
            .flatMap((job) => job.steps ?? [])
            .find((entry) => entry.run === `bun run ${script}`);
        change(step);
        return all;
    };
    for (const [label, script, change, expected] of [
        [
            'tranche 3 conditionnelle',
            shards[2],
            (step) => (step.if = "github.event_name == 'push'"),
            masked('ci.yml', jobOf(shards[2]), shards[2]),
        ],
        [
            'B : continue-on-error sur la tranche 2',
            shards[1],
            (step) => (step['continue-on-error'] = true),
            masked('ci.yml', jobOf(shards[1]), shards[1]),
        ],
        [
            'B : || true',
            shards[1],
            (step) => (step.run += ' || true'),
            inexact('ci.yml', jobOf(shards[1]), `bun run ${shards[1]} || true`),
        ],
        [
            'B : ; exit 0',
            shards[1],
            (step) => (step.run += '; exit 0'),
            inexact('ci.yml', jobOf(shards[1]), `bun run ${shards[1]}; exit 0`),
        ],
        [
            'B : continue-on-error sur la tranche 1',
            shards[0],
            (step) => (step['continue-on-error'] = true),
            masked('ci.yml', jobOf(shards[0]), shards[0]),
        ],
    ])
        assert.deepEqual(
            shardFamilyErrors(scripts, mutated(script, change)),
            [
                expected,
                unlaunched(
                    family,
                    shards.indexOf(script) + 1,
                    shards.length,
                    script
                ),
            ],
            label
        );
    const onlyFirst = Object.fromEntries(
        Object.entries(scripts).filter(
            ([name]) => !shards.slice(1).includes(name)
        )
    );
    for (const [label, definition] of [
        [
            'A : forme à deux arguments, tranches 2 et 3 absentes',
            'node --test --test-shard 1/3 tools/generator-platform/*.test.mjs',
        ],
        [
            'A : NODE_OPTIONS, tranches 2 et 3 absentes',
            'NODE_OPTIONS=--test-shard=1/3 node --test tools/generator-platform/*.test.mjs',
        ],
    ])
        assert.deepEqual(
            shardFamilyErrors(
                { ...onlyFirst, [shards[0]]: definition },
                workflows()
            ),
            [nonCanonical(shards[0], definition)],
            label
        );
});
