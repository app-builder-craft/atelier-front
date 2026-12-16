import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { join } from 'node:path';

import { renderedColorErrors } from './core/css-color-guard.mjs';
import {
    MATERIAL_INVERSE_CONTAINERS,
    renderThemeMaterial,
} from './renderers/theme-material-renderer.mjs';

const source = renderThemeMaterial();
const guard = (content) =>
    renderedColorErrors({ 'src/theme/theme.material.scss': content });

test('Material compilé en expanded et compressed reprend la charte', () => {
    assert.deepEqual(guard(source), []);
    assert.match(
        renderThemeMaterial({ SURFACES: 'focus', INVERSE: 'on-error' }),
        /\.mat-mdc-snack-bar-container \{\s+--mat-focus-indicator-border-color: var\(--socle-color-on-error\)/
    );
});

test('Material refuse les couleurs finales hors charte et les changements du contrat de focus', () => {
    for (const [extra, error] of [
        ['.piege { --mat-sys-primary: #f00; }', 'THEME_CSS_LITERAL'],
        [
            'html { --mat-sys-primary: #f00 !important; }',
            'THEME_MATERIAL_IMPORTANT',
        ],
        [
            '@media (prefers-color-scheme: dark) { html { --mat-sys-primary: #f00; } }',
            'THEME_CSS_LITERAL',
        ],
        ["@import 'rouge.css';", 'THEME_CSS_IMPORT'],
    ])
        assert.ok(
            guard(source + '\n' + extra).some((message) =>
                message.includes(error)
            ),
            extra
        );
    assert.ok(
        guard(
            source.replace(
                / {4}@include mat\.strong-focus-indicators[^\n]*\n/,
                ''
            )
        ).some((error) => error.includes('THEME_MATERIAL_FOCUS html'))
    );
    assert.ok(
        guard(
            source.replace(/\s+primary: var\(--socle-color-primary\),/, '')
        ).some((error) => error.includes('THEME_MATERIAL_TOKEN primary'))
    );
});

test('la liste de conteneurs inverses est vérifiée contre les jetons de Material au verrou', async () => {
    const root = new URL(
        '../../node_modules/@angular/material/',
        import.meta.url
    );
    const entries = await readdir(root, { recursive: true });
    const inverse = new Set();
    for (const path of entries.filter((name) =>
        /(?:^|\/)_m3-[^/]+\.scss$/.test(name)
    )) {
        const text = await readFile(
            new URL(path.split('/').join('/'), root),
            'utf8'
        );
        for (const match of text.matchAll(
            /([a-z-]+)-container-color:\s*map\.get\(\$system,\s*inverse-surface\)/g
        ))
            inverse.add(match[1]);
    }
    assert.deepEqual(
        [...inverse].sort(),
        Object.keys(MATERIAL_INVERSE_CONTAINERS).sort(),
        join('node_modules', '@angular/material')
    );
});
