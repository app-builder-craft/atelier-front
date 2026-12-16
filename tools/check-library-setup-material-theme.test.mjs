import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('l’empreinte M3 reçoit la feuille du vendeur et le @use de la charte', async () => {
    const recipe = JSON.parse(
        await readFile(
            new URL(
                '../conventions/libraries/angular/angular-material.setup.json',
                import.meta.url
            ),
            'utf8'
        )
    );
    const rules = Object.values(recipe).flatMap((value) =>
        Array.isArray(value) ? value : []
    );
    const rule = rules.find(({ id }) => id === 'm3-theme');
    assert.equal(rule.footprint, true);
    assert.equal(rule.assert.file, 'src/styles.scss');
    const pattern = new RegExp(rule.assert.value);
    assert.match('html { @include mat.theme(()); }', pattern);
    assert.match(
        "@use '../../../conventions/presentation/reference-theme/theme.material';",
        pattern
    );
    assert.doesNotMatch('body { margin: 0; }', pattern);
});
