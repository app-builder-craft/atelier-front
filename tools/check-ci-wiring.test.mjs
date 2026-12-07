import './runtime-version-policy.test.mjs';
// Contre-tests NGINX-FRAICHEUR (C1), dans le même contexte CI.
import './check-ci-wiring-nginx.test.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { parse } from 'yaml';
import test from 'node:test';
import { nxWorkflowErrors } from './nx-migration-plan.mjs';

import {
    commandInvokes,
    hookCommands,
    packageToolInvocations,
    shardFamilyErrors,
    workflowRunCommands,
} from './check-ci-wiring.mjs';
import {
    escapeRegExp,
    signatureIdentifier,
    signatureName,
    toolEnv,
} from './generator-platform/core/atelier-signature.mjs';

// Noms d'outils de la CI, dérivés des sources uniques de l'atelier.
const PROOF_ROOT = toolEnv('EXTERNAL_APPLICATION_PROOF_ROOT');
const PROOF_DIRECTORY = signatureName('external-application-proof');
const LINT_PROBE = signatureIdentifier('UndefinedLintProbe');

test('Nx : calcul Linux sur l’image de l’Oracle et artefact Linux du même run', () => {
    const workflow = parse(
        readFileSync(
            new URL('../.github/workflows/nx-migrations.yml', import.meta.url),
            'utf8'
        )
    );
    const ci = parse(
        readFileSync(
            new URL('../.github/workflows/ci.yml', import.meta.url),
            'utf8'
        )
    );
    const oracleImage = ci.jobs.oracle['runs-on'];
    assert.match(oracleImage, /^ubuntu-/);
    assert.equal(workflow.jobs.calculate['runs-on'], '${{ matrix.os }}');
    assert.deepEqual(
        workflow.jobs.calculate.strategy.matrix.os.filter((os) =>
            os.startsWith('ubuntu-')
        ),
        [oracleImage],
        'la mesure Linux doit utiliser la même image que son contrôle requis'
    );
    const download = workflow.jobs.publish.steps.find((step) =>
        step.uses?.startsWith('actions/download-artifact@')
    );
    assert.equal(
        download.with.name,
        `nx-migration-${oracleImage}` +
            '-${{ github.run_id }}-${{ github.run_attempt }}',
        'la publication doit reprendre le résultat Linux du même run et essai'
    );
});

