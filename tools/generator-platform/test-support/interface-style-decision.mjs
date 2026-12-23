// Banc D5 à appeler sur des produits rendus et installés, jetables.
// Les noms et admissions attendus viennent du scénario qui rend les produits.
import assert from 'node:assert/strict';
import {
    lstat,
    mkdtemp,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { interfaceRoot } from '../core/socle-names.mjs';
import {
    CHECK_STYLES,
    COMPILED_CONFIG,
    libraryProject,
    STYLELINT_BIN,
    STYLELINT_CLI,
} from '../renderers/library-project-targets.mjs';
import { nativeEnv, run } from './native-product.mjs';

const adapter = '@tailwindcss/postcss';
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));

// Lire le rapport pendant que le support possède encore son répertoire.
const observer = `
import assert from 'node:assert/strict';
import child from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, extname, isAbsolute } from 'node:path';
const spawn = child.spawnSync;
child.spawnSync = (binary, args, options) => {
    if (args?.[0] !== process.env.D5_STYLELINT)
        return spawn(binary, args, options);
    const [flag, report, css] = args.slice(-3);
    assert.equal(flag, '--output-file');
    assert.ok(isAbsolute(css) && isAbsolute(report));
    assert.equal(dirname(report), dirname(css));
    assert.equal(report, css.slice(0, -extname(css).length) + '.json');
    assert.deepEqual(options.stdio, ['ignore', 'inherit', 'inherit']);
    const result = spawn(binary, args, options);
    const diagnostics = [0, 2].includes(result.status)
        ? JSON.parse(readFileSync(report, 'utf8'))
        : null;
    appendFileSync(process.env.D5_REPORTS, JSON.stringify({
        args, code: result.status, css, report, diagnostics
    }) + '\\n');
    return result;
};
syncBuiltinESMExports();
`;

async function app(root, profile, name, admitted) {
    assert.match(name, /^[a-z][a-z0-9-]*$/);
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    const manifest = await json(
        join(root, 'apps', name, SIGNATURE_FILES.libraries)
    );
    assert.equal(manifest.kind, 'app-library-manifest');
    assert.equal(manifest.schema_version, '1.0.0');
    assert.equal(manifest.platform, profile.split('-')[0]);
    assert.ok(Array.isArray(manifest.libraries));
    assert.equal(manifest.libraries.includes('tailwind'), admitted, name);
    return { root, name, profile, label: `${profile} ${name}` };
}

async function invoke(application, target, extraEnv = {}) {
    const { root, name, profile } = application;
    const relative = interfaceRoot(name);
    const cwd = join(root, relative);
    const project = await json(join(cwd, 'project.json'));
    const expected = JSON.parse(
        libraryProject({
            profile,
            appName: name,
            layer: 'interface',
            root: relative,
            specs: false,
            localized: true,
        })
    );
    assert.equal(project.name, expected.name);
    for (const key of [STYLELINT_CLI.target, CHECK_STYLES])
        assert.deepEqual(project.targets[key], expected.targets[key], key);

    const { command, cwd: projectCwd } = expected.targets[target].options;
    const [binary, ...args] = command.split(' ');
    assert.equal(binary, 'node');
    assert.equal(projectCwd, '{projectRoot}');
    if (target === STYLELINT_CLI.target) {
        assert.equal(args[1], '"src/**/*.css"');
        args[1] = 'src/**/*.css';
    }
    try {
        const result = await run(process.execPath, args, {
            cwd,
            env: { ...nativeEnv(root), ...extraEnv },
            timeout: 60000,
            maxBuffer: 8 * 1024 * 1024,
        });
        return { code: 0, ...result };
    } catch (error) {
        if (!Number.isInteger(error.code)) throw error;
        return { code: error.code, stdout: error.stdout, stderr: error.stderr };
    }
}

async function compiledReport(application, scratch, preload, kind) {
    const path = join(scratch, kind + '.ndjson');
    const result = await invoke(application, CHECK_STYLES, {
        NODE_OPTIONS: '--import=' + pathToFileURL(preload).href,
        D5_STYLELINT: join(application.root, STYLELINT_BIN),
        D5_REPORTS: path,
    });
    const records = await readFile(path, 'utf8').then(
        (content) =>
            content
                .trim()
                .split('\n')
                .map((line) => JSON.parse(line)),
        (error) => {
            if (error.code !== 'ENOENT') throw error;
            return [];
        }
    );
    return { ...result, records };
}

