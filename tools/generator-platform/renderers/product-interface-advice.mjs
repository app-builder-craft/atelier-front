import { adviceRows } from '../core/interface-advice.mjs';
import { interfaceGroups } from '../core/interface-file-types.mjs';
import { interfaceRoot } from '../core/socle-names.mjs';

function eslintAdvice(rows, angular) {
    const config = (files, parser, groups) => {
        const options = rows
            .filter((row) => groups.includes(row.group))
            .flatMap((row) => row.options);
        return `{
            files: ${JSON.stringify(files)},
            languageOptions: { parser: ${parser} },
            rules: { 'no-restricted-syntax': ['warn', ...${JSON.stringify(options)}] },
        }`;
    };
    const { AT, RT, AH } = interfaceGroups;
    const scripts = config(AT, 'ts.parser', angular ? ['T', 'AT'] : ['T']);
    const view = angular
        ? config(AH, 'angular.templateParser', ['H'])
        : config(
              RT.filter((pattern) => !AT.includes(pattern)),
              'ts.parser',
              ['T', 'H']
          );
    return `import ts from 'typescript-eslint';
        ${angular ? "import angular from 'angular-eslint';" : ''}
        export default [
            { linterOptions: { noInlineConfig:true } },
            ${scripts},
            ${view},
        ];
    `;
}

function styleAdvice(row) {
    const property =
        '/^(?:(?:margin|padding|inset)(?:-.+)?|(?:row-|column-)?gap)$/i';
    const token = String.raw`var\(--socle-spacing-[\w-]+\)`;
    // Un multiple de la grille s'écrit dans les deux ordres du produit.
    const factor = String.raw`\d+(?:\.\d+)?`;
    const unit = String.raw`(?:0|auto|${token}|calc\(\s*(?:${token}\s*\*\s*${factor}|${factor}\s*\*\s*${token})\s*\))`;
    const value = String.raw`/^\s*${unit}(?:\s+${unit}){0,3}\s*$/`;
    return `export default ${JSON.stringify({
        defaultSeverity: 'warning',
        rules: {
            [row.rule]: [{ [property]: [value] }, { message: row.message }],
        },
    })};\n`;
}

// Les moteurs natifs décident et localisent. Le rapport associe à chaque
// avertissement le motif et la proposition de la même ligne du guide.
async function report(
    {
        ESLint,
        stylelint,
        join,
        relative,
        resolve,
        lstat,
        mkdir,
        mkdtemp,
        writeFile,
    },
    { app, project, patterns, css, rows }
) {
    const cwd = process.cwd();
    const root = resolve(cwd, '../..');
    if (relative(root, cwd) !== project)
        throw new Error('INTERFACE_ADVICE_ROOT');
    const eslint = new ESLint({
        cwd,
        overrideConfigFile: resolve(cwd, 'eslint.advice.config.mjs'),
        allowInlineConfig: false,
        errorOnUnmatchedPattern: false,
    });
    const scripts = await eslint.lintFiles(patterns);
    const styles = await stylelint.lint({
        cwd,
        files: css,
        configFile: resolve(cwd, 'stylelint.advice.config.mjs'),
        ignoreDisables: true,
        allowEmptyInput: true,
        formatter: 'json',
    });
    let directory = root;
    for (const part of ['tmp', 'lint-advice', app]) {
        directory = join(directory, part);
        try {
            await mkdir(directory);
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
        if (!(await lstat(directory)).isDirectory())
            throw new Error('INTERFACE_ADVICE_DIRECTORY');
    }
    const run = await mkdtemp(join(directory, 'run-'));
    const formatter = await eslint.loadFormatter('json');
    await writeFile(join(run, 'eslint.json'), await formatter.format(scripts), {
        flag: 'wx',
    });
    await writeFile(join(run, 'stylelint.json'), styles.report, { flag: 'wx' });
    const advice = [];
    function append(file, issue, row) {
        const path = relative(root, file);
        const { line, column } = issue;
        if (
            !row ||
            !path.startsWith(project + '/src/') ||
            !Number.isInteger(line) ||
            !Number.isInteger(column)
        )
            throw new Error('INTERFACE_ADVICE_DIAGNOSTIC ' + path);
        const { id, message, motif, solution } = row;
        advice.push({
            id,
            path,
            line,
            column,
            severity: 1,
            message,
            motif,
            solution,
        });
    }
    for (const { filePath, messages } of scripts) {
        for (const issue of messages) {
            if (issue.severity !== 1 || issue.fatal)
                throw new Error('INTERFACE_ADVICE_ESLINT ' + issue.message);
            append(
                filePath,
                issue,
                rows.find(
                    (row) =>
                        row.rule === issue.ruleId &&
                        row.message === issue.message
                )
            );
        }
    }
    if (styles.errored) throw new Error('INTERFACE_ADVICE_STYLELINT');
    for (const result of styles.results) {
        if (result.parseErrors.length || result.invalidOptionWarnings.length)
            throw new Error('INTERFACE_ADVICE_STYLELINT');
        for (const issue of result.warnings) {
            if (issue.severity !== 'warning')
                throw new Error('INTERFACE_ADVICE_STYLELINT');
            append(
                result.source,
                issue,
                rows.find((row) => row.rule === issue.rule)
            );
        }
    }
    advice.sort(
        (a, b) =>
            a.path.localeCompare(b.path) ||
            a.line - b.line ||
            a.column - b.column ||
            a.id.localeCompare(b.id)
    );
    const json = JSON.stringify({ advice });
    await writeFile(join(run, 'advice.json'), json + '\n', { flag: 'wx' });
    process.stdout.write(json + '\n');
}

export function renderAdvice(profile, appName) {
    const angular = profile === 'angular-pwa';
    const rows = adviceRows(profile);
    const { AT, RT, AH, S } = interfaceGroups;
    const patterns = (angular ? [...AT, ...AH] : RT).map(
        (pattern) => 'src/' + pattern
    );
    return {
        'eslint.advice.config.mjs': eslintAdvice(rows, angular),
        'stylelint.advice.config.mjs': styleAdvice(
            rows.find((row) => row.group === 'S')
        ),
        'lint-advice.mjs': `import { ESLint } from 'eslint';
            import stylelint from 'stylelint';
            import { join, relative, resolve } from 'node:path';
            import { lstat, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
            const app=${JSON.stringify(appName)};
            const project=${JSON.stringify(interfaceRoot(appName))};
            const patterns=${JSON.stringify(patterns)};
            const css=${JSON.stringify(S)};
            const rows=${JSON.stringify(rows.map(({ id, rule, message, motif, solution }) => ({ id, rule, message, motif, solution })))};
            ${report.toString()}
            await report({ ESLint, stylelint, join, relative, resolve, lstat, mkdir, mkdtemp, writeFile }, {app, project, patterns, css, rows});
        `,
    };
}