test('Nx : calcul readonly, publication depuis main seule, aucun code candidat dans le job privilégié', () => {
    const workflow = parse(
        readFileSync(
            new URL('../.github/workflows/nx-migrations.yml', import.meta.url),
            'utf8'
        )
    );
    assert.deepEqual(nxWorkflowErrors(workflow), []);
    const pkg = JSON.parse(
        readFileSync(new URL('../package.json', import.meta.url))
    );
    assert.match(
        pkg.scripts['check:ci-wiring'],
        /node --test .*tools\/nx-migration-plan\.test\.mjs/
    );
    for (const mutate of [
        (w) => {
            const step = w.jobs.publish.steps.find((s) => s.id === 'publish');
            step.run = step.run.replace(
                'gh pr create --draft ',
                'gh pr create '
            );
        },
        (w) => {
            w.jobs.publish.steps.find((s) => s.id === 'publish').run +=
                '\ngh pr ready "$MIGRATION_BRANCH"';
        },
        (w) => {
            w.jobs.publish.steps.find((s) => s.id === 'publish').run +=
                '\ngh pr edit "$MIGRATION_BRANCH" --add-reviewer soumailakouda';
        },
        (w) => {
            const step = w.jobs.publish.steps.find((s) => s.id === 'publish');
            step.run = step.run.replace(
                'gh pr create --draft ',
                'gh pr create --draft -r soumailakouda '
            );
        },
        (w) => {
            w.jobs.calculate.steps.push({
                run: "git commit -m 'Co-Authored-By: Codex <noreply@openai.com>'",
            });
        },
        (w) => {
            w.jobs.publish.steps.find((s) => s.id === 'publish').run +=
                '\necho "Préparé par Codex"';
        },
        (w) => {
            w.permissions.contents = 'write';
        },
        (w) => {
            w.jobs.calculate.permissions = { contents: 'write' };
        },
        (w) => {
            w.jobs.calculate.env.GH_TOKEN = '${{ github.token }}';
        },
        (w) => {
            w.jobs.plan.env = { TOKEN: '${{ secrets.SOME_SECRET }}' };
        },
        (w) => {
            w.jobs.calculate.steps[0].with['persist-credentials'] = true;
        },
        (w) => {
            w.jobs.publish.if = "github.event_name == 'pull_request'";
        },
        (w) => {
            w.jobs.publish.if = "github.ref == 'refs/heads/main'";
        },
        (w) => {
            w.jobs.publish.env.EXPECTED_BUNDLE_SHA256 =
                'empreinte de l’artefact';
        },
        (w) => {
            w.jobs.publish.steps.find((s) =>
                s.uses?.startsWith('actions/download-artifact@')
            ).with['run-id'] = '123';
        },
        (w) => {
            w.jobs.publish.steps.find((s) =>
                s.uses?.startsWith('actions/download-artifact@')
            ).with.name =
                'nx-migration-ubuntu-24.04-${{ github.run_id }}-${{ github.run_attempt }}';
        },
        (w) => {
            w.jobs.calculate.steps.push({ run: 'git push origin HEAD' });
        },
        (w) => {
            w.jobs.publish.steps.push({ run: 'node tools/anything.mjs' });
        },
        (w) => {
            w.jobs.publish.steps.push({ run: 'bun install' });
        },
        (w) => {
            w.jobs.publish.steps.push({ run: 'nx migrate' });
        },
        (w) => {
            w.jobs.publish.steps.find((s) => s.id === 'verify').run =
                'git bundle verify "$bundle"';
        },
        (w) => {
            w.jobs.publish.steps.find((s) => s.id === 'publish').run =
                'gh pr merge --auto';
        },
        (w) => {
            w.on.pull_request.paths = ['**'];
        },
    ]) {
        const candidate = structuredClone(workflow);
        mutate(candidate);
        assert.notDeepEqual(
            nxWorkflowErrors(candidate),
            [],
            'le contre-exemple doit être rouge'
        );
    }
});

test('Nx : les options de revue sont refusées sur gh pr sans confondre git diff-tree -r', () => {
    const workflow = parse(
        readFileSync(
            new URL('../.github/workflows/nx-migrations.yml', import.meta.url),
            'utf8'
        )
    );
    assert.match(
        workflow.jobs.publish.steps.find((s) => s.id === 'verify').run,
        /git diff-tree --no-commit-id -r /
    );
    assert.deepEqual(nxWorkflowErrors(workflow), []);
    for (const action of ['create', 'edit']) {
        for (const option of ['-r', '--reviewer', '--add-reviewer']) {
            for (const separator of option === '-r'
                ? [' ', '=', '']
                : [' ', '=']) {
                for (const continuation of [' ', ' \\\n  ']) {
                    const candidate = structuredClone(workflow);
                    candidate.jobs.publish.steps.find(
                        (s) => s.id === 'publish'
                    ).run +=
                        `\ngh pr ${action}${continuation}${option}${separator}soumailakouda`;
                    assert.notDeepEqual(
                        nxWorkflowErrors(candidate),
                        [],
                        `${action} ${option}${separator} doit être refusé`
                    );
                }
            }
        }
    }
});

test('Nx : seules les cinq commandes gh du publisher sont admises, pas REST, GraphQL ou revue', () => {
    const workflow = parse(
        readFileSync(
            new URL('../.github/workflows/nx-migrations.yml', import.meta.url),
            'utf8'
        )
    );
    const run = workflow.jobs.publish.steps.find((s) => s.id === 'publish').run;
    assert.deepEqual(
        [...run.matchAll(/\bgh ([a-z-]+ [a-z-]+)/g)].map((m) => m[1]),
        ['pr list', 'auth setup-git', 'pr create', 'pr edit', 'workflow run']
    );
    assert.deepEqual(nxWorkflowErrors(workflow), []);
    for (const command of [
        'gh api -X POST repos/example/repo/pulls/1/requested_reviewers -f reviewers[]=soumailakouda',
        'gh api graphql -f query=markPullRequestReadyForReview',
        'gh pr ready',
        'gh pr merge',
        'gh pr review --approve',
        'gh repo edit',
        'gh auth login',
        'gh workflow disable ci.yml',
        'gh --repo example/repo api graphql',
        'gh pr create --title autre',
        'gh pr create --draft --draft=false',
        'gh pr create --draft -d=false',
    ]) {
        for (const continuation of [' ', ' \\\n  ']) {
            const candidate = structuredClone(workflow);
            candidate.jobs.publish.steps.find((s) => s.id === 'publish').run +=
                `\n${command.replace('gh ', `gh${continuation}`)}`;
            assert.notDeepEqual(nxWorkflowErrors(candidate), [], command);
        }
    }
});

