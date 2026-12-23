import { replaceExactly, replaceSequence } from './replace-exactly.mjs';
import { sessionMessages, SOCLE_MESSAGES } from '../core/socle-messages.mjs';

const html = (text) =>
    [...text]
        .map((char) =>
            /[&<>"']/u.test(char) ? `&#${char.codePointAt(0)};` : char
        )
        .join('');
export const templateMessage = (id, description, value) => {
    // Un deux-points ou une barre de la description ferme le bloc ou le coupe.
    const note = description.replace(/[\\`$:]/g, '\\$&').replaceAll('|', '/');
    const content = value.replace(/[\\`$]/g, '\\$&');
    return '$localize`:' + note + '@@' + id + ':' + content + '`';
};

export function adaptAngularExternalTexts(files, project, texts, pages) {
    const catalog = texts.catalog;
    const language = catalog.source_locale;
    const noScript = SOCLE_MESSAGES['socle.noscript'];
    const translations = catalog.messages['socle.noscript']?.translations ?? {};
    const entries = [
        [language, noScript.source],
        ...catalog.target_locales.flatMap((locale) =>
            translations[locale] ? [[locale, translations[locale].message]] : []
        ),
    ];
    files['src/index.html'] = replaceSequence(files['src/index.html'], [
        [/<html lang="[^"]+">/, `<html lang="${language}">`],
        [
            /<noscript>.*?<\/noscript>/s,
            '<noscript>' +
                entries
                    .map(
                        ([locale, text]) =>
                            `<p lang="${locale}">${html(text)}</p>`
                    )
                    .join('') +
                '</noscript>',
        ],
    ]);
    const boot = SOCLE_MESSAGES['socle.boot.failed'];
    files['src/main.ts'] = replaceExactly(
        files['src/main.ts'],
        JSON.stringify(boot.source).replace(/^"|"$/g, "'"),
        templateMessage('socle.boot.failed', boot.description, boot.source)
    );
    if (files['public/icon.svg'])
        files['public/icon.svg'] = replaceExactly(
            files['public/icon.svg'],
            / aria-label="[^"]*"/,
            ''
        );
    const routes = files['src/app/app.routes.ts'];
    const byId = new Map(pages.map((page) => [page.id, page.title]));
    files['src/app/app.routes.ts'] = replaceExactly(
        routes,
        /loadComponent: [^\n]*?page_[a-f0-9]{16}[^\n]*/g,
        (line) => {
            const id = /page_[a-f0-9]{16}/.exec(line)[0];
            return byId.has(id)
                ? 'title: ' +
                      templateMessage(
                          id + '.route-title',
                          'Titre de la route',
                          byId.get(id)
                      ) +
                      ', ' +
                      line
                : line;
        },
        pages.length
    );
    project.i18n = { ...project.i18n, sourceLocale: language };
}

export function markAngularSessionApp(source, title, logout) {
    const entries = [
        ['Aller au contenu', 'socle.navigation.skip'],
        ['Navigation', 'socle.navigation.open'],
    ];
    for (const [text, id] of entries)
        source = replaceExactly(
            source,
            '>' + text + '</',
            ` i18n="${SOCLE_MESSAGES[id].description}@@${id}">${text}</`
        );
    return replaceSequence(source, [
        [/^import \{ SESSION_CONFIGURATION \} from .+;\n/m, ''],
        [
            'aria-label="Navigation principale"',
            'i18n-aria-label="Nom de la navigation@@socle.navigation.label" aria-label="Navigation principale"',
        ],
        [
            'readonly title = ' + JSON.stringify(title),
            'readonly title = ' +
                templateMessage('app.title', 'Nom visible du produit', title),
        ],
        [
            'readonly logoutLabel = SESSION_CONFIGURATION.logout_label',
            'readonly logoutLabel = ' +
                templateMessage('app.logout', 'Bouton de déconnexion', logout),
        ],
        ...Object.entries(sessionMessages).map(
            ([id, { description, source: text }]) => [
                JSON.stringify(text),
                templateMessage(id, description, text),
            ]
        ),
    ]);
}

export function externalAngularSeed(source) {
    const match = / {4}template: `([\s\S]*?)`,/.exec(source);
    if (!match) throw new Error('ANGULAR_PAGE_TEMPLATE_MISSING');
    return {
        'page.component.ts': replaceExactly(
            source,
            match[0],
            "    templateUrl: './page.component.html',"
        ),
        'page.component.html':
            replaceExactly(
                match[1].trim(),
                /@@page_[a-f0-9]{16}\.pending/,
                '@@socle.page.pending'
            ) + '\n',
    };
}

export function angularSocleMessage(id) {
    const { description, source } = SOCLE_MESSAGES[id];
    return templateMessage(id, description, source);
}
