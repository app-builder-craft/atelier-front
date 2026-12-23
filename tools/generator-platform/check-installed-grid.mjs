import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, isAbsolute, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { readProductFile } from './core/external-application-paths.mjs';
import { canonicalizeGeneratedFiles } from './core/canonicalize-generated.mjs';
import {
    libraryProject,
    STYLELINT_CLI,
    CHECK_STYLES,
    STYLELINT_BIN,
    COMPILED_CONFIG,
} from './renderers/library-project-targets.mjs';
import { interfaceRoot } from './core/socle-names.mjs';
import { checkPrerequisites } from './core/interface-rules.mjs';
import {
    gridPage,
    steps,
    checkGridVerdict,
} from './test-support/m7-grid-cases.mjs';
import { nativeEnv, run } from './test-support/native-product.mjs';

// Observer le vrai CLI avant le nettoyage, sans conserver les sorties dans le produit.
const observe = `
    const spawn = child.spawnSync;
    child.spawnSync = function(binary, args, options) {
        if (!args?.[0]?.endsWith('/stylelint/bin/stylelint.mjs')) return spawn(binary,args,options);
        const path = args.at(-1);
        const bytes = readFileSync(path);
        const result = spawn(binary, args, options);
        if (!bytes.equals(readFileSync(path))) throw new Error('CSS changé');
        writeFileSync(process.env.OBSERVATION, JSON.stringify({
            binary, args, css:bytes.toString(), code:result.status, diagnostics:[0,2].includes(result.status)?readFileSync(args.at(-2),'utf8'):null
        })+'\\n',{flag:'a'});
        return result;
    };
    syncBuiltinESMExports();
`;

// Banc localisé de création. Les octets lus du produit ne fournissent jamais argv.
async function gridRunner(root, profile, appName) {
    assert.match(appName, /^[a-z][a-z0-9-]*$/);
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    assert.ok(isAbsolute(root));
    const projectRoot = interfaceRoot(appName);
    const cwd = join(root, projectRoot);
    const file = join(projectRoot, 'project.json');
    const rendered = libraryProject({
        profile,
        appName,
        layer: 'interface',
        root: projectRoot,
        specs: false,
        localized: true,
    });
    const canonical = await canonicalizeGeneratedFiles({ [file]: rendered });
    async function verify() {
        assert.equal(
            (await readProductFile(root, file)).toString('utf8'),
            canonical[file],
            'Projet interface modifié'
        );
    }
    await verify();
    const { targets } = JSON.parse(rendered);
    const commands = new Map();
    for (const name of [STYLELINT_CLI.target, CHECK_STYLES]) {
        const { executor, cache, options } = targets[name];
        assert.equal(executor, 'nx:run-commands');
        assert.equal(cache, false);
        assert.equal(options.cwd, '{projectRoot}');
        const [node, ...args] = options.command.split(' ');
        assert.equal(node, 'node');
        commands.set(
            name,
            args.map((arg) => (arg === '"src/**/*.css"' ? 'src/**/*.css' : arg))
        );
    }
    assert.deepEqual(targets[CHECK_STYLES].dependsOn, [STYLELINT_CLI.target]);
    assert.ok(targets.lint.dependsOn.includes(CHECK_STYLES));
    return {
        cwd,
        async invoke(name, extra = {}) {
            const argv = commands.get(name);
            assert.ok(argv);
            await verify();
            return run(process.execPath, argv, {
                cwd,
                env: { ...nativeEnv(root), ...extra },
                timeout: 60000,
            });
        },
    };
}

function sourceFailure(error, sheet) {
    assert.equal(error.code, 2);
    const output = stripVTControlCharacters(error.stderr);
    const blocks = output.trim().split(/\n\s*\n/);
    const files = blocks.filter((block) =>
        block.split('\n')[0].endsWith('.css')
    );
    assert.equal(files.length, 1);
    assert.equal(files[0].split('\n')[0], sheet);
    assert.match(files[0], /declaration-property-value-disallowed-list/);
    assert.match(files[0].replace(/\s+/g, ' '), /Laisser le contour au thème/);
    return true;
}