test('la configuration de lint des outils refuse les identifiants non liés', async () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const eslint = new ESLint({
        cwd: root,
        overrideConfigFile: join(root, 'eslint.config.mjs'),
        allowInlineConfig: false,
        fix: false,
        cache: false,
    });
    const cases = [
        {
            code: "process.stdout.write('fixture');\n",
            expected: [],
        },
        {
            code: `process.stdout.write(${LINT_PROBE});\n`,
            expected: [{ ruleId: 'no-undef', severity: 2 }],
        },
        {
            code: `process.stdout.write(typeof ${LINT_PROBE});\n`,
            expected: [{ ruleId: 'no-undef', severity: 2 }],
        },
    ];
    for (const file of [
        'tools/check-engines.mjs',
        'tools/generator-platform/validate-ir.mjs',
    ]) {
        const filePath = join(root, file);
        assert.equal(await eslint.isPathIgnored(filePath), false, file);
        for (const { code, expected } of cases) {
            const results = await eslint.lintText(code, { filePath });
            assert.equal(results.length, 1, file);
            const result = results[0];
            assert.equal(result.fatalErrorCount, 0, file);
            assert.ok(
                result.messages.every((message) => message.fatal !== true)
            );
            assert.deepEqual(
                result.messages.map(({ ruleId, severity }) => ({
                    ruleId,
                    severity,
                })),
                expected,
                `${file}: ${code}`
            );
        }
    }
});

test('ignore une commande seulement citée dans un commentaire YAML', () => {
    const commands = workflowRunCommands(`
# bun run check:ghost
jobs:
  proof:
    runs-on: ubuntu-latest
    steps:
      - name: autre contrôle
        run: bun run check:real
`);
    assert.deepEqual(commands, ['bun run check:real']);
});

test('extrait les commandes simples et multilignes des steps réelles', () => {
    const commands = workflowRunCommands(`
jobs:
  proof:
    steps:
      - run: bun run check:first
      - run: |
          bun run check:second
          bun run check:third
`);
    assert.deepEqual(commands, [
        'bun run check:first',
        'bun run check:second\nbun run check:third\n',
    ]);
});

test('refuse un workflow YAML invalide', () => {
    assert.throws(
        () => workflowRunCommands('jobs:\n  broken: [', 'broken.yml'),
        /broken\.yml: YAML invalide/
    );
});

test('ignore les commentaires des hooks', () => {
    assert.deepEqual(
        hookCommands('# bun run check:ghost\nbun run check:real\n'),
        ['bun run check:real']
    );
});

test('ne confond pas une commande exécutée avec du texte affiché', () => {
    assert.equal(
        commandInvokes(
            'echo "bun run check:library-setup-integration"',
            'bun run check:library-setup-integration'
        ),
        false
    );
    assert.equal(
        commandInvokes(
            'prepare && bun run check:library-setup-integration --verbose',
            'bun run check:library-setup-integration'
        ),
        true
    );
});

test('extrait toutes les commandes Node feuilles d’un script package', () => {
    assert.deepEqual(
        packageToolInvocations(
            'node --test tools/check-a.test.mjs && node tools/check-a.mjs'
        ),
        ['node --test tools/check-a.test.mjs', 'node tools/check-a.mjs']
    );
});

