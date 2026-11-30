// NGINX-FRAICHEUR, suivi de l'alerte : garde du workflow (formes fautives,
// mutants) et exécution du VRAI shell du suivi avec un `gh` témoin, dont le
// rejeu des six changements d'empreinte mesurés du 2026-11-16 au 2026-11-25.
// Importé par check-workflow-privileges.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    chmodSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

import { checkNginxDigest } from './generator-platform/check-nginx-digest.mjs';
import {
    escapeRegExp,
    toolEnv,
} from './generator-platform/core/atelier-signature.mjs';
import {
    ALLOWED_JOB_WRITES,
    checkWorkflows,
} from './check-workflow-privileges.mjs';
import {
    NGINX_CLOSE_CONDITION,
    NGINX_FOLLOWUP_CONDITION,
    NGINX_FRESHNESS_WORKFLOW,
    NGINX_OPEN_CONDITION,
    nginxFollowupErrors,
} from './nginx-followup-policy.mjs';

const workflow = () =>
    parseYaml(
        readFileSync(
            new URL(
                `../.github/workflows/${NGINX_FRESHNESS_WORKFLOW}`,
                import.meta.url
            ),
            'utf8'
        )
    );

// Garde branchée comme dans la CLI : checkWorkflows y appelle le suivi nginx.
const check = (w, writes = ALLOWED_JOB_WRITES) =>
    checkWorkflows(
        [{ file: NGINX_FRESHNESS_WORKFLOW, content: stringifyYaml(w) }],
        {
            writes: {
                [NGINX_FRESHNESS_WORKFLOW]: writes[NGINX_FRESHNESS_WORKFLOW],
            },
            handovers: {},
        }
    );

test('nginx : le suivi écrit seul, seulement issues, depuis main, deux étapes aux conditions exactes', () => {
    const real = workflow();
    assert.deepEqual(check(real), []);
    assert.deepEqual(nginxFollowupErrors(real), []);
    assert.deepEqual(real.jobs.freshness.permissions, { contents: 'read' });
    assert.ok(check(real, {}).length > 0, 'écriture non listée refusée');
    assert.equal(real.jobs.followup.if, NGINX_FOLLOWUP_CONDITION);
    assert.equal(real.jobs.followup.steps[0].if, NGINX_OPEN_CONDITION);
    assert.equal(real.jobs.followup.steps[1].if, NGINX_CLOSE_CONDITION);
    const mutants = [
        (w) => (w.jobs.followup.permissions.contents = 'write'),
        (w) => (w.jobs.followup.permissions['pull-requests'] = 'write'),
        (w) => (w.jobs.followup.permissions.actions = 'write'),
        (w) => (w.jobs.followup.if = 'always()'),
        (w) => (w.jobs.followup.if = 'failure()'),
        (w) =>
            (w.jobs.followup.if =
                "github.ref == 'refs/heads/main' || always()"),
        // Fermeture sur un run non planifié, hors main, ou sans le code 0.
        (w) =>
            (w.jobs.followup.steps[1].if = NGINX_CLOSE_CONDITION.replace(
                "github.event_name == 'schedule' && ",
                ''
            )),
        (w) =>
            (w.jobs.followup.steps[1].if = NGINX_CLOSE_CONDITION.replace(
                " && needs.freshness.outputs.code == '0'",
                ''
            )),
        (w) =>
            (w.jobs.followup.steps[1].if = NGINX_CLOSE_CONDITION.replace(
                "== '0'",
                "!= '1'"
            )),
        (w) =>
            (w.jobs.followup.steps[1].if = NGINX_CLOSE_CONDITION.replace(
                " && needs.freshness.result == 'success'",
                ''
            )),
        (w) =>
            (w.jobs.followup.steps[0].if =
                "needs.freshness.outputs.code == '1'"),
        (w) => delete w.jobs.followup.steps[1].if,
        (w) => (w.jobs.freshness.permissions = { issues: 'write' }),
        (w) => (w.permissions = { issues: 'write' }),
        (w) => (w.on.pull_request = null),
        (w) => (w.jobs.followup.needs = ['autre']),
        (w) => w.jobs.followup.steps.unshift({ uses: 'actions/checkout@v7' }),
        (w) => w.jobs.followup.steps.push({ run: 'echo ok' }),
        (w) => (w.jobs.followup.steps[0].run += '\nnode tools/x.mjs'),
        (w) => (w.jobs.followup.steps[1].run += '\ngit push'),
        (w) => (w.jobs.followup.steps[1].run += '\ngh pr merge 1'),
        (w) => (w.jobs.followup.steps[1].run += '\ngh workflow run ci.yml'),
        (w) =>
            (w.jobs.followup.steps[0].run =
                w.jobs.followup.steps[0].run.replace(
                    'gh issue edit',
                    'gh issue comment'
                )),
        (w) => (w.jobs.followup.steps[0].run += '\ngh issue close 1'),
        (w) => (w.jobs.followup.steps[1].run += '\ngh issue create --title x'),
        (w) => (w.jobs.followup.steps[1].run = 'echo rien'),
        (w) =>
            (w.jobs.followup.steps[0].env.GH_TOKEN =
                '${{ secrets.GITHUB_TOKEN }}'),
        (w) => (w.jobs.followup.steps[1].env.GH_TOKEN = '${{ secrets.PAT }}'),
        // Le code d'issue doit sortir de l'étape `check`, écrit avant l'échec.
        (w) => delete w.jobs.freshness.outputs,
        (w) => (w.jobs.freshness.outputs.code = '0'),
        (w) => delete w.jobs.freshness.steps.at(-1).id,
    ];
    for (const mutate of mutants) {
        const bad = structuredClone(real);
        mutate(bad);
        assert.ok(check(bad).length > 0, mutate.toString());
    }
    // Les droits du suivi sont aussi gardés par la garde du suivi elle-même,
    // pas seulement par la liste générale des écritures.
    for (const mutate of [
        (w) => (w.jobs.followup.permissions.contents = 'write'),
        (w) => (w.jobs.followup.permissions.actions = 'write'),
        (w) => delete w.jobs.followup.permissions,
        (w) => (w.jobs.followup.permissions = { issues: 'read' }),
    ]) {
        const bad = structuredClone(real);
        mutate(bad);
        assert.ok(nginxFollowupErrors(bad).length > 0, mutate.toString());
    }
});

