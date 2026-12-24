// Première application réelle : preuve NATIVE d'une page dont les lignes sont
// sous l'enveloppe du service, avec un champ nullable. Produit extérieur à
// session (fictif), lecture, plan et composition publiés ; puis la page
// écrite à la main, avec les écritures qu'un tableau accessible demande
// (`scope`, texte d'absence, zone défilante nommée, feuille de la page, jeton
// de typographie abrégé), jugée par les cibles scellées du produit.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
    planExternalPageComposition,
    publishExternalPageComposition,
} from './core/external-page-composition.mjs';
import { INTERFACE_PAGES_DIR, interfaceRoot } from './core/socle-names.mjs';
import {
    envelopedDefinition,
    envelopedPage,
} from './test-support/enveloped-page.mjs';
import { queryPage } from './test-support/external-query-page.mjs';
import { linkDependencies, nxTarget } from './test-support/native-product.mjs';

const SHEET = `.zone {
    overflow: auto;
}

.lignes {
    font: var(--socle-typography-body-small);
}
`;
const angular = (page, app) => ({
    'page.component.css': SHEET,
    'page.component.html': `<section>
    <h1 id="titre" i18n="Titre de la page@@catalogue.titre">Catalogue</h1>
    <p>{{ jour | date: 'mediumDate' }}</p>
    <div class="zone" tabindex="0" role="region" aria-labelledby="titre">
        <table class="lignes">
            <thead>
                <tr>
                    <th scope="col" i18n="Colonne@@catalogue.code">Code</th>
                    <th scope="col" i18n="Colonne@@catalogue.nom">Nom</th>
                </tr>
            </thead>
            <tbody>
                @for (ligne of catalogue.items(); track ligne.id) {
                    <tr>
                        <th scope="row">{{ ligne.id }}</th>
                        <td>{{ ligne.label ?? absent }}</td>
                    </tr>
                }
            </tbody>
        </table>
    </div>
</section>
`,
    'page.component.ts': `import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ${page} as socle } from '@socle/${app}';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-page-lignes',
    imports: [DatePipe],
    templateUrl: './page.component.html',
    styleUrl: './page.component.css',
    providers: [...socle.PAGE_COMPOSITION_PROVIDERS],
})
export class PageComponent {
    private readonly composition = inject(socle.PageComposition);
    readonly catalogue = this.composition.catalogue;
    readonly absent = this.composition.absentText.catalogueRows;
    readonly jour = new Date(0);
}
`,
});
const react = (page, app) => ({
    'page.css': SHEET,
    'page.tsx': `import { m, ${page} as socle } from '@socle/${app}';
import './page.css';

export function Page() {
    const { catalogue, absentText } = socle.usePageComposition();
    const titre = m['${page}.title']();
    return (
        <section>
            <h1 id="titre">{titre}</h1>
            <div
                className="zone"
                tabIndex={0}
                role="region"
                aria-labelledby="titre"
            >
                <table className="lignes">
                    <thead>
                        <tr>
                            <th scope="col">{titre}</th>
                            <th scope="col">{titre}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {catalogue.items.map((ligne) => (
                            <tr key={ligne.id}>
                                <th scope="row">{ligne.id}</th>
                                <td>{ligne.label ?? absentText.catalogueRows}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
`,
});

for (const [profile, domain, sources] of [
    ['angular-pwa', 'observatory', angular],
    ['react-spa', 'equipment-hire', react],
])
    test(
        `page sous enveloppe : cibles natives du socle et de l’interface (${profile})`,
        { timeout: 900_000 },
        async (t) => {
            const { product, page, options } = await queryPage(
                t,
                domain,
                envelopedPage(domain, 'Non renseigné'),
                { definition: envelopedDefinition(domain), profile }
            );
            const planned = await planExternalPageComposition(options);
            await publishExternalPageComposition(
                { ...options, expectedPlanId: planned.plan_id },
                { run: () => undefined }
            );
            await linkDependencies(product.root);
            const app = options.appName;
            for (const [name, text] of Object.entries(sources(page.id, app)))
                await writeFile(
                    join(
                        product.root,
                        interfaceRoot(app),
                        INTERFACE_PAGES_DIR,
                        page.id,
                        name
                    ),
                    text
                );
            for (const [project, target] of [
                [`${app}-socle`, 'typecheck'],
                [`${app}-socle`, 'test'],
                [`${app}-interface`, 'typecheck'],
                [`${app}-interface`, 'lint'],
            ]) {
                const run = await nxTarget(product.root, project, target);
                assert.equal(
                    run.code,
                    0,
                    `${project}:${target}\n${run.output.slice(-4000)}`
                );
                if (target === 'test')
                    assert.match(
                        run.output,
                        /page-composition\S*spec\.tsx? \(\d+ tests?\)/,
                        run.output.slice(-2000)
                    );
            }
        }
    );
