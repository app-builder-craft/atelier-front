import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { Linter } from 'eslint';
import ts from 'typescript';
import { layoutExternalProduct } from './renderers/external-product-layout.mjs';
import { journalLint } from './renderers/socle-journal-renderer.mjs';
import { assertJournalTrace, messages } from './journal-temoins.mjs';

function render(profile) {
    return layoutExternalProduct({
        profile,
        appName: 'app',
        pages: [],
        coque: {},
        client: {},
        seeds: {},
    }).owned;
}

// Processus séparés pour ne pas propager enableProdMode aux autres tests.
// Le mode Vite est injecté uniquement dans la sonde de trace.
function trace(profile, source, mode) {
    const production = mode === 'production';
    const setup =
        profile === 'react-spa'
            ? `import.meta.env = { DEV: ${!production} };`
            : production
              ? "import {enableProdMode} from '@angular/core'; enableProdMode();"
              : '';
    const js = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText;
    const input = `${setup}
 const calls=[];
 const messages=${JSON.stringify(messages)};
 for(const level of Object.keys(messages)) console[level]=(...args)=>calls.push([level,args]);
 ${js}
 const journal={debug,info,warn};
 for(const [level,message] of Object.entries(messages)) journal[level](message);
 process.stdout.write(JSON.stringify(calls));`;
    return JSON.parse(
        execFileSync(process.execPath, ['--input-type=module'], {
            input,
            encoding: 'utf8',
        })
    );
}
for (const profile of ['angular-pwa', 'react-spa']) {
    test(profile + ' : journal public et traces par mode', () => {
        const files = render(profile);
        const source = files['libs/app-socle/src/journal.ts'];
        assert.match(
            files['libs/app-socle/src/index.ts'],
            /export \{ debug, info, warn \} from '\.\/journal';/
        );
        assert.doesNotMatch(
            files['libs/app-interface/eslint.config.mjs'],
            /journal\.ts/
        );
        assert.ok(
            files['libs/app-socle/eslint.config.mjs'].includes(
                JSON.stringify(journalLint)
            )
        );
        for (const mode of ['development', 'production'])
            assertJournalTrace(mode, trace(profile, source, mode));
        const mutant = source.replace(
            /if \([^\n]+\) console\.warn/,
            'console.warn'
        );
        assert.notEqual(mutant, source);
        assert.throws(
            () =>
                assertJournalTrace(
                    'production',
                    trace(profile, mutant, 'production')
                ),
            /trace du journal/
        );
    });
}
test('seuls les trois niveaux du journal sont autorisés dans son module', () => {
    const linter = new Linter();
    for (const [filename, level, accepted] of [
        ['src/journal.ts', 'info', true],
        ['src/journal.ts', 'debug', true],
        ['src/journal.ts', 'warn', true],
        ['src/journal.ts', 'log', false],
        ['src/page.ts', 'debug', false],
    ]) {
        const diagnostics = linter.verify(
            `console.${level}('test')`,
            [
                {
                    files: ['**/*.ts'],
                    languageOptions: { globals: { console: 'readonly' } },
                    rules: { 'no-console': 'error' },
                },
                journalLint,
            ],
            { filename }
        );
        assert.deepEqual(
            diagnostics.map((item) => item.ruleId),
            accepted ? [] : ['no-console']
        );
    }
});

test('contrat public identique sans export depuis la coque', () => {
    const signatures = ['angular-pwa', 'react-spa'].map((profile) => {
        const files = render(profile);
        assert.doesNotMatch(files['libs/app-socle/src/coque.ts'], /journal/);
        const result = ts.transpileDeclaration(
            files['libs/app-socle/src/journal.ts'],
            {
                compilerOptions: {
                    target: ts.ScriptTarget.ES2022,
                    module: ts.ModuleKind.ESNext,
                },
            }
        );
        assert.deepEqual(
            result.diagnostics.map((item) => item.code),
            []
        );
        return result.outputText.slice(
            result.outputText.indexOf('export declare function debug')
        );
    });
    assert.equal(
        signatures[0],
        `export declare function debug(message: string): void;
export declare function info(message: string): void;
export declare function warn(message: string): void;
`
    );
    assert.equal(signatures[0], signatures[1]);
});

