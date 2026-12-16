import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import '@angular/localize/init';
import { clearTranslations, loadTranslations } from '@angular/localize';
import ts from 'typescript';
import { build } from 'vite';
import { sessionComposition } from './test-support/session-composition-texts.mjs';
import { SOCLE_TEXTS_DIR } from './renderers/external-product-texts.mjs';
import { socleRoot } from './core/socle-names.mjs';

const id = 'socle.error.establish';
const expected = {
    fr: 'La session ne peut pas être établie.',
    en: 'The session could not be established.',
};

function sessionError(file, source) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const expressions = [];
    function visit(node) {
        if (
            ts.isPropertyAssignment(node) &&
            node.name.text === 'message' &&
            node.parent.properties.some(
                (p) =>
                    p.name?.text === 'kind' &&
                    p.initializer?.text === 'invalid-response'
            )
        )
            expressions.push(node.initializer.getText(ast));
        ts.forEachChild(node, visit);
    }
    visit(ast);
    assert.equal(expressions.length, 1, file);
    return { expression: expressions[0], ast };
}

const asModule = (source) =>
    import('data:text/javascript,' + encodeURIComponent(source));

for (const profile of ['angular-pwa', 'react-spa'])
    test(profile + ' : erreur de connexion en /fr/ et /en/', async (t) => {
        const { product, files } = await sessionComposition(t, profile);
        const path = Object.keys(files).find((name) =>
            name.endsWith('/page-composition.ts')
        );
        const { expression, ast } = sessionError(path, files[path]);
        assert.ok(expression.includes(id), expression);
        const directory = join(
            product.root,
            socleRoot(product.shell.appName),
            SOCLE_TEXTS_DIR
        );
        if (profile === 'angular-pwa') {
            t.after(clearTranslations);
            const { translations } = JSON.parse(
                await readFile(join(directory, 'messages.en.json'), 'utf8')
            );
            for (const [locale, text] of Object.entries(expected)) {
                clearTranslations();
                if (locale === 'en') loadTranslations(translations);
                const { message } = await asModule(
                    'export const message = ' + expression + '; // ' + locale
                );
                assert.equal(message, text, '/' + locale + '/');
            }
        } else {
            const dependency = ast.statements.find(
                (node) =>
                    ts.isImportDeclaration(node) &&
                    node.importClause?.namedBindings?.elements?.some(
                        (item) => item.name.text === 'm'
                    )
            );
            assert.equal(
                resolve(
                    product.root,
                    dirname(path),
                    dependency.moduleSpecifier.text
                ),
                join(directory, 'messages')
            );
            for (const [locale, text] of Object.entries(expected)) {
                // La sélection de langue et les imports de fragments passent par
                // le vrai module généré et Vite, comme dans les deux bundles.
                const [bundle] = await build({
                    root: product.root,
                    configFile: false,
                    logLevel: 'silent',
                    define: {
                        'import.meta.env.VITE_LOCALE': JSON.stringify(locale),
                    },
                    build: {
                        write: false,
                        minify: false,
                        lib: {
                            entry: join(directory, 'messages.ts'),
                            formats: ['es'],
                            fileName: 'messages',
                        },
                    },
                });
                const { m: messages, LOCALE } = await asModule(
                    bundle.output[0].code
                );
                assert.equal(LOCALE, locale);
                const { read } = await asModule(
                    'export const read = m => ' + expression
                );
                assert.equal(read(messages), text, '/' + locale + '/');
            }
        }
    });