test('borne le miroir APT avant l’installation officielle Playwright', () => {
    const ci = readFileSync(
        new URL('../.github/workflows/ci.yml', import.meta.url),
        'utf8'
    );
    const commands = workflowRunCommands(ci, '.github/workflows/ci.yml');
    const aptPolicyIndex = commands.findIndex((command) =>
        command.includes(
            `/etc/apt/apt.conf.d/80-${signatureName('ci-network')}`
        )
    );
    const playwrightIndex = commands.findIndex((command) =>
        commandInvokes(command, 'bunx playwright install chromium --with-deps')
    );

    assert.notEqual(aptPolicyIndex, -1, 'la politique réseau APT doit exister');
    assert.notEqual(
        playwrightIndex,
        -1,
        'l’installation officielle Playwright doit rester présente'
    );
    assert.ok(
        aptPolicyIndex < playwrightIndex,
        'la politique APT doit être appliquée avant Playwright'
    );

    const aptPolicy = commands[aptPolicyIndex];
    assert.match(aptPolicy, /Acquire::Retries "1";/);
    assert.match(aptPolicy, /Acquire::http::Timeout "10";/);
    assert.match(aptPolicy, /Acquire::https::Timeout "10";/);
    assert.doesNotMatch(
        aptPolicy,
        /\|\|\s*(?:true|echo)/,
        'une panne APT ne doit jamais être masquée'
    );
});

test('T17 : preuve extérieure réelle, versions installées et rapports texte sont câblés', () => {
    const ci = readFileSync(
        new URL('../.github/workflows/ci.yml', import.meta.url),
        'utf8'
    );
    const pkg = JSON.parse(
        readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    );
    function requireExternalProof(workflow) {
        const commands = workflowRunCommands(workflow);
        for (const invocation of [
            'bun run test:external-application-shells',
            'bun run check:external-application-shells',
        ]) {
            assert.ok(
                commands.some((command) => commandInvokes(command, invocation)),
                `Invocation absente : ${invocation}`
            );
        }
    }
    requireExternalProof(ci);
    assert.equal(
        pkg.scripts['check:external-application-shells'],
        'node tools/generator-platform/check-external-application-shells.mjs'
    );
    assert.match(
        pkg.scripts['test:external-application-shells'],
        /external-application-shell.test.mjs/
    );
    const invocation = 'bun run check:external-application-shells';
    assert.throws(() =>
        requireExternalProof(ci.replace(invocation, `echo '${invocation}'`))
    );
    assert.throws(() =>
        requireExternalProof(ci.replace(invocation, '# ' + invocation))
    );
    assert.match(ci, new RegExp(escapeRegExp(PROOF_ROOT)));
    assert.doesNotMatch(
        ci,
        new RegExp(`${escapeRegExp(PROOF_ROOT)}[^\\n]*\\*\\*`)
    );
});

function requireCanonicalExternalProof(workflow, t) {
    const steps = parse(workflow).jobs['external-application-shells'].steps;
    const setup = steps.find((step) => step.id === 'external-proof-root');
    const proof = steps.find(
        (step) =>
            typeof step.run === 'string' &&
            commandInvokes(
                step.run,
                'bun run check:external-application-shells'
            )
    );
    const upload = steps.find((step) =>
        step.uses?.startsWith('actions/upload-artifact@')
    );
    const argument = proof?.run.match(/--proof-root "([^"]+)"/)?.[1];
    const artifact = upload?.with?.path;
    assert.equal(argument, '${{ env.' + PROOF_ROOT + ' }}');
    assert.equal(artifact, argument + '/report.txt');
    assert.ok(setup?.run);
    const root = realpathSync(
        mkdtempSync(join(tmpdir(), signatureName('proof-path-')))
    );
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'physical/checkout'), { recursive: true });
    symlinkSync(join(root, 'physical'), join(root, 'alias'));
    const result = spawnSync(
        '/bin/bash',
        ['-e', '-o', 'pipefail', '-c', setup.run],
        {
            encoding: 'utf8',
            cwd: root,
            env: {
                HOME: root,
                PATH: '/usr/bin:/bin',
                GITHUB_WORKSPACE: join(root, 'alias/checkout'),
                GITHUB_ENV: join(root, 'github-env'),
            },
        }
    );
    assert.equal(result.status, 0, result.stderr);
    const lines = readFileSync(join(root, 'github-env'), 'utf8')
        .trim()
        .split('\n');
    assert.equal(lines.length, 1);
    assert.ok(lines[0].startsWith(`${PROOF_ROOT}=`));
    const path = lines[0].slice(`${PROOF_ROOT}=`.length);
    assert.ok(isAbsolute(path));
    assert.equal(path, resolve(path), 'chemin canonique requis, sans ..');
    assert.equal(dirname(path), realpathSync(join(root, 'physical')));
    assert.equal(path, join(root, 'physical', PROOF_DIRECTORY));
}

