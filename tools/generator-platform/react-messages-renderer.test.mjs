import assert from 'node:assert/strict';
import test from 'node:test';
import { renderReactMessages } from './renderers/react-messages-renderer.mjs';
import ts from 'typescript';

test('les messages React compilent la priorité exacte et les cas ICU imbriqués', async () => {
    const source =
        '{n, plural, =1 {exact} one {singulier} other {{role, select, a {alpha} other {{n} articles}}}}';
    const catalog = {
        source_locale: 'fr',
        target_locales: ['en', 'de'],
        messages: {
            'page.title': { source, translations: { en: { message: source } } },
        },
    };
    const files = renderReactMessages(catalog);
    assert.match(files['messages.types.0.ts'], /"n": number/);
    assert.doesNotMatch(files['messages.de.0.ts'], /"page.title"/);
    const js = ts.transpileModule(files['messages.en.0.ts'], {
        compilerOptions: { module: ts.ModuleKind.ESNext },
    }).outputText;
    const { messages } = await import(
        'data:text/javascript,' + encodeURIComponent(js)
    );
    assert.equal(messages['page.title']({ n: 1, role: 'a' }), 'exact');
    assert.equal(messages['page.title']({ n: 2, role: 'a' }), 'alpha');
    assert.equal(messages['page.title']({ n: 2, role: 'b' }), '2 articles');
});
