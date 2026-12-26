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
        ['p{background:image-set("data:image/png,abc" 1x)}', 'DATA'],
        ['p{background:-webkit-image-set("a.png" 1x,"DATA:x" 2x)}', 'DATA'],
        ['p{background:im\\61ge-set("d\\61ta:x" 1x)}', 'DATA'],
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

test('G5 réserve le contour à la règle exacte de la charte', () => {
    const { css, literalColors } = renderThemeCss(readReferenceTheme());
    for (const declaration of [
        'outline-style:none',
        'outline:0px',
        'outline-width:0',
        'outline-color:transparent',
        'outline:solid 0',
        'out\\6cine:none',
    ]) {
        const rule = 'button{' + declaration + '}';
        assert.deepEqual(renderedColorErrors({ 'a.css': rule }), [
            'THEME_CSS_FOCUS a.css: ' + declaration,
        ]);
        assert.match(
            renderedColorErrors(
                { 'src/theme.css': css + rule },
                { 'src/theme.css': literalColors }
            ).join('\n'),
            /THEME_CSS_FOCUS/,
            declaration
        );
    }
    for (const mutated of [
        css.replace('3px solid', '0px solid'),
        css.replace(':focus-visible', 'button'),
        css.replace('main#app-main', 'button'),
        css.replace('main#app-main', ''),
        css.replace('data-socle-focus', 'data-other'),
        css.replace(
            'outline-color: var(--socle-color-inverse-primary)',
            'outline-color: transparent'
        ),
        css + css,
    ])
        assert.match(
            renderedColorErrors(
                { 'theme.css': mutated },
                { 'theme.css': literalColors }
            ).join('\n'),
            /THEME_CSS_FOCUS/
        );
});
