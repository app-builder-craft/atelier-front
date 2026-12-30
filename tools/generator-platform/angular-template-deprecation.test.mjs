import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import angularLanguageService from '@angular/language-service';
import ts from 'typescript';

import { nativeEnv, nativeProduct } from './test-support/native-product.mjs';

const declarations = `
import { ChangeDetectionStrategy, Component, input, NgModule, output, Pipe } from '@angular/core';

/** @deprecated Use the replacement component. */
@Component({ selector: 'app-legacy', template: '', changeDetection: ChangeDetectionStrategy.OnPush })
export class LegacyComponent {
    /** @deprecated Use the replacement input. */
    readonly oldInput = input('');
    /** @deprecated Use the replacement output. */
    readonly oldOutput = output<void>();
}

/** @deprecated Use the replacement pipe. */
@Pipe({ name: 'oldPipe' })
export class LegacyPipe {
    transform(value: string): string { return value; }
}

@NgModule({ exports: [LegacyComponent, LegacyPipe], imports: [LegacyComponent, LegacyPipe] })
export class LegacyModule {}
`;

const component = `
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { LegacyModule } from './legacy';

@Component({
    selector: 'app-deprecation-probe',
    imports: [LegacyModule],
    templateUrl: './deprecation-probe.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeprecationProbe {
    readonly value = 'fixture';
    handle(): void {}
}
`;

function templateDiagnostics(root, cwd, types, html, pipeOffset) {
    const noop = () => undefined;
    const host = {
        ...ts.sys,
        getCurrentDirectory: () => root,
        watchFile: () => ({ close: noop }),
        watchDirectory: () => ({ close: noop }),
        setTimeout: noop,
        clearTimeout: noop,
        setImmediate: noop,
        clearImmediate: noop,
    };
    const service = new ts.server.ProjectService({
        host,
        logger: {
            info: noop,
            msg: noop,
            perftrc: noop,
            hasLevel: () => false,
            loggingEnabled: () => false,
        },
        cancellationToken: ts.server.nullCancellationToken,
        useSingleInferredProject: false,
        useInferredProjectPerProjectRoot: false,
    });
    service.openClientFile(types, undefined, ts.ScriptKind.TS, root);
    const project = service.findProject(join(cwd, 'tsconfig.lib.json'));
    assert.ok(project);
    try {
        const plugin = angularLanguageService({ typescript: ts }).create({
            project,
            languageService: project.getLanguageService(),
            languageServiceHost: project,
            serverHost: host,
            config: { angularOnly: true },
        });
        return {
            suggestions: plugin.getSuggestionDiagnostics(html),
            pipeDefinitions: plugin.getDefinitionAndBoundSpan(html, pipeOffset)
                ?.definitions,
        };
    } finally {
        service.closeClientFile(types);
        project.close();
    }
}

test('Angular : les dépréciations HTML sont des suggestions du service de langage', async (t) => {
    const { root } = await nativeProduct(t, 'angular-pwa');
    const ui = join(root, 'libs/app-interface');
    const types = join(ui, 'src/deprecation-probe.ts');
    const html = join(ui, 'src/deprecation-probe.html');
    const legacy = join(ui, 'src/legacy.ts');
    const element = '<app-legacy [oldInput]="value" (oldOutput)="handle()" />';
    const template = element + '\n{{ value | oldPipe }}';
    await writeFile(legacy, declarations);
    await writeFile(types, component);
    await writeFile(html, template);

    const execute = (bin, args) =>
        spawnSync(
            process.execPath,
            [join(root, 'node_modules', bin), ...args],
            {
                cwd: ui,
                env: nativeEnv(root),
                encoding: 'utf8',
                timeout: 45_000,
            }
        );
    const eslint = (...files) =>
        execute('eslint/bin/eslint.js', [
            '--max-warnings=0',
            '--format=json',
            ...files,
        ]);
    const lintReport = (result) => {
        const report = result.stdout
            .split('\n')
            .find((line) => line.startsWith('[{'));
        assert.ok(report, result.stdout + result.stderr);
        return JSON.parse(report);
    };
    const lint = eslint(types, html);
    assert.equal(
        lint.status,
        0,
        lint.error?.message ?? lint.stdout + lint.stderr
    );
    assert.deepEqual(
        lintReport(lint).map(({ filePath, messages }) => [filePath, messages]),
        [
            [html, []],
            [types, []],
        ]
    );
    const compile = () =>
        execute('@angular/compiler-cli/bundles/src/bin/ngc.js', [
            '-p',
            'tsconfig.lib.json',
            '--noEmit',
        ]);
    const ngc = compile();
    assert.equal(ngc.status, 0, ngc.error?.message ?? ngc.stdout + ngc.stderr);
    assert.equal(ngc.stdout + ngc.stderr, '');

    const { suggestions, pipeDefinitions } = templateDiagnostics(
        root,
        ui,
        types,
        html,
        template.indexOf('oldPipe')
    );
    assert.deepEqual(
        suggestions
            .filter((item) => item.reportsDeprecated)
            .map((item) => template.slice(item.start, item.start + item.length))
            .sort(),
        [element, 'oldInput', 'oldOutput']
    );
    assert.ok(
        pipeDefinitions?.some(({ fileName }) => fileName === legacy),
        'Navigation vers le tube déprécié'
    );

    const control = join(ui, 'src/deprecation-control.ts');
    await writeFile(
        control,
        "import { LegacyComponent } from './legacy';\nexport const legacy = LegacyComponent;\n"
    );
    const typed = eslint(control);
    assert.equal(
        typed.status,
        1,
        typed.error?.message ?? typed.stdout + typed.stderr
    );
    assert.deepEqual(
        lintReport(typed)[0].messages.map(({ ruleId }) => ruleId),
        ['@typescript-eslint/no-deprecated']
    );
    await writeFile(
        html,
        template.replace('[oldInput]="value"', '[oldInput]="true"')
    );
    const invalid = compile();
    assert.equal(
        invalid.status,
        1,
        invalid.error?.message ?? invalid.stdout + invalid.stderr
    );
    assert.match(
        invalid.stderr,
        /Type 'boolean' is not assignable to type 'string'/
    );
    const guide = await readFile(join(root, 'AGENTS.md'), 'utf8');
    assert.match(
        guide.replace(/\s+/g, ' '),
        /Dans les gabarits HTML, consulte les suggestions du .*Service de langage Angular.*ouvre la définition d’un tube/
    );
});