async function sourceReport(application) {
    const src = join(application.root, interfaceRoot(application.name), 'src');
    const probe = await mkdtemp(join(src, 'd5-decision-'));
    const css = join(probe, 'probe.css');
    const valid = '.probe { color: var(--socle-color-primary); }\n';
    try {
        await writeFile(css, valid);
        const clean = await invoke(application, STYLELINT_CLI.target);
        assert.equal(clean.code, 0, clean.stdout + clean.stderr);

        await writeFile(css, ':focus-visible { outline: none; }\n');
        const rejected = await invoke(application, STYLELINT_CLI.target);
        const report = rejected.stdout + rejected.stderr;
        assert.equal(rejected.code, 2, report);
        assert.match(report, /probe\.css/);
        assert.match(report, /declaration-property-value-disallowed-list/);

        await writeFile(css, valid);
        const restored = await invoke(application, STYLELINT_CLI.target);
        assert.equal(restored.code, 0, restored.stdout + restored.stderr);
    } finally {
        await rm(probe, { recursive: true, force: true });
    }
}

export async function checkInterfaceStyleDecision({
    root,
    profile,
    withTailwind,
    withoutTailwind,
    incompleteRoot,
    incompleteApp,
}) {
    assert.notEqual(withTailwind, withoutTailwind);
    for (const directory of [root, incompleteRoot]) {
        assert.ok(isAbsolute(directory));
        assert.equal(await realpath(directory), directory);
    }
    assert.notEqual(root, incompleteRoot);
    const enabled = await app(root, profile, withTailwind, true);
    const disabled = await app(root, profile, withoutTailwind, false);
    const incomplete = await app(incompleteRoot, profile, incompleteApp, true);

    const installed = join(root, 'node_modules');
    const realAdapter = await realpath(
        join(installed, adapter, 'package.json')
    );
    assert.ok(realAdapter.startsWith(installed + sep));

    const pkg = await json(join(incompleteRoot, 'package.json'));
    assert.ok(
        Object.hasOwn({ ...pkg.dependencies, ...pkg.devDependencies }, adapter)
    );
    await assert.rejects(
        realpath(join(incompleteRoot, 'node_modules', adapter, 'package.json')),
        { code: 'ENOENT' }
    );

    const scratch = await mkdtemp(join(tmpdir(), 'd5-decision-'));
    const preload = join(scratch, 'observe.mjs');
    try {
        await writeFile(preload, observer);
        const compiled = await compiledReport(
            enabled,
            scratch,
            preload,
            'compiled'
        );
        assert.equal(compiled.code, 0, compiled.stderr);
        assert.ok(compiled.records.length > 0, enabled.label);
        assert.doesNotMatch(compiled.stdout, /CSS source uniquement/);
        const marker = ' CSS compilé ';
        const lines = compiled.stdout
            .split('\n')
            .filter(
                (line) =>
                    line.startsWith(enabled.label + ' ') &&
                    line.includes(marker)
            );
        assert.equal(lines.length, compiled.records.length);
        assert.equal(
            new Set(compiled.records.map(({ css }) => css)).size,
            lines.length
        );
        const pages = new Set();
        for (const {
            args,
            code,
            css,
            report,
            diagnostics,
        } of compiled.records) {
            assert.ok(args.includes('--config=' + COMPILED_CONFIG));
            assert.equal(code, 0);
            assert.equal(dirname(css), dirname(report));
            assert.equal(basename(css, '.css'), basename(report, '.json'));
            const matches = lines.filter((line) => line.endsWith(marker + css));
            assert.equal(matches.length, 1);
            const page = matches[0].slice(
                enabled.label.length + 1,
                -(marker.length + css.length)
            );
            assert.match(page, /^src(?:\/pages\/[a-zA-Z0-9_.-]+)?$/);
            assert.ok(!pages.has(page), page);
            pages.add(page);
            assert.equal(diagnostics.length, 1);
            const [message] = diagnostics;
            assert.equal(message.source, css);
            assert.notEqual(message.ignored, true);
            assert.deepEqual(message.parseErrors ?? [], []);
            assert.deepEqual(message.invalidOptionWarnings ?? [], []);
            assert.equal(message.errored, false);
            assert.deepEqual(message.warnings, []);
            await assert.rejects(lstat(css), { code: 'ENOENT' });
            await assert.rejects(lstat(report), { code: 'ENOENT' });
        }
        assert.ok(pages.has('src'));

        await sourceReport(disabled);
        const source = await compiledReport(
            disabled,
            scratch,
            preload,
            'source'
        );
        assert.equal(source.code, 0, source.stderr);
        assert.equal(
            source.stdout.trim(),
            disabled.label + ' CSS source uniquement (sans Tailwind)'
        );
        assert.deepEqual(source.records, []);

        const failure = await compiledReport(
            incomplete,
            scratch,
            preload,
            'incomplete'
        );
        assert.notEqual(failure.code, 0, incomplete.label);
        assert.match(failure.stderr, /ENOENT/);
        assert.ok(
            failure.stderr.includes(
                join(incompleteRoot, 'node_modules', adapter, 'package.json')
            )
        );
        assert.doesNotMatch(
            failure.stdout,
            /CSS source uniquement|CSS compilé/
        );
        assert.deepEqual(failure.records, []);
    } finally {
        await rm(scratch, { recursive: true, force: true });
    }
}
