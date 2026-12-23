import { importSyntaxRules } from './renderers/client-bundle-config.mjs';
import { scopeCases, checkScope } from './test-support/m7-scope.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Linter } from 'eslint';
import ts from 'typescript-eslint';
import angular from 'angular-eslint';
import globals from 'globals';
import { codeRules } from './core/interface-code.mjs';
import { codeCases, checkCode } from './test-support/m7-code-cases.mjs';
import { projectEslint } from './renderers/product-interface-eslint.mjs';

function inspect(profile, file, source) {
    const { rules, html, code, jsx, patterns, paths } = codeRules(profile);
    const template = file.endsWith('.html');
    const linter = new Linter();
    const syntax = template
        ? html
        : [
              ...importSyntaxRules('interface', 'app'),
              ...code,
              ...(file.endsWith('.tsx') ? jsx : []),
          ];
    return linter.verify(
        source,
        {
            files: ['**/*.{html,ts,tsx}'],
            languageOptions: {
                parser: template ? angular.templateParser : ts.parser,
                globals: globals.browser,
                parserOptions: { ecmaFeatures: { jsx: true } },
            },
            rules: {
                'no-restricted-syntax': ['error', ...syntax],
                ...(!template
                    ? {
                          'no-restricted-imports': [
                              'error',
                              { paths, patterns },
                          ],
                          'no-restricted-globals':
                              rules['no-restricted-globals'],
                          'no-restricted-properties':
                              rules['no-restricted-properties'],
                      }
                    : {}),
            },
        },
        { filename: file }
    );
}
for (const profile of ['angular-pwa', 'react-spa']) {
    test(profile + ' : témoins indépendants M7', () => {
        for (const { good, bad, file, expected } of codeCases(profile)) {
            assert.deepEqual(inspect(profile, file, good), []);
            const messages = inspect(profile, file, bad);
            const report = {
                filePath: file,
                messages,
                errorCount: messages.filter((item) => item.severity === 2)
                    .length,
                warningCount: messages.filter((item) => item.severity === 1)
                    .length,
                fatalErrorCount: messages.filter((item) => item.fatal).length,
            };
            checkCode(messages.length ? 1 : 0, [report], file, expected);
        }
    });
    test(profile + ' : navigation, globals et voisins de même nom', () => {
        for (const source of [
            'location.href',
            'location.pathname',
            'this.location.back()',
            'function f(parent){return parent}',
            'let w: Window | null',
            'const a = document.location.href',
            'document.location.toString()',
        ])
            assert.deepEqual(inspect(profile, 'src/a.ts', source), [], source);
        for (const source of [
            'open("/")',
            'history.back()',
            'navigation.navigate("/")',
            'location.href="/"',
            'location="/"',
            'document.location="/"',
            'location.assign("/")',
            'location.replace("/")',
            'window.location.href="/"',
            'window.top.fetch("/")',
            'declare const window: unknown',
            "import('rxjs/ajax')",
            "import {ajax} from 'rxjs/ajax'",
        ]) {
            const diagnostics = inspect(profile, 'src/a.ts', source);
            assert.ok(
                diagnostics.length &&
                    diagnostics.every(
                        (item) => item.ruleId && item.severity === 2
                    ),
                source
            );
        }
    });
    test(profile + ' : raccord des règles dans la configuration', () => {
        const source = projectEslint({
            profile,
            appName: 'app',
            root: 'libs/app-interface',
            layer: 'interface',
        });
        for (const fragment of [
            '...INTERFACE_RESTRICTED_SYNTAX',
            'SOCLE_COQUE_RESTRICTION.patterns',
            'globals.browser',
            'recommendedTypeChecked',
            'projectService:true',
            'INTERFACE_CODE',
            profile === 'react-spa'
                ? '...TEXT_RULES.react'
                : '...TEXT_RULES.angularInterface',
        ])
            assert.ok(source.includes(fragment), fragment);
    });
}
test('accès médiés et gabarits séparés', () => {
    for (const [profile, file, source] of [
        ['angular-pwa', 'src/test.html', '<style>body{}</style>'],
        ['angular-pwa', 'src/test.html', '<svg><style>body{}</style></svg>'],
        [
            'angular-pwa',
            'src/test.html',
            '<img ngSrc="https://example.test/p">',
        ],
        ['angular-pwa', 'src/test.html', '<a href="/api/data"></a>'],
        [
            'angular-pwa',
            'src/test.ts',
            "import {XhrFactory} from '@angular/common'",
        ],
        [
            'angular-pwa',
            'src/test.ts',
            '@Component({host:{...events}}) class Demo{}',
        ],
        [
            'react-spa',
            'src/test.tsx',
            'const x=<img src="https://example.test/p"/>',
        ],
        ['react-spa', 'src/test.tsx', 'const x=<a href="/api/data"/>'],
        ['react-spa', 'src/test.tsx', 'const x=<div style={{opacity:1}}/>'],
    ]) {
        const diagnostics = inspect(profile, file, source);
        assert.ok(
            diagnostics.length &&
                diagnostics.every((item) => item.ruleId && item.severity === 2),
            source + JSON.stringify(diagnostics)
        );
    }
});
test('Angular : styleUrls et styleUrl exigent des feuilles voisines', () => {
    const styles = (metadata) =>
        inspect(
            'angular-pwa',
            'src/a.ts',
            `@Component({${metadata}}) class Demo {}`
        );
    for (const key of ['styleUrls', "'styleUrls'"]) {
        assert.deepEqual(styles(key + ": ['./vue.css','./vue.large.css']"), []);
        for (const value of [
            "['../vue.css']",
            "['./vue.css','./dist/x.css']",
            "['./node_modules/x.css']",
            '[...liste]',
            'liste',
            '[nom]',
            "['./.vue.css']",
        ]) {
            assert.deepEqual(
                styles(key + ': ' + value).map((item) => item.ruleId),
                ['no-restricted-syntax'],
                value
            );
        }
    }
    assert.deepEqual(styles("styleUrl:'./vue.css'"), []);
    assert.equal(
        styles("styleUrl:'./a..b.css'")[0].ruleId,
        'no-restricted-syntax'
    );
});
test('Angular : feuille retirée par le compilateur et élément voisin', () => {
    for (const source of [
        '<style>p{}</style>',
        '<link rel="stylesheet" href="vue.css">',
    ]) {
        const messages = inspect('angular-pwa', 'src/a.html', source);
        assert.ok(
            messages.some(
                (item) =>
                    item.ruleId === 'no-restricted-syntax' &&
                    item.line === 0 &&
                    item.column === 1 &&
                    item.message ===
                        'Retirer les balises style et link du fichier HTML.'
            ),
            JSON.stringify(messages)
        );
    }
    assert.deepEqual(
        inspect('angular-pwa', 'src/a.html', '<p>{{ texte }}</p>'),
        []
    );
});

