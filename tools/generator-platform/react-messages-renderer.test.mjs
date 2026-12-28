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

test('les décodeurs React peuvent importer les messages hors de Vite', async () => {
    const files = renderReactMessages({
        source_locale: 'fr',
        target_locales: ['en'],
        messages: {},
    });
    const url = (source) =>
        'data:text/javascript,' +
        encodeURIComponent(
            ts.transpileModule(source, {
                compilerOptions: { module: ts.ModuleKind.ESNext },
            }).outputText
        );
    const source = files['messages.ts']
        .replace(
            "'./messages.fr'",
            JSON.stringify(url("export const messages = { label: 'objet' };"))
        )
        .replace(
            "'./messages.en'",
            JSON.stringify(url("export const messages = { label: 'item' };"))
        );
    const native = await import(url(source));
    assert.equal(native.LOCALE, 'fr');
    assert.equal(native.m.label, 'objet');
    const localized = await import(
        url("import.meta.env = { VITE_LOCALE: 'en' };\n" + source)
    );
    assert.equal(localized.LOCALE, 'en');
    assert.equal(localized.m.label, 'item');
});
