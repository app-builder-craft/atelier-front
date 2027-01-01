import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { parse } from 'yaml';

import { SIGNATURE_FILES } from './core/atelier-signature.mjs';
import { PRODUCT_PRE_PUSH } from './core/external-application-paths.mjs';
import { fixtureGit } from '../test-support/fixture-git.mjs';
import {
    runWorkflowStep,
    withMergeHead,
} from './test-support/product-workflow-fixture.mjs';
import {
    renderProductProtection,
    VERIFY_COMMAND,
} from './renderers/product-protection.mjs';

import { checkLocalDependencies } from './product-support/dependencies.mjs';

const workflowPath = '.github/workflows/verify.yml';
const render = () =>
    renderProductProtection({
        reviewOwner: 'fixture-reviewer',
    });

async function workspace(t) {
    const root = await mkdtemp(join(tmpdir(), 'product-protection-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const put = async (path, content, mode) => {
        const absolute = join(root, path);
        await mkdir(dirname(absolute), { recursive: true });
        await writeFile(absolute, content, { mode });
    };
    const git = (...args) => fixtureGit(root, args);
    const commit = () => {
        git('add', '-A');
        git(
            '-c',
            'user.name=Fixture',
            '-c',
            'user.email=fixture@example.invalid',
            'commit',
            '-qm',
            'test: fixture'
        );
        return git('rev-parse', 'HEAD');
    };
    const run = (command, args, options = {}) =>
        spawnSync(command, args, {
            cwd: root,
            encoding: 'utf8',
            ...options,
        });
    git('init', '-q', '-b', 'main');
    return { root, put, git, commit, run };
}

function verifyWorkflow(yaml) {
    const workflow = parse(yaml);
    assert.deepEqual(workflow.on, {
        pull_request: { branches: ['main'] },
        push: { branches: ['main'] },
    });
    assert.deepEqual(workflow.permissions, { contents: 'read' });
    assert.deepEqual(Object.keys(workflow.jobs), ['product-verify']);
    const job = workflow.jobs['product-verify'];
    assert.equal(job['runs-on'], 'ubuntu-24.04');
    assert.equal(job.container, undefined);
    assert.equal(job.name, undefined);
    for (const entry of [workflow, job, ...job.steps]) {
        assert.equal(entry.if, undefined);
        assert.equal(entry['continue-on-error'], undefined);
    }
    for (const { uses } of job.steps.filter((step) => step.uses))
        assert.match(uses, /@[a-f0-9]{40}$/);
    const [checkout, guard, ...remaining] = job.steps;
    assert.match(checkout.uses, /^actions\/checkout@/);
    assert.deepEqual(checkout.with, {
        'fetch-depth': 0,
        'persist-credentials': false,
    });
    assert.equal(guard.shell, 'bash');
    const commands = remaining.filter((step) => step.run);
    const [audit, apt] = commands.splice(1, 2);
    assert.match(audit.run, /auditDependencies\(process.cwd\(\)/);
    assert.deepEqual(audit.env, { CHECK_LIBRARY_VARIANTS: '1' });
    assert.match(apt.run, /Acquire::https::Timeout "10";/);
    assert.deepEqual(
        commands.map((step) => step.run),
        [
            "bun install --frozen-lockfile --ignore-scripts --os='*' --cpu='*' --libc='*'",
            'bunx playwright install chromium --with-deps',
            'bun run verify',
        ]
    );
    assert.deepEqual(commands.at(-1).env, { CHECK_LIBRARY_VARIANTS: '1' });
    assert.doesNotMatch(yaml, /secrets\./);
    return guard.run;
}

test('le workflow conserve le contexte requis, même face aux mutations du nom ou d’une condition', async () => {
    const files = await render();
    const yaml = files[workflowPath];
    for (const candidate of [
        yaml.replace('  product-verify:', '  produit:'),
        yaml.replace('    runs-on:', '    name: produit\n    runs-on:'),
        yaml.replace('    runs-on:', '    if: false\n    runs-on:'),
        yaml.replace('      - run: bun run verify', '      - run: true'),
        yaml.replace(
            'auditDependencies(process.cwd()',
            'console.log(process.cwd()'
        ),
        yaml.replace(
            '      - run: bun run verify',
            '      - run: bun run verify\n        if: false'
        ),
    ])
        assert.throws(() => verifyWorkflow(candidate), assert.AssertionError);
    verifyWorkflow(yaml);
    assert.equal(files['.github/CODEOWNERS'], '* @fixture-reviewer\n');
});

test('le workflow refuse le mélange écran et contrôles, accepte les changements séparés', async (t) => {
    const { root, put, git, commit } = await workspace(t);
    const pkg = (verify) =>
        put('package.json', JSON.stringify({ scripts: { verify } }));
    await pkg(VERIFY_COMMAND);
    const screen = 'libs/fixture-interface/src/écran.ts';
    await put(screen, 'export {};\n');
    const registry = SIGNATURE_FILES.workspaceManifest;
    await put(registry, '{}\n');
    const base = commit();
    const guard = verifyWorkflow((await render())[workflowPath]);
    const check = (event = 'pull_request') =>
        runWorkflowStep(root, guard, event);

    await put(screen, 'export const screen = 1;\n');
    await put(registry, '{"rewritten":true}\n');
    await put('eslint.config.mjs', 'export default [];\n');
    commit();
    const bad = withMergeHead(root, base, check);
    assert.equal(bad.status, 1, bad.stderr);
    for (const name of [screen, registry, 'eslint.config.mjs', 'deux PR'])
        assert.ok(bad.stdout.includes(name), bad.stdout);

    git('reset', '--hard', base);
    const projectConfig = 'libs/fixture-interface/eslint.config.mjs';
    await put(projectConfig, 'export default [];\n');
    await put('apps/fixture/tsconfig.app.json', '{}\n');
    await put(
        'libs/fixture-interface/stylelint.config.mjs',
        'export default {};\n'
    );
    await put(screen, 'export const screen = 2;\n');
    commit();
    const mixedProject = withMergeHead(root, base, check);
    assert.equal(mixedProject.status, 1, mixedProject.stderr);
    for (const path of [
        projectConfig,
        'apps/fixture/tsconfig.app.json',
        'libs/fixture-interface/stylelint.config.mjs',
        screen,
    ])
        assert.ok(mixedProject.stdout.includes(path), mixedProject.stdout);

    git('reset', '--hard', base);
    await put(screen, 'export const screen = 2;\n');
    await put('libs/fixture-socle/src/module.ts', 'export {};\n');
    await put('apps/fixture/' + SIGNATURE_FILES.appManifest, '{}\n');
    commit();
    assert.equal(withMergeHead(root, base, check).status, 0);

    git('reset', '--hard', base);
    await pkg('true');
    commit();
    for (const event of ['pull_request', 'push']) {
        const replaced =
            event === 'pull_request'
                ? withMergeHead(root, base, check)
                : check(event);
        assert.equal(replaced.status, 1);
        assert.match(replaced.stderr, /rétablissez la commande verify/);
    }
    await pkg(VERIFY_COMMAND);
    await put(registry, '{"updated":true}\n');
    commit();
    assert.equal(withMergeHead(root, base, check).status, 0);
    const broken = check();
    assert.equal(broken.status, 1);
    assert.match(broken.stdout, /fusion à deux parents/);

    // L’écran part de l’ancien main. Seul le nouveau main change un contrôle.
    git('reset', '--hard', base);
    git('switch', '-qc', 'ecran');
    await put(screen, 'export const screen = 3;\n');
    commit();
    git('switch', '-q', 'main');
    await put('eslint.config.mjs', 'export default [];\n');
    const advanced = commit();
    git('merge', '--quiet', '--no-ff', '-m', 'test: fusion de PR', 'ecran');
    assert.equal(git('rev-parse', 'HEAD^1'), advanced);
    assert.match(git('diff', '--name-only', base, 'HEAD'), /eslint.config.mjs/);
    const good = check();
    assert.equal(good.status, 0, good.stderr + good.stdout);
});

test('verify s’arrête à la première étape et la nomme', async (t) => {
    const { put, run } = await workspace(t);
    const files = await render();
    const verify = SIGNATURE_FILES.support + '/verify.mjs';
    for (const [path, content] of Object.entries(files))
        await put(path, content);
    await put('.nvmrc', '0.0.0\n');
    const bun = execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim();
    await put('package.json', JSON.stringify({ packageManager: 'bun@' + bun }));
    const fail = run(process.execPath, [verify]);
    assert.equal(fail.status, 1);
    assert.equal(fail.stdout, '[verify] versions\n');
    assert.match(fail.stderr, /Échec : versions/);

    await put('.nvmrc', process.versions.node + '\n');
    await put(
        SIGNATURE_FILES.support + '/scan-history.mjs',
        'process.exit(3);\n'
    );
    const secrets = run(process.execPath, [verify]);
    assert.equal(secrets.status, 3, secrets.stderr);
    assert.equal(secrets.stdout, '[verify] versions\n[verify] secrets\n');
    assert.match(secrets.stderr, /Échec : secrets/);
});

test('verify appelle chaque commande dans l’ordre et propage chaque échec', async (t) => {
    const { put, run } = await workspace(t);
    const release = await render();
    const verify = SIGNATURE_FILES.support + '/verify.mjs';
    await put(verify, release[verify]);
    await put('.nvmrc', process.versions.node + '\n');
    await put('package.json', JSON.stringify({ packageManager: 'bun@1.4.4' }));
    await put(
        'apps/demo/' + SIGNATURE_FILES.appManifest,
        '{"profile":"angular-pwa"}'
    );
    await put(
        'interception.mjs',
        `
import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
child.execFileSync = (command, args) => {
    let label;
    if (command === 'bun' && args[0] === '--version') return '1.4.4';
    else if (command === 'bun') label = args[1];
    else if (args[0].endsWith('/scan-history.mjs')) label = 'gitleaks';
    else if (args[0].endsWith('/nx.js') && args.includes('typecheck')) label = 'types Nx';
    else if (args[0].endsWith('/ngc.js') && args[2] === 'apps/demo/tsconfig.app.json') label = 'types Angular';
    else if (args[0].endsWith('/tsc') && args[2] === 'tsconfig.e2e.json') label = 'types E2E';
    else throw new Error(JSON.stringify({ command, args }));
    console.log('appel ' + label);
    if (label === process.env.REJECT_STAGE) throw Object.assign(new Error(label), { status: 19 });
};
syncBuiltinESMExports();
`
    );
    const controls = [
        ['gitleaks', 'secrets'],
        ['check:workspace', 'check:workspace'],
        ['format:check', 'format'],
        ['lint', 'lint'],
        ['types Nx', 'types application'],
        ['types Angular', 'types application'],
        ['types E2E', 'types tsconfig.e2e.json'],
        ['test', 'tests'],
        ['build', 'construction'],
        ['test:pages', 'test:pages'],
    ];
    const verifyWith = (failure) =>
        run(process.execPath, ['--import', './interception.mjs', verify], {
            env: { ...process.env, REJECT_STAGE: failure },
        });
    const calls = (result) =>
        result.stdout
            .split('\n')
            .filter((line) => line.startsWith('appel '))
            .map((line) => line.slice(6));
    const green = verifyWith('');
    assert.equal(green.status, 0, green.stderr);
    assert.deepEqual(
        calls(green),
        controls.map(([label]) => label)
    );
    for (const [index, [label, name]] of controls.entries()) {
        const red = verifyWith(label);
        assert.equal(red.status, 19, red.stderr);
        assert.ok(red.stderr.includes('Échec : ' + name), red.stderr);
        assert.deepEqual(
            calls(red),
            controls.slice(0, index + 1).map(([entry]) => entry)
        );
    }
});

test('bun run verify refuse un filtre avant de démarrer les contrôles', async (t) => {
    const { put, run } = await workspace(t);
    const files = await render();
    const verify = SIGNATURE_FILES.support + '/verify.mjs';
    await put(verify, files[verify]);
    await put(
        'package.json',
        JSON.stringify({ scripts: { verify: VERIFY_COMMAND } })
    );
    const result = run('bun', ['run', 'verify', '--grep', 'FAQ']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /SELECTION_PARTIELLE/);
    assert.doesNotMatch(result.stdout, /\[verify\]/);
});

test('le crochet et verify refusent un secret supprimé par le commit suivant', async (t) => {
    const { put, git, commit, run } = await workspace(t);
    const files = await render();
    for (const [path, content] of Object.entries(files))
        await put(path, content, 0o755);
    await put(
        'package.json',
        JSON.stringify({
            packageManager:
                'bun@' +
                execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim(),
            scripts: { verify: VERIFY_COMMAND, 'check:workspace': 'false' },
        })
    );
    await put('.nvmrc', process.versions.node + '\n');
    await put('.gitignore', 'tmp/\n');
    const verify = () => run('bun', ['run', 'verify']);
    const clean = commit();
    const good = verify();
    assert.match(good.stderr, /Échec : check:workspace/, good.stderr);

    // Identifiant fictif, assemblé uniquement dans le dépôt jetable.
    const token = ['gh', 'p_', '7a9b4e2d3c5f6a8b0d1e2f3a4c5d6e7a8b9c'].join('');
    await put('fixture.txt', 'access_token = "' + token + '"\n');
    commit();
    await put('fixture.txt', 'removed\n');
    const tip = commit();
    const push = (sha) =>
        run('./' + PRODUCT_PRE_PUSH, ['origin', 'private'], {
            input:
                'refs/heads/main ' +
                sha +
                ' refs/heads/main ' +
                '0'.repeat(40) +
                '\n',
        });
    assert.equal(push(clean).status, 0);
    const rejected = push(tip);
    assert.equal(rejected.status, 1, rejected.stderr);
    assert.match(rejected.stderr, /leaks found/i);
    assert.doesNotMatch(rejected.stderr, new RegExp(token));
    const bad = verify();
    assert.match(bad.stderr, /Échec : secrets/);
    assert.doesNotMatch(bad.stdout, /\[verify\] check:workspace/);
    git('reset', '--hard', clean);
    assert.match(verify().stderr, /Échec : check:workspace/);
});

test('la simulation explicite protège main par le job Actions et la revue indépendante', () => {
    const tool = new URL('../apply-branch-protection.mjs', import.meta.url);
    const run = (...args) =>
        spawnSync(process.execPath, [tool.pathname, ...args], {
            encoding: 'utf8',
        });
    const missing = run('--product', '--dry-run');
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /owner\/name/);
    const result = run('--product', 'fixture-laboratory/product', '--dry-run');
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /fixture-laboratory\/product/);
    const payload = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
    assert.deepEqual(payload.required_status_checks, {
        strict: true,
        checks: [{ context: 'product-verify', app_id: 15368 }],
    });
    assert.deepEqual(payload.required_pull_request_reviews, {
        dismiss_stale_reviews: true,
        require_code_owner_reviews: true,
        required_approving_review_count: 1,
        require_last_push_approval: true,
    });
    assert.equal(payload.enforce_admins, true);
    assert.equal(payload.allow_force_pushes, false);
    assert.equal(payload.allow_deletions, false);
});

