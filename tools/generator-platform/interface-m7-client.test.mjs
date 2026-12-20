// D3 — reprise des fixtures de publication et des frontières Nx existantes.
// §41 https://nx.dev/docs/kb/enforce-module-boundaries
// https://www.typescriptlang.org/tsconfig/paths.html
// Une résolution de type ne prouve pas le refus architectural, et inversement.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { stripVTControlCharacters } from 'node:util';

import { CLIENT_REPORT } from './core/application-client.mjs';
import {
    planExternalApplicationShell,
    publishExternalApplicationShell,
} from './core/application-workspace.mjs';
import {
    interfaceLibraryName,
    interfaceRoot,
    SOCLE_CLIENT_DIR,
    SOCLE_JOURNAL,
    socleRoot,
} from './core/socle-names.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { checkClient, clientSources } from './test-support/m7-scope.mjs';
import {
    linkDependencies,
    nativeEnv,
    nxTarget,
    run,
} from './test-support/native-product.mjs';
import { addAllOperations } from './test-support/session-client-fixture.mjs';

const groups = [
    ['consents', 'observatory-agree'],
    ['credentials', 'observatory-rotate'],
];
const read = (file) => readFile(file, 'utf8');

async function checkRendered(root, owner) {
    const socle = join(root, socleRoot(owner));
    const dir = join(socle, SOCLE_CLIENT_DIR);
    const report = JSON.parse(await read(join(dir, CLIENT_REPORT)));
    assert.equal(report.kind, 'socle-client-report');
    const modules = new Set();
    for (const [group, id] of groups) {
        const rows = report.operations.filter((row) => row.operation_id === id);
        assert.equal(rows.length, 1, owner + ' ' + id);
        const [row] = rows;
        assert.equal(row.status, 'rendered', id);
        assert.equal(typeof row.client_id, 'string');
        assert.match(row.client_id, /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/);
        assert.equal(row.module, group + '/' + row.client_id);
        modules.add(row.module);
        assert.ok((await read(join(dir, row.module + '.ts'))).trim());
        const index = await read(join(dir, group, 'index.ts'));
        assert.ok(
            index.includes("from './" + row.client_id + "'") ||
                index.includes('from "./' + row.client_id + '"'),
            index
        );
    }
    assert.equal(modules.size, groups.length);
    assert.match(
        await read(join(socle, SOCLE_JOURNAL)),
        /\bexport\s+function\s+warn\s*\(/
    );
}

async function showConfig(root, owner, probe) {
    const ui = interfaceRoot(owner);
    const { stdout, stderr } = await run(
        process.execPath,
        [
            join(root, 'node_modules/typescript/bin/tsc'),
            '--showConfig',
            '-p',
            join(ui, 'tsconfig.lib.json'),
        ],
        { cwd: root, env: nativeEnv(root) }
    );
    assert.equal(stderr.trim(), '');
    const { compilerOptions, files } = JSON.parse(stdout);
    assert.ok(
        files.some((name) => resolve(root, ui, name) === probe),
        probe
    );
    const alias = '@socle-client/' + owner + '/*';
    const { paths } = compilerOptions;
    assert.deepEqual(Object.keys(paths).sort(), [
        '@interface/*',
        alias,
        '@socle/*',
    ]);
    assert.deepEqual(
        paths[alias].map((name) => resolve(root, ui, name)),
        [join(root, socleRoot(owner), SOCLE_CLIENT_DIR, '*')]
    );
}

async function lint(root, owner, probe, kind) {
    const { code, output } = await nxTarget(
        root,
        interfaceLibraryName(owner),
        'lint',
        ['--format=json']
    );
    const lines = output
        .split(/\r?\n/)
        .filter((line) => line.trim().startsWith('[{'));
    assert.equal(lines.length, 1, output.slice(-3000));
    const reports = JSON.parse(lines[0]);
    const config = join(root, interfaceRoot(owner), 'eslint.config.mjs');
    assert.equal(
        reports.filter((row) => row.filePath === config).length,
        1,
        config
    );
    const selected = reports.filter((row) => row.filePath === probe);
    assert.equal(selected.length, 1, probe);
    const issues = reports
        .filter((row) => row.messages.length)
        .map(({ filePath, messages }) => ({ filePath, messages }));
    assert.equal(
        code,
        kind === 'own' ? 0 : 1,
        issues.length
            ? JSON.stringify({ owner, kind, probe, issues })
            : output.slice(-3000)
    );
    for (const report of reports) {
        const faulty = report.filePath === probe && kind !== 'own';
        assert.equal(report.fatalErrorCount, 0, report.filePath);
        assert.equal(report.warningCount, 0, report.filePath);
        assert.equal(
            report.errorCount,
            faulty ? 1 : 0,
            JSON.stringify(report.messages)
        );
        assert.deepEqual(report.suppressedMessages ?? [], []);
        if (!faulty) assert.deepEqual(report.messages, []);
    }
    const messages = selected[0].messages.map(
        ({ ruleId, messageId, message, severity, line, column, fatal }) => {
            assert.ok(!fatal);
            return { ruleId, messageId, message, severity, line, column };
        }
    );
    checkClient(kind, messages, owner);
}

// N'accepter qu'un diagnostic du fichier visé, sans ignorer le reste de la
// sortie. ngc peut ajouter un extrait coloré, tsc utilise --pretty false.
async function typecheck(root, owner, profile, file, barrelSource) {
    const angular = profile === 'angular-pwa';
    const compiler = angular
        ? '@angular/compiler-cli/bundles/src/bin/ngc.js'
        : 'typescript/bin/tsc';
    const result = await run(
        process.execPath,
        [
            join(root, 'node_modules', compiler),
            '-p',
            join(interfaceRoot(owner), 'tsconfig.lib.json'),
            '--noEmit',
            ...(angular ? [] : ['--pretty', 'false']),
        ],
        { cwd: root, env: nativeEnv(root), maxBuffer: 64 * 1024 * 1024 }
    ).then(
        (output) => ({ ...output, code: 0 }),
        (error) => {
            if (![1, 2].includes(error.code) || error.signal) throw error;
            return error;
        }
    );
    const text = stripVTControlCharacters(result.stdout + '\n' + result.stderr)
        .replaceAll('\r\n', '\n')
        .trim();
    if (!barrelSource) {
        assert.equal(result.code, 0, text);
        assert.equal(text, '');
        return;
    }
    assert.notEqual(result.code, 0, text);
    const [header, ...context] = text.split('\n');
    const match =
        /^(.+?)\((\d+),(\d+)\): error TS(\d+): (.+)$/.exec(header) ??
        /^(.+?):(\d+):(\d+) - error TS(\d+): (.+)$/.exec(header);
    assert.ok(match, text);
    const [, path, line, column, code, messageText] = match;
    // ngc affiche le chemin depuis le dossier du tsconfig, tsc depuis le cwd.
    const base = angular ? join(root, interfaceRoot(owner)) : root;
    assert.equal(resolve(base, path), join(root, file));
    checkClient(
        'barrel',
        [
            {
                code: Number(code),
                messageText,
                line: Number(line),
                column: Number(column),
            },
        ],
        owner
    );
    const excerpt = context.filter((row) => row.trim());
    if (excerpt.length) {
        assert.ok(angular, text);
        assert.equal(excerpt.length, 2, text);
        assert.equal(excerpt[0].trim().replace(/^1\s+/, ''), barrelSource);
        assert.equal(excerpt[1].trim(), '~~~~~~');
    }
}

async function exercise(t, root, profile, owner, foreign) {
    const file = join(interfaceRoot(owner), 'src/probe-client-d3.ts');
    const path = join(root, file);
    const write = (text) => writeFile(path, text + '\n');
    const symbol =
        profile === 'angular-pwa'
            ? 'ApplicationSession'
            : 'useApplicationSession';
    const valid = 'export { ' + symbol + " } from '@socle/" + owner + "';";
    await writeFile(path, valid + '\n', { flag: 'wx' });
    await showConfig(root, owner, path);
    const verify = async () => {
        await lint(root, owner, path, 'own');
        await typecheck(root, owner, profile, file);
    };
    for (const [group] of groups) {
        const source = clientSources(group, owner, foreign);
        await write(source.own);
        await verify();
        try {
            await write(source.other);
            await lint(root, owner, path, 'other');
        } finally {
            await write(source.own);
        }
        await verify();
        t.diagnostic(
            [profile, owner, group, 'local → étranger → local'].join(' ')
        );
    }

    const { relative, barrel } = clientSources(groups[0][0], owner, foreign);
    const publicWarn = valid.replace(symbol, 'warn');
    await write(publicWarn);
    await verify();
    try {
        await write(relative);
        await lint(root, owner, path, 'relative');
    } finally {
        await write(publicWarn);
    }
    await verify();
    await write(valid);
    await verify();
    assert.equal(valid.replace(symbol, 'client'), barrel);
    try {
        await write(barrel);
        await typecheck(root, owner, profile, file, barrel);
    } finally {
        await write(valid);
    }
    await verify();
    t.diagnostic(
        [profile, owner, 'journal privé et ancien baril, restaurés'].join(' ')
    );
}

for (const profile of ['angular-pwa', 'react-spa']) {
    test(
        'D3 — client par propriétaire et groupe ' + profile,
        {
            timeout: 1_800_000,
        },
        async (t) => {
            const domain = 'observatory';
            const product = await sessionApp(
                t,
                domain,
                (context) => addAllOperations(context, domain),
                profile
            );
            const { shell, root } = product;
            const other = { ...shell, appName: 'other' };
            assert.notEqual(shell.appName, other.appName);
            const plan = await planExternalApplicationShell(other);
            await publishExternalApplicationShell(
                { ...other, expectedPlanId: plan.plan_id },
                { run: () => undefined }
            );
            for (const owner of [shell.appName, other.appName])
                await checkRendered(root, owner);
            await linkDependencies(root);
            await exercise(t, root, profile, shell.appName, other.appName);
            await exercise(t, root, profile, other.appName, shell.appName);
        }
    );
}