function gridRecord(observed, stdout, label, step, cli) {
    const lines = stdout.trimEnd().split('\n');
    assert.equal(lines.length, observed.length, 'rapport manquant');
    const pages = new Set();
    const outputs = new Set();
    let grid;
    for (const [index, record] of observed.entries()) {
        const { args, binary, code, diagnostics } = record;
        const file = args.at(-1);
        const report = args.at(-2);
        assert.equal(binary, process.execPath);
        assert.deepEqual(args, [
            cli,
            '--config=' + COMPILED_CONFIG,
            '--formatter=json',
            '--max-warnings=0',
            '--output-file',
            join(dirname(file), index + '.json'),
            join(dirname(file), index + '.css'),
        ]);
        assert.ok(!outputs.has(file) && !outputs.has(report));
        outputs.add(file);
        outputs.add(report);
        const suffix = ' CSS compilé ' + file;
        const line = lines[index];
        assert.ok(
            line.startsWith(label) && line.endsWith(suffix),
            'association page CSS'
        );
        const page = line.slice(label.length, -suffix.length);
        assert.ok(!pages.has(page), 'page dupliquée');
        pages.add(page);
        const isGrid = page === 'src/pages/grille';
        const fault = isGrid && step.alpha;
        assert.equal(code, fault ? 2 : 0, 'code de ' + page);
        assert.ok(diagnostics, 'rapport manquant');
        const reports = JSON.parse(diagnostics);
        assert.equal(reports.length, 1);
        const [entry] = reports;
        assert.equal(entry.source, file);
        assert.notEqual(entry.ignored, true);
        assert.deepEqual(entry.parseErrors ?? [], []);
        assert.deepEqual(entry.invalidOptionWarnings ?? [], []);
        assert.equal(entry.errored, fault);
        if (!fault) assert.deepEqual(entry.warnings, []);
        if (isGrid) {
            assert.ok(!fault || index === observed.length - 1);
            grid = record;
        }
    }
    assert.ok(grid, 'compilation omise');
    return grid;
}

function check(record, step) {
    assert.ok(record, 'compilation omise');
    checkGridVerdict(
        record.css,
        step,
        record.code,
        JSON.parse(record.diagnostics)[0].warnings
    );
}

// Uniquement sur une copie jetable installée. Admission attendue fournie par la recette.
export async function checkInstalledGrid({ root, profile, appName, admitted }) {
    assert.equal(typeof admitted, 'boolean');
    const { cwd, invoke } = await gridRunner(root, profile, appName);
    await checkPrerequisites(5);
    const page = join(cwd, gridPage(profile, steps[0]).file);
    const directory = dirname(page);
    await mkdir(dirname(directory), { recursive: true });
    await mkdir(directory);
    const scratch = await mkdtemp(join(tmpdir(), 'grid-'));
    try {
        const preload = join(scratch, 'observe.mjs');
        await writeFile(
            preload,
            `import child from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
if(process.argv[1]?.endsWith('/check-interface-styles.mjs')){
${observe}
}`
        );
        const cli = join(root, STYLELINT_BIN);
        const records = [];
        for (const [index, step] of steps.entries()) {
            const { body } = gridPage(profile, step);
            await writeFile(page, body);
            const sheet = join(directory, 'probe.css');
            const invalid = !admitted && step.alpha;
            await writeFile(
                sheet,
                invalid
                    ? ':focus-visible{outline:none}'
                    : '.ok{color:var(--socle-color-primary)}'
            );
            const source = invoke(STYLELINT_CLI.target);
            if (invalid) {
                await assert.rejects(source, (error) =>
                    sourceFailure(error, relative(cwd, sheet))
                );
                continue;
            }
            await source;
            const path = join(scratch, 'observation-' + index + '.json');
            const result = await invoke(CHECK_STYLES, {
                OBSERVATION: path,
                NODE_OPTIONS: '--import=' + pathToFileURL(preload).href,
            }).then(
                (value) => ({ ...value, code: 0 }),
                (error) => {
                    if (error.code !== 2) throw error;
                    return error;
                }
            );
            assert.equal(result.code, step.alpha ? 2 : 0);
            if (!admitted) {
                assert.equal(
                    result.stdout.trim(),
                    profile +
                        ' ' +
                        appName +
                        ' CSS source uniquement (sans Tailwind)'
                );
                assert.doesNotMatch(result.stdout, /CSS compilé/);
                await assert.rejects(readFile(path), { code: 'ENOENT' });
                continue;
            }
            const observed = (await readFile(path, 'utf8'))
                .trim()
                .split('\n')
                .map((line) => JSON.parse(line));
            const label = profile + ' ' + appName + ' ';
            const record = gridRecord(
                observed,
                result.stdout,
                label,
                step,
                cli
            );
            for (const entry of observed)
                for (const path of entry.args.slice(-2))
                    await assert.rejects(readFile(path), { code: 'ENOENT' });
            check(record, step);
            if (step.alpha) {
                const missing = observed.map((item) =>
                    item === record ? { ...item, diagnostics: null } : item
                );
                assert.throws(
                    () => gridRecord(missing, result.stdout, label, step, cli),
                    /rapport manquant/
                );
                const other = result.stdout.replace(
                    label + 'src/pages/grille CSS compilé ',
                    label + 'src/pages/autre-c5 CSS compilé '
                );
                assert.throws(
                    () => gridRecord(observed, other, label, step, cli),
                    /code de src\/pages\/autre-c5/
                );
            }
            records.push(record);
        }
        if (!admitted) return;
        assert.equal(new Set(records.map((r) => r.args.at(-1))).size, 3);
        assert.throws(() => check(undefined, steps[2]), /compilation omise/);
        assert.throws(
            () => check({ ...records[2], css: '' }, steps[2]),
            /CSS vide/
        );
        assert.throws(() => check(records[0], steps[2]), /largeur périmée/);
    } finally {
        await rm(directory, { recursive: true, force: true });
        await rm(scratch, { recursive: true, force: true });
    }
}