test('la protection accepte un dépôt public, refuse un autre dépôt et explique l’offre requise', async (t) => {
    const { root, put } = await workspace(t);
    const tool = new URL('../apply-branch-protection.mjs', import.meta.url);
    // Faux gh : il note chaque appel et répond selon le cas joué.
    await put(
        'bin/gh',
        `#!${process.execPath}
const args = process.argv.slice(2).join(' ');
require('node:fs').appendFileSync(process.env.JOURNAL, args + '\\n');
if (args.includes('contents/')) {
    if (process.env.CAS === 'autre') process.exit(1);
    console.log('0123abc');
}
if (args.includes('PUT') && process.env.CAS === 'gratuit') {
    console.error('gh: Upgrade to GitHub Pro or make this repository public (HTTP 403)');
    process.exit(1);
}
`,
        0o755
    );
    const journal = join(root, 'appels.txt');
    const run = (CAS) =>
        spawnSync(
            process.execPath,
            [tool.pathname, '--product', 'fixture-laboratory/product'],
            {
                encoding: 'utf8',
                env: {
                    ...process.env,
                    CAS,
                    JOURNAL: journal,
                    PATH: join(root, 'bin') + ':' + process.env.PATH,
                },
            }
        );
    const other = run('autre');
    assert.notEqual(other.status, 0);
    assert.match(other.stderr, /verify\.yml illisible sur main/);
    assert.doesNotMatch(await readFile(journal, 'utf8'), /PUT/);
    const good = run('public');
    assert.equal(good.status, 0, good.stderr);
    assert.match(
        await readFile(journal, 'utf8'),
        /PUT.*branches\/main\/protection/
    );
    const free = run('gratuit');
    assert.notEqual(free.status, 0);
    assert.match(free.stderr, /offre payante \(Pro ou Team\)/);
});

