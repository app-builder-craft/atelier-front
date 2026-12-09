import assert from 'node:assert/strict';
import test from 'node:test';
import { renderedColorErrors } from './core/css-color-guard.mjs';
import { readReferenceTheme } from './core/application-theme.mjs';
import { renderThemeCss } from './renderers/theme-css-renderer.mjs';

test('G5 ferme les couleurs, imports, données et contours supprimés', () => {
    for (const [body, error] of [
        ['p{color:Canvas}', 'LITERAL'],
        ['p{color:white}', 'LITERAL'],
        ['p{color:ButtonShadow}', 'LITERAL'],
        ['p{color:-webkit-focus-ring-color}', 'LITERAL'],
        ['p{color:var(--socle-color-primary,#ff0000)}', 'LITERAL'],
        ['p{color:color-mix(in srgb,#ff0000,transparent)}', 'LITERAL'],
        ['p{color:light-dark(#ff0000,#00ff00)}', 'LITERAL'],
        ['p{background:url("data:image/svg+xml,%23ff0000")}', 'DATA'],
        ["@import 'rouge.css';", 'IMPORT'],
        ['@import url(rouge.css);', 'IMPORT'],
        ['p:focus-visible{outline:none}', 'FOCUS'],
        ['p:focus{outline:0}', 'FOCUS'],
        ['p{color:\\77 hite}', 'LITERAL'],
    ])
        assert.match(
            renderedColorErrors({ 'out.css': body }).join('\n'),
            new RegExp('THEME_CSS_' + error),
            body
        );
    const css = 'p{color:#f0f0f0}';
    assert.deepEqual(
        renderedColorErrors({ 'out.css': css }, { 'out.css': ['#f0f0f0'] }),
        []
    );
    assert.match(
        renderedColorErrors(
            { 'out.css': css },
            { 'out.css': ['#f0f0f1'] }
        ).join('\n'),
        /THEME_CSS_LITERAL/
    );
    assert.match(
        renderedColorErrors(
            { 'out.css': css },
            { 'out.css': ['#f0f0f0', '#111111'] }
        ).join('\n'),
        /THEME_CSS_UNUSED_LITERAL/
    );
    assert.match(
        renderedColorErrors({}, { 'out.css': ['#f0f0f0'] }).join('\n'),
        /THEME_CSS_DECLARATION_PATH/
    );
});

test('G5 analyse les styles littéraux des composants Angular', () => {
    for (const style of ["['p{color:#ccc}']", "'p{color:#ccc}'"]) {
        const files = { 'a.ts': `@Component({styles: ${style}}) class A {}` };
        assert.match(
            renderedColorErrors(files).join('\n'),
            /THEME_CSS_LITERAL a.ts.*#ccc/
        );
    }
    assert.match(
        renderedColorErrors({
            'a.ts': '@Component({styles: code}) class A {}',
        }).join('\n'),
        /THEME_CSS_COMPONENT/
    );
    assert.match(
        renderedColorErrors({
            'a.scss': 'p{color:$unsafe; & > .a{color:red}}',
        }).join('\n'),
        /THEME_CSS_/
    );
});

test('G5 admet les seules couleurs calculées du modèle rendu', () => {
    const { css, literalColors } = renderThemeCss(readReferenceTheme());
    assert.deepEqual(
        renderedColorErrors(
            { 'theme.css': css },
            { 'theme.css': literalColors }
        ),
        []
    );
    assert.match(
        renderedColorErrors(
            { 'theme.css': css + '\np{color:#abcdef}' },
            { 'theme.css': literalColors }
        ).join('\n'),
        /THEME_CSS_LITERAL/
    );
});
