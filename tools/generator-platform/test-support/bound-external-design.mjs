// Conception d'un produit extérieur, avec ses textes et sa charte fictifs liés
// en mémoire : la forme que reçoivent les renderers de `create-app`.
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { bindApplicationTexts } from '../core/application-texts.mjs';
import { bindApplicationTheme } from '../core/application-theme.mjs';
import { externalDesign } from './external-application-fixture.mjs';
import { fullMessageFixture } from './message-catalog-fixture.mjs';

const GLOSSARY = {
    schema_version: '1.0.0',
    kind: 'glossary',
    tone: {},
    terms: [],
};

export async function boundExternalDesign(unbound, domain, appName) {
    const design = externalDesign(structuredClone(unbound), domain);
    design.texts.catalog_uri = `descriptions/texts/${appName}.json`;
    const catalog = fullMessageFixture(design, domain);
    await bindApplicationTheme(design, (path) =>
        readFile(
            new URL(`./themes/${domain}/${basename(path)}`, import.meta.url)
        )
    );
    await bindApplicationTexts(design, async (path) =>
        Buffer.from(
            JSON.stringify(
                path === design.texts.catalog_uri ? catalog : GLOSSARY
            )
        )
    );
    return { design, catalog };
}
