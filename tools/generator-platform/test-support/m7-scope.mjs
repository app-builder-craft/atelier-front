import assert from 'node:assert/strict';

const client = 'Importer le module public autorisé pour ce projet.';
const css = 'Nommer chaque feuille CSS du dossier.';
const root = 'Retirer les balises style et link du fichier HTML.';
const element = 'Retirer la feuille du sous-arbre rendu.';
const font = 'Définir la police via la charte.';
const color = 'Lire le rôle dans le mode courant.';
const network = 'Retirer le transport de la page.';

export function scopeCases(profile) {
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    const rows = [];
    function add(
        file,
        good,
        bad,
        message,
        line = 1,
        ruleId = 'no-restricted-syntax'
    ) {
        rows.push({
            file: 'src/page.' + file,
            good,
            bad,
            message,
            line,
            ruleId,
        });
    }
    const own = '@socle-client/app/groupe';
    for (const form of [
        "import 'X'",
        "import('X')",
        "type T = typeof import('X')",
    ]) {
        add(
            'ts',
            form.replace('X', own),
            form.replace('X', '@socle-client/other/groupe'),
            client
        );
    }
    add('ts', "import('" + own + "')", "import('rxjs/ajax')", network);
    add(
        'ts',
        "import '" + own + "'",
        "import 'rxjs/ajax'",
        network,
        1,
        'no-restricted-imports'
    );
    if (profile === 'angular-pwa') {
        const decorate = (value) => '@Component({' + value + '}) class Page {}';
        for (const key of ['styleUrls', "'styleUrls'"]) {
            const good = decorate(key + ": ['./vue.css', './vue.page.css']");
            for (const bad of [
                "['./vue.css', './node_modules/x.css']",
                '[...liste]',
                "['../vue.css']",
            ])
                add('ts', good, decorate(key + ': ' + bad), css);
        }
        add(
            'ts',
            decorate("styleUrl: './vue.css'"),
            decorate("styleUrl: './vue..css'"),
            css
        );
        const good = '<div color="primary"></div>';
        add('html', good, '<style>p{}</style>', root, 0);
        add('html', good, good + '\n<style>p{}</style>', root);
        add('html', good, '<link rel="stylesheet" href="./vue.css">', root, 0);
        add('html', '<svg></svg>', '<svg><style></style></svg>', element);
        add(
            'html',
            '<svg><text></text></svg>',
            '<svg><text font-family="Arial"></text></svg>',
            font
        );
    } else {
        add(
            'tsx',
            'const x=<rect fill="currentColor"/>',
            'const x=<rect fill="#c00"/>',
            color
        );
        add(
            'tsx',
            'const x=<text/>',
            'const x=<text fontFamily="Arial"/>',
            font
        );
        add('tsx', 'const x=<div/>', 'const x=<style/>', element);
    }
    return rows;
}

export function checkScope(messages, row) {
    assert.equal(messages.length, 1, row.bad + JSON.stringify(messages));
    const [item] = messages;
    assert.ok(!item.fatal);
    assert.equal(item.ruleId, row.ruleId);
    assert.equal(item.severity, 2);
    assert.equal(item.line, row.line);
    if (row.ruleId === 'no-restricted-imports')
        assert.ok(item.message.endsWith(row.message));
    else assert.equal(item.message, row.message);
}

// Pour la configuration réellement calculée sur les sources et les tests.
export function checkTyped(config) {
    assert.equal(config.languageOptions.parserOptions.projectService, true);
    for (const rule of [
        '@typescript-eslint/no-deprecated',
        '@typescript-eslint/no-unused-destructure-type-properties',
        '@typescript-eslint/await-thenable',
        'no-restricted-imports',
        'no-restricted-syntax',
        '@nx/enforce-module-boundaries',
    ])
        assert.equal(config.rules[rule]?.[0], 2, rule);
    assert.ok(
        !Object.hasOwn(
            config.rules,
            '@angular-eslint/component-max-inline-declarations'
        )
    );
}

// Le banc fournit le nom d'un groupe effectivement rendu dans les deux applications.
export function clientSources(group, owner, foreign) {
    for (const name of [group, owner, foreign]) {
        assert.equal(typeof name, 'string');
        assert.match(name, /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/);
    }
    assert.notEqual(owner, foreign);
    return {
        own: "export * from '@socle-client/" + owner + '/' + group + "';",
        other: "export * from '@socle-client/" + foreign + '/' + group + "';",
        relative:
            "export { warn } from '../../" + owner + "-socle/src/journal';",
        barrel: "export { client } from '@socle/" + owner + "';",
    };
}

export function checkClient(kind, messages, owner) {
    const expected = {
        own: [],
        other: [
            {
                ruleId: 'no-restricted-syntax',
                messageId: 'restrictedSyntax',
                message: client,
                severity: 2,
                line: 1,
                column: 1,
            },
        ],
        relative: [
            {
                ruleId: '@nx/enforce-module-boundaries',
                messageId: 'noRelativeOrAbsoluteImportsAcrossLibraries',
                message:
                    'Projects cannot be imported by a relative or absolute path, and must begin with a npm scope',
                severity: 2,
                line: 1,
                column: 1,
            },
        ],
        barrel: [
            {
                code: 2305,
                messageText:
                    'Module \'"@socle/' +
                    owner +
                    "\"' has no exported member 'client'.",
                line: 1,
                column: 10,
            },
        ],
    };
    assert.ok(Object.hasOwn(expected, kind));
    assert.deepEqual(messages, expected[kind]);
}
