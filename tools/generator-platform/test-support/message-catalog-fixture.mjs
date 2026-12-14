import { mkdir, writeFile } from 'node:fs/promises';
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

export async function writeExternalTexts(root, design, domain) {
    const files = [
        [design.texts.catalog_uri, messageFixture(domain)],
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