// --- Évaluateur témoin des conditions `if` (grammaire restreinte de ce
// workflow : == != && || always() et quatre contextes). Il ne prétend pas être
// celui de GitHub ; un contexte absent vaut la chaîne vide, comme chez GitHub.
function evaluate(expression, ctx) {
    const js = expression
        .replaceAll('always()', 'true')
        .replaceAll('github.event_name', 'ctx.event')
        .replaceAll('github.ref', 'ctx.ref')
        .replaceAll('needs.freshness.result', 'ctx.result')
        .replaceAll('needs.freshness.outputs.code', 'ctx.code')
        .replaceAll('==', '===')
        .replaceAll('!=', '!==');
    assert.doesNotMatch(js, /\b(?:needs|github|steps|secrets)\./, expression);
    return new Function('ctx', `return (${js});`)(ctx);
}

function makeBench(t) {
    const root = mkdtempSync(join(tmpdir(), 'nginx-issue-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const gh = join(root, 'gh');
    writeFileSync(
        gh,
        `#!${process.execPath}\nconst fs = require('node:fs');
const path = process.env.GH_TEST_STATE;
const state = JSON.parse(fs.readFileSync(path));
const [, , , command, number] = process.argv;
const option = (name) => process.argv[process.argv.indexOf(name) + 1];
state.calls.push(process.argv.slice(3).join(' ').slice(0, 60));
if (command === 'list') console.log(JSON.stringify(state.issues.filter((i) => option('--state') === 'all' || i.state === 'OPEN')));
else if (command === 'create') { state.created.push({ title: option('--title'), assignee: option('--assignee'), body: fs.readFileSync(option('--body-file'), 'utf8') }); state.issues.push({ number: 7 + state.issues.length, title: option('--title'), state: 'OPEN' }); }
else if (command === 'edit') { state.edited.push({ number: Number(number), body: fs.readFileSync(option('--body-file'), 'utf8') }); }
else if (command === 'reopen') { state.reopened++; state.issues.find((i) => i.number === Number(number)).state = 'OPEN'; }
else if (command === 'close') { state.closed.push(Number(number)); state.issues.find((i) => i.number === Number(number)).state = 'CLOSED'; }
else process.exit(3);
fs.writeFileSync(path, JSON.stringify(state));\n`
    );
    chmodSync(gh, 0o755);
    const statePath = join(root, 'issues.json');
    const save = (state) => writeFileSync(statePath, JSON.stringify(state));
    const load = () => JSON.parse(readFileSync(statePath, 'utf8'));
    save({
        issues: [],
        created: [],
        edited: [],
        reopened: 0,
        closed: [],
        calls: [],
    });
    const followup = workflow().jobs.followup;
    // Un passage du job `followup` : job puis chaque étape si sa condition l'ouvre.
    const run = ({
        event = 'schedule',
        ref = 'refs/heads/main',
        result = 'success',
        code = '0',
    }) => {
        const ctx = { event, ref, result, code };
        const ran = [];
        if (!evaluate(followup.if, ctx)) return { ran, status: 0 };
        for (const step of followup.steps) {
            if (step.if && !evaluate(step.if, ctx)) continue;
            const done = spawnSync(
                '/bin/bash',
                ['-e', '-o', 'pipefail', '-c', step.run],
                {
                    encoding: 'utf8',
                    env: {
                        ...process.env,
                        GITHUB_REPOSITORY: 'test/repo',
                        GITHUB_RUN_ID: '123',
                        GITHUB_RUN_ATTEMPT: '1',
                        PATH: `${root}:${process.env.PATH}`,
                        RUNNER_TEMP: root,
                        GH_TEST_STATE: statePath,
                        CODE: code,
                    },
                }
            );
            ran.push(step.name);
            if (done.status !== 0)
                return { ran, status: done.status, stderr: done.stderr };
        }
        return { ran, status: 0 };
    };
    return { run, save, load };
}

test('nginx : le vrai shell crée, actualise, rouvre, distingue 1 et 2, ferme sur un run planifié vert', (t) => {
    const { run, save, load } = makeBench(t);
    const red = { result: 'failure', code: '1' };
    assert.equal(run(red).status, 0);
    assert.equal(run(red).status, 0);
    let state = load();
    assert.equal(state.created.length, 1);
    assert.equal(state.created[0].assignee, 'ismaelkouda');
    assert.match(state.created[0].body, /actions\/runs\/123/);
    assert.match(
        state.created[0].body,
        new RegExp(escapeRegExp(toolEnv('NGINX_DIGEST_STALE')))
    );
    assert.equal(state.edited.length, 1);
    // Code 2 : même issue, corps « vérification impossible ».
    assert.equal(run({ result: 'failure', code: '2' }).status, 0);
    state = load();
    assert.equal(state.edited.length, 2);
    assert.match(
        state.edited[1].body,
        new RegExp(toolEnv('NGINX_DIGEST_UNVERIFIABLE'))
    );
    // Sortie absente (script non exécuté) : jamais « à jour ».
    assert.equal(run({ result: 'failure', code: '' }).status, 0);
    assert.match(
        load().edited[2].body,
        new RegExp(toolEnv('NGINX_DIGEST_UNVERIFIABLE'))
    );
    // Formes qui ne ferment rien : code 2, code absent, lancement manuel vert,
    // autre branche, étape sautée ou annulée.
    for (const attempt of [
        { result: 'failure', code: '2' },
        { result: 'failure', code: '' },
        { result: 'success', code: '2' },
        { result: 'success', code: '', event: 'schedule' },
        { event: 'workflow_dispatch' },
        { event: 'pull_request' },
        { ref: 'refs/heads/autre' },
        { result: 'cancelled', code: '0' },
        { result: 'skipped', code: '0' },
    ])
        run(attempt);
    state = load();
    assert.deepEqual(state.closed, [], 'aucune fermeture sur ces formes');
    assert.equal(state.issues.find((i) => i.number === 7).state, 'OPEN');
    // Run planifié vert sur main : fermeture.
    assert.equal(run({}).status, 0);
    state = load();
    assert.deepEqual(state.closed, [7]);
    assert.equal(state.issues[0].state, 'CLOSED');
    // Un écart suivant rouvre la même issue et n'en crée pas une seconde.
    assert.equal(run(red).status, 0);
    state = load();
    assert.deepEqual([state.created.length, state.reopened], [1, 1]);
    // Un doublon ne bloque plus le suivi : l'issue la plus ancienne est
    // actualisée, aucune création, et la fermeture ferme les deux.
    state.issues.push({
        number: 9,
        title: state.issues[0].title,
        state: 'OPEN',
    });
    save(state);
    assert.equal(run(red).status, 0);
    state = load();
    assert.equal(state.created.length, 1);
    assert.equal(state.edited.at(-1).number, 7);
    assert.equal(run({}).status, 0);
    state = load();
    assert.deepEqual(
        state.issues.map((i) => i.state),
        ['CLOSED', 'CLOSED']
    );
    // Une issue d'un autre titre n'est jamais touchée.
    state.issues.push({
        number: 11,
        title: 'autre sujet nginx empreinte',
        state: 'OPEN',
    });
    save(state);
    run({});
    assert.equal(load().issues.find((i) => i.number === 11).state, 'OPEN');
});

// Les six changements d'empreinte lus dans l'historique d'af (début de
// l'empreinte) : l'alerte s'ouvre à chaque écart, se ferme à la fusion.
const CHAIN = [
    '713fc2e',
    'fed7e14',
    '1bb9390',
    '0563c36',
    'fb46585',
    'b50897d',
    '7fc0fb4',
];
const full = (prefix) =>
    `sha256:${prefix}${'0'.repeat(64 - 7 - 7)}${prefix}`.slice(0, 71);

test('nginx : rejeu des six changements d’empreinte, ouverture puis fermeture à chaque fois', async (t) => {
    const { run, load } = makeBench(t);
    const dockerfileFor = (prefix) =>
        `FROM nginx:1.31-alpine@${full(prefix)}\n`;
    const registry = (prefix) => () => ({
        status: 0,
        signal: null,
        stdout: `Digest:    ${full(prefix)}\n`,
        stderr: '',
    });
    assert.match(full('7fc0fb4'), /^sha256:[a-f0-9]{64}$/);
    for (let index = 1; index < CHAIN.length; index++) {
        const [pinned, published] = [CHAIN[index - 1], CHAIN[index]];
        // Le registre publie : le contrôle planifié est rouge, code 1.
        const stale = await checkNginxDigest(
            dockerfileFor(pinned),
            registry(published),
            { cooldownDays: 0 }
        );
        assert.equal(stale.code, 1, `${pinned} -> ${published}`);
        assert.equal(
            run({ result: 'failure', code: String(stale.code) }).status,
            0
        );
        let state = load();
        assert.equal(
            state.issues.at(-1).state,
            'OPEN',
            `ouverte après ${published}`
        );
        // Encore rouge le lendemain : actualisation, pas de nouvelle issue.
        run({ result: 'failure', code: '1' });
        // Dependabot (délai 0) fusionne : le run planifié suivant est vert.
        const fresh = await checkNginxDigest(
            dockerfileFor(published),
            registry(published),
            { cooldownDays: 0 }
        );
        assert.equal(fresh.code, 0);
        assert.equal(
            run({ result: 'success', code: String(fresh.code) }).status,
            0
        );
        state = load();
        assert.equal(
            state.issues.at(-1).state,
            'CLOSED',
            `fermée après ${published}`
        );
    }
    const state = load();
    assert.equal(
        state.created.length,
        1,
        'une seule issue créée sur les six changements'
    );
    assert.equal(state.reopened, 5);
    assert.equal(state.closed.length, 6);
});