test('les ajouts npm passent, avec refus de la version, de la licence ou d’un script', async (t) => {
    const { root, put } = await workspace(t);
    const integrity = 'sha512-dGVzdA==';
    const base = {
        name: 'essai',
        dependencies: { sdk: '1.0.0' },
        devDependencies: {},
    };
    const seal = {
        packages: {
            sdk: { version: '1.0.0', group: 'dependencies', integrity },
        },
        overrides: {},
        files: [
            {
                path: 'package.json',
                sha256: createHash('sha256')
                    .update(JSON.stringify(base, null, 2) + '\n')
                    .digest('hex'),
            },
        ],
    };
    const seed = async ({
        sdk = '1.0.0',
        extra = '2.0.0',
        license = 'MIT',
        scripts,
    } = {}) => {
        const pkg = { ...base, dependencies: { sdk, extra } };
        await put('package.json', JSON.stringify(pkg));
        await put(
            'bun.lock',
            JSON.stringify({
                lockfileVersion: 1,
                configVersion: 1,
                workspaces: { '': pkg },
                packages: {
                    sdk: [`sdk@${sdk}`, '', {}, integrity],
                    extra: ['extra@2.0.0', '', {}, integrity],
                },
            })
        );
        await put(
            'node_modules/sdk/package.json',
            JSON.stringify({ name: 'sdk', version: sdk, license: 'MIT' })
        );
        await put(
            'node_modules/extra/package.json',
            JSON.stringify({
                name: 'extra',
                version: '2.0.0',
                license,
                scripts,
            })
        );
    };
    await seed();
    checkLocalDependencies(root, seal);
    for (const [mutation, expected] of [
        [{ sdk: '1.0.1' }, /sdk : l’atelier exige 1.0.0/],
        [{ extra: '^2.0.0' }, /extra : version exacte/],
        [{ license: 'GPL-3.0-only' }, /extra@2.0.0 — GPL-3.0-only/],
        [
            { scripts: { postinstall: 'exit 1' } },
            /extra@2.0.0 : script d’installation postinstall/,
        ],
    ]) {
        await seed(mutation);
        assert.throws(() => checkLocalDependencies(root, seal), expected);
    }
});

