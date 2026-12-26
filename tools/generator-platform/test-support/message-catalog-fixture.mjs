import { catalogPath } from '../core/application-catalog.mjs';
import { designMessages } from '../core/message-merge.mjs';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export function messageFixture(domain) {
    const [source, message] =
        domain === 'equipment-hire'
            ? ['Locations', 'Bookings']
            : ['Observatoire', 'Observatory'];
    return {
        schema_version: '1.0.0',
        kind: 'message-catalog',
        source_locale: 'fr',
        target_locales: ['en'],
        messages: {
            'socle.document.title': {
                description: 'Titre du document',
                origin: 'conception',
                source,
                translations: { en: { message, based_on: source } },
            },
        },
    };
}

export function fullMessageFixture(design, domain) {
    const catalog = messageFixture(domain);
    const english = {
        'socle.noscript': 'JavaScript is required to use this application.',
        'socle.boot.failed': 'The application could not start.',
        'socle.page.pending':
            'This page must be built from its approved contract.',
        'socle.page.failed': 'The page could not be loaded.',
        'socle.page.retry': 'Try again',
        'socle.language.label': 'Language',
        'socle.display.label': 'Display',
        'socle.color-scheme.label': 'Colors',
        'socle.color-scheme.system': 'Automatic',
        'socle.spacing.label': 'Spacing',
        'socle.spacing.comfortable': 'Comfortable',
        'socle.spacing.compact': 'Compact',
        'socle.color-scheme.light': 'Light',
        'socle.color-scheme.dark': 'Dark',
        'socle.navigation.skip': 'Skip to content',
        'socle.navigation.open': 'Navigation',
        'socle.navigation.label': 'Main navigation',
        'socle.access.denied.title': 'Access denied',
        'socle.access.denied.body':
            'You do not have permission to view this page.',
        'socle.error.read': 'The request could not be read.',
        'socle.error.session': 'This session could not be used.',
        'socle.error.establish': 'The session could not be established.',
        'app.logout': 'Sign out',
    };
    for (const experience of design.experiences)
        for (const [id, message] of Object.entries(
            designMessages(design, experience)
        )) {
            const target =
                english[id] ??
                (id === 'socle.document.title' || id === 'app.title'
                    ? catalog.messages['socle.document.title']?.translations.en
                          .message
                    : message.source);
            catalog.messages[id] = {
                ...message,
                translations: {
                    en: {
                        message: target ?? message.source,
                        based_on: message.source,
                    },
                },
            };
        }
    return catalog;
}

export async function writeExternalTexts(root, design, domain) {
    const files = [
        [design.texts.catalog_uri, fullMessageFixture(design, domain)],
        [
            design.texts.glossary_uri,
            {
                schema_version: '1.0.0',
                kind: 'glossary',
                tone: { fr: 'formel', en: 'formal' },
                terms: [],
            },
        ],
    ];
    for (const [relative, data] of files) {
        const path = join(root, relative);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, JSON.stringify(data) + '\n');
    }
}

// Deux coques du même banc partent avec les mêmes traductions,
// puis chaque application lit et met à jour son propre fichier.
export async function prepareAppCatalogs(root, design, apps) {
    const uri = design.texts.catalog_uri;
    const bytes = await readFile(join(root, uri));
    for (const app of apps)
        await writeFile(join(root, catalogPath(uri, app)), bytes, {
            flag: 'wx',
        });
}
