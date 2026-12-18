import {
    SOCLE_TEXTS_DIR,
    DOCUMENT_TITLE_ID,
    DOCUMENT_TITLE_DATA,
} from '../core/socle-names.mjs';
import { renderReactMessages } from './react-messages-renderer.mjs';
import { sha256 } from '../core/generation-manifest.mjs';
import { parseIcuMessage } from '../core/icu-message.mjs';

const json = (value) => JSON.stringify(value, null, 2) + '\n';

function angularMessage(tree) {
    return tree
        .map((node) => {
            if (node.type === 'text') return node.value;
            if (node.type === 'argument') return '{\u0024' + node.name + '}';
            return (
                '{' +
                node.name +
                ', ' +
                node.type +
                ', ' +
                node.cases
                    .map(
                        ({ selector, body }) =>
                            selector + ' {' + angularMessage(body) + '}'
                    )
                    .join(' ') +
                '}'
            );
        })
        .join('');
}

export function externalProductTexts(profile, texts) {
    if (!texts) return {};
    const { catalog } = texts;
    const entries = Object.entries(catalog.messages).sort(([a], [b]) =>
        a.localeCompare(b, 'en')
    );
    const files = {
        [SOCLE_TEXTS_DIR + '/texts.state.json']: json(
            Object.fromEntries(
                entries.map(([id, { source, translations }]) => [
                    id,
                    {
                        source: sha256(source),
                        translations: Object.fromEntries(
                            Object.entries(translations).map(
                                ([locale, { message, based_on }]) => [
                                    locale,
                                    {
                                        message: sha256(message),
                                        based_on: sha256(based_on),
                                    },
                                ]
                            )
                        ),
                    },
                ])
            )
        ),
    };
    const title = catalog.messages[DOCUMENT_TITLE_ID];
    if (title)
        files[SOCLE_TEXTS_DIR + '/' + DOCUMENT_TITLE_DATA] = json({
            [catalog.source_locale]: title.source,
            ...Object.fromEntries(
                catalog.target_locales.map((locale) => [
                    locale,
                    title.translations[locale].message,
                ])
            ),
        });
    if (profile === 'angular-pwa')
        for (const locale of catalog.target_locales) {
            files[`${SOCLE_TEXTS_DIR}/messages.${locale}.json`] = json({
                locale,
                translations: Object.fromEntries(
                    entries.flatMap(([id, { translations }]) =>
                        translations[locale]
                            ? [
                                  [
                                      id,
                                      angularMessage(
                                          parseIcuMessage(
                                              translations[locale].message
                                          )
                                      ),
                                  ],
                              ]
                            : []
                    )
                ),
            });
        }
    if (profile === 'react-spa')
        for (const [path, content] of Object.entries(
            renderReactMessages(catalog)
        ))
            files[SOCLE_TEXTS_DIR + '/' + path] = content;
    return files;
}

export const angularExtractionTarget = (appName) => ({
    executor: '@angular/build:extract-i18n',
    options: {
        buildTarget: appName + ':build',
        format: 'arb',
        outputPath: 'tmp/messages/' + appName,
        i18nDuplicateTranslation: 'error',
    },
});