test('la protection du projet réuni autorise la seule garde et relit chaque réglage', async (t) => {
    const { root, put } = await workspace(t);
    const tool = new URL('../apply-branch-protection.mjs', import.meta.url);
    // Faux GitHub : il garde ce qu'il reçoit et le rend dans sa propre forme.
    await put(
        'bin/gh',
        `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const memory = fs.existsSync(process.env.MEMOIRE) ? JSON.parse(fs.readFileSync(process.env.MEMOIRE, 'utf8')) : { appels: [] };
const route = args.find((arg) => arg.startsWith('repos/'))?.replace('repos/fixture-laboratory/product', '');
const method = args.includes('--method') ? args[args.indexOf('--method') + 1] : 'GET';
memory.appels.push(method + ' ' + route);
if (method !== 'GET') memory[route.replace(/^(.actions.policies).*/, '$1')] = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.writeFileSync(process.env.MEMOIRE, JSON.stringify(memory));
const policy = memory['/actions/policies'];
if (policy && process.env.CAS === 'garde éteinte') policy.enforcement = 'disabled';
if (policy && process.env.CAS === 'garde élargie') policy.conditions.workflow_path.include = ['~ALL'];
const answer = () => {
    if (route?.includes('contents/')) return '0123abc';
    if (route === '/actions/policies') return { policies: policy ? [{ id: 7, name: policy.name }] : [] };
    if (route === '/actions/policies/7') return { id: 7, ...policy };
    if (route === '/branches/main/protection')
        return Object.fromEntries(Object.entries(memory[route]).map(([key, value]) => [key, typeof value === 'boolean' ? { enabled: value } : value]));
    return memory[route] ?? {};
};
console.log(JSON.stringify(answer()));
`,
        0o755
    );
    const memory = join(root, 'memoire.json');
    const run = (CAS) =>
        spawnSync(
            process.execPath,
            [tool.pathname, '--projet', 'fixture-laboratory/product'],
            {
                encoding: 'utf8',
                env: {
                    ...process.env,
                    CAS,
                    MEMOIRE: memory,
                    PATH: join(root, 'bin') + ':' + process.env.PATH,
                },
            }
        );
    const first = run('normal');
    assert.equal(first.status, 0, first.stderr);
    const state = JSON.parse(await readFile(memory, 'utf8'));
    assert.deepEqual(state['/actions/policies'].conditions.workflow_path, {
        include: ['.github/workflows/garde.yml'],
        exclude: [],
    });
    assert.deepEqual(state['/actions/policies'].rules, [
        {
            type: 'restrict_action_events',
            parameters: { allowed_events: ['pull_request_target'] },
        },
    ]);
    // Relancée, la commande reprend le réglage au lieu d'en ajouter un second.
    assert.equal(run('normal').status, 0);
    const calls = JSON.parse(await readFile(memory, 'utf8')).appels;
    assert.equal(
        calls.filter((call) => call === 'POST /actions/policies').length,
        1
    );
    assert.equal(
        calls.filter((call) => call === 'PUT /actions/policies/7').length,
        1
    );
    for (const fault of ['garde éteinte', 'garde élargie']) {
        const refused = run(fault);
        assert.notEqual(refused.status, 0, fault);
        assert.match(refused.stderr, /garde des PR/, fault);
    }
});