for (const profile of ['angular-pwa', 'react-spa']) {
    for (const row of scopeCases(profile)) {
        test(profile + ' C3 ' + row.bad, () => {
            assert.deepEqual(inspect(profile, row.file, row.good), []);
            checkScope(inspect(profile, row.file, row.bad), row);
        });
    }
}

test('D12 — constantes communes aux coques et à la bibliothèque', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = (name) =>
        readFile(
            new URL('./renderers/' + name + '.mjs', import.meta.url),
            'utf8'
        );
    const library = await source('external-product-layout');
    for (const [renderer, names] of [
        ['angular-pwa-shell-renderer', ['angularCompiler', 'angularTemplates']],
        ['react-spa-shell-renderer', ['reactCompiler']],
    ]) {
        for (const text of [library, await source(renderer)]) {
            const shared = text.match(
                /import\s*\{([^}]*)\}\s*from\s*['"]\.\.\/core\/interface-compiler-options\.mjs['"]/
            );
            assert.ok(shared, renderer);
            for (const name of names) {
                assert.ok(
                    shared[1]
                        .split(',')
                        .map((item) => item.trim())
                        .includes(name),
                    name
                );
                assert.ok(text.includes('...' + name), name);
            }
        }
    }
});
test('Angular distingue le nom SVG interne de la syntaxe source', () => {
    const { ast } = angular.templateParser.parseForESLint(
        '<svg><style></style></svg>',
        { filePath: 'a.html' }
    );
    assert.equal(ast.templateNodes[0].children[0].name, ':svg:style');
    const messages = inspect(
        'angular-pwa',
        'src/a.html',
        '<:svg:style></:svg:style>'
    );
    assert.ok(messages.some((m) => m.fatal && m.ruleId === null));
});
test('Angular — présentation SVG et attributs hérités', () => {
    const view = (source) => inspect('angular-pwa', 'src/page.html', source);
    for (const source of [
        '<svg><rect fill="currentColor" stroke="none"/></svg>',
        '<svg><rect [attr.fill]="role"/></svg>',
        '<app-card text="Orange" color="primary"></app-card>',
        '<svg><rect fill="transparent"/></svg>',
    ]) {
        assert.deepEqual(view(source), [], source);
    }
    for (const [source, message] of [
        [
            '<svg><rect fill="#c00"/></svg>',
            'Relier le dessin au rôle de données approuvé.',
        ],
        [
            '<svg><rect [attr.fill]="\'#c00\'"/></svg>',
            'Relier le dessin au rôle de données approuvé.',
        ],
        [
            '<svg><stop stop-color="red"/></svg>',
            'Relier le dessin au rôle de données approuvé.',
        ],
        [
            '<svg filter="drop-shadow(0 0 2px)"></svg>',
            'Choisir une élévation publiée.',
        ],
        [
            '<svg><filter><feDropShadow dx="1"/></filter></svg>',
            'Choisir une élévation publiée.',
        ],
        [
            '<svg><text [attr.font-weight]="weight"></text></svg>',
            'Définir la police via la charte.',
        ],
        [
            '<table><tr><td bgcolor="red"></td></tr></table>',
            'Remplacer la présentation historique par une classe.',
        ],
        [
            '<font face="Arial"></font>',
            'Remplacer la présentation historique par une classe.',
        ],
    ])
        checkScope(view(source), {
            bad: source,
            message,
            line: 1,
            ruleId: 'no-restricted-syntax',
        });
});
test('Littéraux de palette et exclusions techniques', () => {
    for (const profile of ['angular-pwa', 'react-spa']) {
        const read = (source) => inspect(profile, 'src/page.ts', source);
        for (const source of [
            "type T='red'",
            "const x={'red':1}",
            "const x=a==='red'",
            'const x=a===`red`',
            'const x=themeColor(role)',
            "const x='transparent'",
            "const x='currentColor'",
            // Un nom de couleur n'en est une qu'à une place qui en reçoit une.
            "const x='Red'",
            "const x=['menu','orange']",
            "const x={value:'mark',filter:'field',listStyle:'window'}",
            "const x={color:()=>{return lire('menu')}}",
        ])
            assert.deepEqual(read(source), [], source);
        for (const bad of [
            "const x={fill:'CanvasText'}",
            "const x={'background-color':'Red'}",
            'const x={borderTop:a?`navy`:b}',
            "const x={color:()=>'Red'}",
            "const couleurs=['Red']",
            "const [color]=etat('Red')",
            "class A{couleur=signal('Red')}",
            "x.strokeStyle='Red'",
            "x['color']='Red'",
            "color='Red'",
            "function f(color='Red'){}",
            "x.addColorStop(0,'Red')",
            "setColor('Red')",
            'const x=`#ffeeaa`',
            "const x='oklch(70% 0.2 45)'",
            'const x=`rgb(${r} 0 0)`',
        ])
            checkScope(read(bad), {
                bad,
                message: 'Lire le rôle dans le mode courant.',
                line: 1,
                ruleId: 'no-restricted-syntax',
            });
    }
    for (const source of [
        'const x=<svg><rect fill="currentColor" stroke="none"/></svg>',
        'const x=<Button color="primary"/>',
        'const x=<rect fill={themeColor(role)}/>',
    ])
        assert.deepEqual(
            inspect('react-spa', 'src/page.tsx', source),
            [],
            source
        );
});