test('T17 v10 : preuve et artefact canoniques, hors checkout même via un lien', (t) => {
    const workflow = readFileSync(
        new URL('../.github/workflows/ci.yml', import.meta.url),
        'utf8'
    );
    requireCanonicalExternalProof(workflow, t);
    const root = '${{ env.' + PROOF_ROOT + ' }}';
    assert.throws(() =>
        requireCanonicalExternalProof(
            workflow.replace(
                '--proof-root "' + root + '"',
                '--proof-root "' + root + '/../proof"'
            ),
            t
        )
    );
    assert.throws(() =>
        requireCanonicalExternalProof(
            workflow.replace(
                'path: ' + root + '/report.txt',
                'path: ' + root + '/../proof/report.txt'
            ),
            t
        )
    );
    assert.throws(
        () =>
            requireCanonicalExternalProof(
                workflow.replace(
                    `%s/${PROOF_DIRECTORY}`,
                    `%s/../${PROOF_DIRECTORY}`
                ),
                t
            ),
        /canonique/
    );
});

test('Nx : attente collectée sur les deux OS, publication et suivi inaccessibles aux PR', () => {
    const base = parse(
        readFileSync(
            new URL('../.github/workflows/nx-migrations.yml', import.meta.url),
            'utf8'
        )
    );
    assert.deepEqual(nxWorkflowErrors(base), []);
    for (const mutate of [
        (w) => {
            w.jobs.publish.if = w.jobs.publish.if.replace(
                " && needs.assess.outputs.state == 'ready'",
                ''
            );
        },
        (w) => {
            w.jobs.calculate.steps.find((s) =>
                s.name?.includes('Promouvoir réellement Angular')
            ).if = undefined;
        },
        (w) => {
            w.jobs.calculate.steps.find((s) => s.id === 'collect').run =
                'git diff --binary';
        },
        (w) => {
            w.jobs.assess.env.CALCULATE_RESULT = 'success';
        },
        (w) => {
            w.jobs.assess.steps.find((s) => s.id === 'assess').run =
                'echo state=ready >> "$GITHUB_OUTPUT"';
        },
        (w) => {
            w.jobs.assess.steps.find((s) =>
                s.uses?.startsWith('actions/download-artifact@')
            ).with['run-id'] = 'other';
        },
        (w) => {
            w.jobs.assess.env.GH_TOKEN = '${{ github.token }}';
        },
        (w) => {
            w.jobs.followup.if = "github.event_name == 'pull_request'";
        },
        (w) => {
            w.jobs.followup.permissions.contents = 'write';
        },
        (w) => {
            w.jobs.followup.steps.push({
                uses: 'actions/download-artifact@v7',
            });
        },
        (w) => {
            w.jobs.followup.steps[0].run += '\nnode artifact/run.mjs';
        },
        (w) => {
            w.jobs.followup.steps[0].run = 'gh issue create --title duplicate';
        },
    ]) {
        const mutant = structuredClone(base);
        mutate(mutant);
        assert.notDeepEqual(
            nxWorkflowErrors(mutant),
            [],
            'le contre-exemple doit être refusé'
        );
    }
});

test('Nx : une montée sans migration conserve une file vide dérivée du message natif, jamais devinée', (t) => {
    const workflow = parse(
        readFileSync(
            new URL('../.github/workflows/nx-migrations.yml', import.meta.url),
            'utf8'
        )
    );
    const lines = workflow.jobs.calculate.steps
        .find((s) => s.id === 'generate')
        .run.split('\n');
    const start = lines.findIndex((l) =>
        l.startsWith('if ! test -f migrations.json;')
    );
    assert.ok(start >= 0);
    const fragment = lines.slice(start).join('\n');
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'nx-empty-plan-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'nx-result'));
    const run = () =>
        spawnSync('/bin/bash', ['-e', '-o', 'pipefail', '-c', fragment], {
            cwd: root,
            encoding: 'utf8',
            env: { ...process.env, RUNNER_TEMP: root },
        });
    writeFileSync(join(root, 'nx-result/generate.txt'), 'unknown output');
    assert.notEqual(run().status, 0);
    writeFileSync(
        join(root, 'nx-result/generate.txt'),
        'There are no migrations to run, so migrations.json has not been created.'
    );
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
        JSON.parse(
            readFileSync(join(root, 'nx-result/migrations.generated.json'))
        ),
        { migrations: [] }
    );
});