test('React : fusion avec le type natif de Vite, contre-épreuve TS2687', () => {
    const source = render('react-spa')['libs/app-socle/src/journal.ts'];
    const entry = 'journal.ts';
    const options = {
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        types: ['vite/client'],
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        target: ts.ScriptTarget.ES2022,
    };
    function diagnostic(content) {
        const host = ts.createCompilerHost(options);
        const get = host.getSourceFile.bind(host);
        host.getSourceFile = (path, ...args) =>
            path === entry
                ? ts.createSourceFile(entry, content, options.target, true)
                : get(path, ...args);
        const program = ts.createProgram([entry], options, host);
        const file = program.getSourceFile(entry);
        assert.ok(file);
        assert.ok(
            program
                .getSourceFiles()
                .some((item) =>
                    item.fileName.endsWith('/vite/types/importMeta.d.ts')
                )
        );
        return program.getSemanticDiagnostics(file).map((item) => item.code);
    }
    assert.deepEqual(diagnostic(source), []);
    assert.ok(
        diagnostic(
            source.replace('DEV: boolean', 'readonly DEV: boolean')
        ).includes(2687)
    );
});

// Contre-épreuve distincte : aucun alias de compatibilité pour l’ancien import.
for (const profile of ['angular-pwa', 'react-spa']) {
    test(
        profile +
            ' : namespace public, ancien import refusé et collisions détectées',
        () => {
            const files = render(profile);
            const current = "import * as journal from '@socle/app';";
            const legacy = "import { journal as c2Journal } from '@socle/app';";
            const calls = Object.entries(messages)
                .map(
                    ([level, message]) =>
                        `journal.${level}(${JSON.stringify(message)});`
                )
                .join('\n');
            const sources = new Map([
                ['index.ts', files['libs/app-socle/src/index.ts']],
                ['journal.ts', files['libs/app-socle/src/journal.ts']],
                ['public.ts', current + '\n' + calls],
                ['legacy.ts', legacy + "\nc2Journal.debug('test');"],
                ['collision.ts', current + '\nconst journal = {};'],
                [
                    'duplicate.ts',
                    files['libs/app-socle/src/index.ts'] +
                        '\nexport const debug = 1;',
                ],
            ]);
            const options = {
                noEmit: true,
                strict: true,
                skipLibCheck: true,
                types: [],
                module: ts.ModuleKind.ESNext,
                moduleResolution: ts.ModuleResolutionKind.Bundler,
                paths: { '@socle/app': ['./index.ts'] },
                target: ts.ScriptTarget.ES2022,
            };
            const host = ts.createCompilerHost(options);
            const get = host.getSourceFile.bind(host),
                exists = host.fileExists.bind(host);
            const base = host.getCurrentDirectory() + '/';
            const local = (path) =>
                path.startsWith(base) ? path.slice(base.length) : path;
            host.fileExists = (path) =>
                sources.has(local(path)) || exists(path);
            host.getSourceFile = (path, ...args) =>
                sources.has(local(path))
                    ? ts.createSourceFile(
                          path,
                          sources.get(local(path)),
                          options.target,
                          true
                      )
                    : get(path, ...args);
            const program = ts.createProgram(
                [...sources.keys()],
                options,
                host
            );
            function codes(file) {
                const entry = program.getSourceFile(file);
                assert.ok(entry);
                return program
                    .getSemanticDiagnostics(entry)
                    .map((item) => item.code);
            }
            assert.deepEqual(codes('index.ts'), []);
            assert.deepEqual(codes('public.ts'), []);
            assert.deepEqual(codes('legacy.ts'), [2305]);
            assert.ok(codes('collision.ts').includes(2440));
            assert.ok(
                codes('duplicate.ts').includes(2323) ||
                    codes('duplicate.ts').includes(2484)
            );
        }
    );
}