// Suites découpées par le lanceur natif (`node --test --test-shard=k/N`) :
// une tranche oubliée perdrait des fichiers de test sans aucun rouge.
test('tranches natives : famille complète admise ; tranche manquante, N différent, tranche répétée ou non lancée : refusés, nommés', () => {
    const suite = 'node --test tools/suite/*.test.mjs';
    const shard = (index, total) =>
        `node --test --test-shard=${index}/${total} tools/suite/*.test.mjs`;
    const all = () => true;
    assert.deepEqual(
        shardFamilyErrors(
            {
                'check:suite': suite,
                'check:suite:1': shard(1, 2),
                'check:suite:2': `${shard(2, 2)} && node tools/autre.mjs`,
            },
            all
        ),
        [],
        'famille complète refusée'
    );
    assert.deepEqual(
        shardFamilyErrors({ 'check:suite:1': shard(1, 2) }, all),
        [`${suite} : tranches 1 sur 2 (attendu : 1, 2, chacune une fois)`],
        'tranche manquante non vue'
    );
    assert.deepEqual(
        shardFamilyErrors(
            { 'check:suite:1': shard(1, 2), 'check:suite:2': shard(2, 3) },
            all
        ),
        [`${suite} : nombres de tranches différents (2, 3)`],
        'N différent non vu'
    );
    assert.deepEqual(
        shardFamilyErrors(
            {
                'check:suite:1': shard(1, 2),
                'check:suite:1b': shard(1, 2),
                'check:suite:2': shard(2, 2),
            },
            all
        ),
        [
            `${suite} : tranches 1, 1, 2 sur 2 (attendu : 1, 2, chacune une fois)`,
        ],
        'tranche répétée non vue'
    );
    assert.deepEqual(
        shardFamilyErrors(
            { 'check:suite:1': shard(1, 2), 'check:suite:2': shard(2, 2) },
            (script) => script !== 'check:suite:2'
        ),
        [
            `${suite} : tranche 2/2 (check:suite:2) jamais lancée par la CI ni par un hook`,
        ],
        'tranche non lancée non vue'
    );
    // Deux suites différentes sont deux familles : aucune ne complète l'autre.
    assert.equal(
        shardFamilyErrors(
            {
                'check:a:1': shard(1, 2),
                'check:b:2': shard(2, 2).replace('suite', 'autre'),
            },
            all
        ).length,
        2,
        'deux suites prises pour une famille'
    );
});

test('tranches du moteur de l’étape B : la suite cœur entière, en deux jobs de ci.yml, chaque tranche lancée', () => {
    const ci = readFileSync(
        new URL('../.github/workflows/ci.yml', import.meta.url),
        'utf8'
    );
    const { scripts } = JSON.parse(
        readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    );
    const shards = [
        'check:generator-platform:core:shard-1',
        'check:generator-platform:core:shard-2',
    ];
    // La famille des deux tranches est la commande de la suite cœur entière.
    for (const [index, script] of shards.entries())
        assert.equal(
            scripts[script],
            scripts['check:generator-platform:core'].replace(
                'node --test ',
                `node --test --test-shard=${index + 1}/2 `
            ),
            script
        );
    const jobs = Object.entries(parse(ci).jobs).filter(([, job]) =>
        (job.steps ?? []).some(
            (step) =>
                typeof step.run === 'string' &&
                shards.some((script) =>
                    commandInvokes(step.run, `bun run ${script}`)
                )
        )
    );
    // Une tranche par job : les deux tournent en parallèle, chacune sous le
    // délai de son job.
    assert.deepEqual(
        jobs.map(([id]) => id),
        ['guardrails', 'generator-core-shard-2'],
        'une tranche par job'
    );
    const commands = workflowRunCommands(ci);
    assert.deepEqual(
        shardFamilyErrors(scripts, (script) =>
            commands.some((command) =>
                commandInvokes(command, `bun run ${script}`)
            )
        ),
        [],
        'tranches du moteur incomplètes ou non lancées'
    );
    for (const script of shards)
        assert.ok(
            scripts['check:all'].includes(`bun run ${script} `),
            `check:all : ${script}`
        );
});
