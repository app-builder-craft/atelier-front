import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { queryExecutionModelPath } from '../core/external-publication-paths.mjs';
import { sampleResponse } from '../core/list-query-conformance.mjs';
import {
    addDetailPage,
    DETAIL_PAGES,
} from '../test-support/session-detail-page.mjs';
import { nullableLabel } from '../test-support/external-query-page.mjs';
import { referenceMessages, referencePages } from './session-browser-pages.mjs';

const ids = (name) =>
    'page_' +
    createHash('sha256')
        .update('pages-fictives/' + name)
        .digest('hex')
        .slice(0, 16);
const json = (value) => JSON.stringify(value, null, 2) + '\n';

export function pagesWitness(domain) {
    return (input) => {
        const { design, contract } = input;
        const experience = design.experiences[0];
        addDetailPage(input, domain);
        const write = structuredClone(
            contract.operations.find(({ id }) => id === domain + '-agree')
        );
        write.id = domain + '-change';
        write.path = '/changes';
        contract.operations.push(write);
        experience.session.protected_operations.push({
            contract_id: contract.contract.id,
            service_id: write.service_id,
            operation_id: write.id,
            method: write.method,
            path: write.path,
            security_scheme_id: write.access.security_scheme_ids[0],
        });
        nullableLabel(domain, 'Sans nom')(input);
        const list = design.pages.find(({ path }) => path === '/catalogue');
        list.loads[0].empty_state_id = 'empty';
        list.states.push({
            id: 'empty',
            kind: 'empty',
            description: 'Catalogue vide.',
            announcement: 'Aucun objet.',
        });
        const detail = design.pages.find(({ path }) => path.includes(':'));
        detail.access.path_from_page_id = list.id;
        const operation = contract.operations.find(
            ({ id }) => id === domain + '-inspect'
        );
        operation.responses.push({
            status: 404,
            outcome: 'error',
            description: 'Objet absent.',
            evidence: structuredClone(operation.responses.at(-1).evidence),
        });
        const landing = design.pages.find(
            ({ id }) => id === experience.session.landing_page_id
        );
        const template = structuredClone(
            design.pages.find(({ path }) => path === '/restricted')
        );
        for (const name of [
            'information',
            'faq',
            ...Array.from(
                { length: 20 - design.pages.length - 2 },
                (_, index) => 'notice-' + (index + 1)
            ),
        ]) {
            const page = structuredClone(template);
            page.id = ids(name);
            page.title =
                name === 'faq' ? 'Questions fréquentes' : 'Information ' + name;
            page.path = '/' + name;
            page.access = { mode: 'public', permissions: [] };
            page.regions[0].elements[0].content = page.title;
            design.pages.push(page);
            experience.page_ids.push(page.id);
            landing.actions.push({
                id: 'ouvrir-' + name,
                kind: 'navigate',
                label: page.title,
                description: page.title,
                available_in_state_ids: ['ready'],
                input_bindings: [],
                authorization: { mode: 'none' },
                destination_page_id: page.id,
            });
            landing.regions[0].elements
                .find(({ kind }) => kind === 'action-group')
                .action_ids.push('ouvrir-' + name);
        }
    };
}

export async function witnessTexts(input, fields) {
    const file = join(input.root, input.design.texts.catalog_uri);
    const catalog = JSON.parse(await readFile(file, 'utf8'));
    Object.assign(catalog.messages, referenceMessages(fields));
    for (const [id, source, message] of [
        ['pages.fixture.wait', 'Chargement du catalogue', 'Loading catalogue'],
        ['pages.fixture.empty', 'Aucun objet', 'No item'],
        ['pages.fixture.error', 'Lecture en panne', 'Read unavailable'],
        ['pages.fixture.choose', 'Choisir le catalogue', 'Choose items'],
        ['pages.fixture.modify', 'Modifier', 'Edit'],
        ['pages.fixture.cut', 'Réponse perdue', 'Response lost'],
        [
            'pages.fixture.question',
            'Quels objets sont disponibles ?',
            'Which items are available?',
        ],
        [
            'pages.fixture.answer',
            'Les objets du catalogue.',
            'The catalogue items.',
        ],
    ])
        catalog.messages[id] = {
            source,
            description: 'Témoin de page fictif',
            origin: 'catalogue',
            translations: { en: { message, based_on: source } },
        };
    await writeFile(file, json(catalog));
}

const text = (id) => "m['" + id + "']()";

function reactReading(page, app, detail, command) {
    const field = detail ? 'record' : 'catalogue';
    const data = detail
        ? 'feed.record?.labelRead'
        : 'feed.items.map((row) => row.label).join(", ")';
    return `import { m, ${page.id} } from '@socle/${app}';
${detail ? `import { use${command.symbol}Facade } from '@socle-client/${app}/${command.path}';` : ''}
${
    detail
        ? `
const date = (value: string) =>
    new Intl.DateTimeFormat('fr', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value));
`
        : ''
}
export function Page() {
    const { ${field}: feed } = ${page.id}.usePageComposition();
    ${
        detail
            ? `const change = use${command.symbol}Facade();
    const { state, error } = change.getSnapshot();
    const cut = error?.kind === 'transport';`
            : ''
    }
    return <section>
        <h1>{${text(page.id + '.title')}}</h1>
        {feed.state === 'loading' ? <p role="status">{${text('pages.fixture.wait')}}</p> : null}
        {feed.state === 'empty' || feed.error === 404 ? <p role="status">{${text('pages.fixture.empty')}}</p> : null}
        {feed.state === 'error' && feed.error !== 404 ? <p role="alert">{${text('pages.fixture.error')}}</p> : null}
        {feed.state === 'success' ? <p>{${data}}</p> : null}
        ${
            detail
                ? `<p>{feed.record ? date(feed.record.startsAtRead) : null}</p>
        <button type="button" disabled={cut} onClick={() => { void change.submit({}).catch(() => undefined); }}>{${text('pages.fixture.modify')}}</button>
        <p>{cut ? ${text('pages.fixture.cut')} : state}</p>`
                : `<button type="button" onClick={() => { void feed.reload({}); }}>{${text('pages.fixture.choose')}}</button>`
        }
    </section>;
}
`;
}

function angularReading(page, app, detail, command) {
    const field = detail ? 'record' : 'catalogue';
    const data = detail
        ? '{{ feed.record()?.labelRead }}'
        : '@for (row of feed.items(); track row.id) { <span>{{ row.label }}</span> }';
    return {
        'page.component.ts': `import { Component, inject${detail ? ', signal' : ''} } from '@angular/core';
import { ${page.id} } from '@socle/${app}';
${detail ? `import { ${command.symbol}Facade, ${command.symbol}Source } from '@socle-client/${app}/${command.path}';` : ''}
@Component({ selector: 'app-witness-page', templateUrl: './page.component.html', providers: [...${page.id}.PAGE_COMPOSITION_PROVIDERS${detail ? `, ${command.symbol}Facade, ${command.symbol}Source` : ''}] })
export class PageComponent {
    protected readonly feed = inject(${page.id}.PageComposition).${field};
    ${
        detail
            ? `protected readonly change = inject(${command.symbol}Facade);
    protected readonly result = signal('');
    protected submit(): void {
        this.change.submit({}).subscribe({ next: () => this.result.set('success'), error: () => this.result.set(this.change.error()?.kind === 'transport' ? 'coupure' : 'error') });
    }
    protected date(value: string): string {
        return new Intl.DateTimeFormat('fr', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value));
    }`
            : `protected choose(): void { this.feed.load({ page: 2 }).subscribe(); }`
    }
}
`,
        'page.component.html': `<section>
<h1 i18n="Témoin@@${page.id}.title">${page.title}</h1>
@switch (feed.state()) {
    @case ('loading') { <p role="status" i18n="Témoin@@pages.fixture.wait">Chargement du catalogue</p> }
    @case ('empty') { <p role="status" i18n="Témoin@@pages.fixture.empty">Aucun objet</p> }
    @case ('error') { @if (feed.error() === 404) { <p role="status" i18n="Témoin@@pages.fixture.empty">Aucun objet</p> } @else { <p role="alert" i18n="Témoin@@pages.fixture.error">Lecture en panne</p> } }
    @case ('success') { <p>${data}</p> }
}
${
    detail
        ? `@if (feed.record(); as record) { <p>{{ date(record.commissionedAtRead) }}</p> }
<button type="button" [disabled]="result() === 'coupure'" (click)="submit()" i18n="Témoin@@pages.fixture.modify">Modifier</button>
@if (result() === 'coupure') { <p i18n="Témoin@@pages.fixture.cut">Réponse perdue</p> } @else { <p>{{ result() }}</p> }`
        : `<button type="button" (click)="choose()" i18n="Témoin@@pages.fixture.choose">Choisir le catalogue</button>`
}
</section>
`,
    };
}

export async function writeWitnessPages(input, profile, app, data, challenge) {
    const { enterInput } = data;
    const rotateInput = {
        current_secret: 'current-secret',
        next_secret: 'replacement-secret',
        confirmation: 'replacement-secret',
    };
    const angular = profile === 'angular-pwa';
    const scope = 'libs/' + app + '-interface/src/';
    const pageRoot = scope + 'pages/';
    const write = async (path, data) => {
        const target = join(input.root, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, data);
    };
    for (const [path, source] of Object.entries(
        referencePages({
            profile,
            app,
            pages: {
                ...(!challenge
                    ? { enter: { ...input.entryPage, composed: true } }
                    : {}),
                ...Object.fromEntries(
                    input.design.pages
                        .filter(({ path }) =>
                            ['/agree', '/rotate'].includes(path)
                        )
                        .map((page) => [
                            page.path.slice(1),
                            { ...page, composed: true },
                        ])
                ),
            },
            enterInput,
            rotateInput,
        })
    ))
        await write(path, source);
    const report = JSON.parse(
        await readFile(
            join(
                input.root,
                'libs',
                app + '-socle/src/client/client-report.json'
            ),
            'utf8'
        )
    );
    const domain = input.domain;
    const entry = report.operations.find(
        ({ operation_id }) => operation_id === domain + '-change'
    );
    if (entry?.status !== 'rendered')
        throw new Error('FAÇADE_BANC_ABSENTE ' + JSON.stringify(entry));
    const command = {
        path: entry.module,
        symbol: entry.client_id
            .split(/[-_]/)
            .map((word) => word[0].toUpperCase() + word.slice(1))
            .join(''),
    };
    for (const page of input.design.pages.filter(({ loads }) => loads.length)) {
        const files = angular
            ? angularReading(page, app, page.path.includes(':'), command)
            : {
                  'page.tsx': reactReading(
                      page,
                      app,
                      page.path.includes(':'),
                      command
                  ),
              };
        for (const [name, source] of Object.entries(files))
            await write(pageRoot + page.id + '/' + name, source);
    }
    const faq = pageRoot + ids('faq') + '/';
    if (angular)
        await write(
            faq + 'page.component.html',
            `<section>
<h1 i18n="Témoin@@${ids('faq')}.title">Questions fréquentes</h1>
<details>
    <summary i18n="Témoin@@pages.fixture.question">Quels objets sont disponibles ?</summary>
    <p i18n="Témoin@@pages.fixture.answer">Les objets du catalogue.</p>
</details>
</section>
`
        );
    else
        await write(
            faq + 'page.tsx',
            `import { m } from '@socle/${app}';
export function Page() {
    return <section>
        <h1>{${text(ids('faq') + '.title')}}</h1>
        <details>
            <summary>{${text('pages.fixture.question')}}</summary>
            <p>{${text('pages.fixture.answer')}}</p>
        </details>
    </section>;
}
`
        );
    const list = input.design.pages.find(({ path }) => path === '/catalogue');
    const [load] = list.loads;
    const queryPath = queryExecutionModelPath(
        app,
        load.operation_ref.operation_id
    );
    const [query] = JSON.parse(
        await readFile(join(input.root, queryPath), 'utf8')
    ).queries;
    const detail = input.design.pages.find(({ path }) => path.includes(':'));
    const detailRef = detail.loads[0].operation_ref;
    const parameter = DETAIL_PAGES[domain];
    const id =
        parameter.parameter.type === 'integer'
            ? 3
            : 'b0000000-0000-4000-8000-000000000003';
    const generatedId =
        parameter.parameter.type === 'integer'
            ? 1
            : '00000000-0000-4000-8000-000000000001';
    const [record] = JSON.parse(
        await readFile(
            join(
                input.root,
                queryExecutionModelPath(app, detailRef.operation_id)
            ),
            'utf8'
        )
    ).queries;
    const recordBody = sampleResponse(record);
    const value =
        record.transport.envelope.kind === 'object'
            ? recordBody[record.transport.envelope.data_field]
            : recordBody;
    const { names } = data;
    if (angular)
        Object.assign(value, { id, commissioned_at: '2025-01-03T12:00:00Z' });
    else Object.assign(value, { ref: id, starts_at: '2025-01-03T12:00:00Z' });
    await write(
        scope + 'essais/fiche.exemple.json',
        json({
            contrat: detailRef.contract_id,
            operation: detailRef.operation_id,
            decodeur: record.id,
            statut: 200,
            corps: recordBody,
            parametres: { [parameter.parameter.name]: id },
        })
    );
    const catalogue = sampleResponse(query);
    const { envelope, result } = query.transport;
    const set = (reply, label) => {
        const body =
            envelope.kind === 'object' ? reply[envelope.data_field] : reply;
        const rows = result.kind === 'page' ? body[result.items_field] : body;
        rows[0].label = label;
    };
    set(catalogue, 'Atlas de banc');
    await write(
        scope + 'essais/catalogue.exemple.json',
        json({
            contrat: load.operation_ref.contract_id,
            operation: load.operation_ref.operation_id,
            decodeur: query.id,
            statut: 200,
            corps: catalogue,
        })
    );
    const invalid = structuredClone(catalogue);
    set(invalid, false);
    const collection =
        (envelope.kind === 'object' ? '.' + envelope.data_field : '') +
        (result.kind === 'page' ? '.' + result.items_field : '');
    await write(
        scope + 'essais/catalogue-invalide.exemple.json',
        json({
            contrat: load.operation_ref.contract_id,
            operation: load.operation_ref.operation_id,
            decodeur: query.id,
            statut: 200,
            corps: invalid,
            rejet: '$' + collection + '[0].label',
        })
    );
    await write(
        scope + 'essais/aides/catalogue.ts',
        `export const chemin = '/catalogue';`
    );
    await write(
        scope + 'essais/commun.ts',
        `import { chemin } from './aides/catalogue.ts';
export const ouvrirSessionCatalogue = (connecter: (options: { paths: string[] }) => Promise<void>) =>
    connecter({ paths: [chemin] });
export const questionCatalogue = 'Quels objets sont disponibles ?';
`
    );
    await write(
        scope + 'essais/faq.e2e.ts',
        `import { test, expect } from '@socle-testing/${app}';

import { questionCatalogue } from './commun';

test('FAQ : ouvrir sa réponse', async ({ page, ouvrir, verifierVisuel }) => {
    await ouvrir('${ids('faq')}');
    const question = page.getByText(questionCatalogue);
    const answer = page.getByText('Les objets du catalogue.');
    await expect(answer).toBeHidden();
    await question.press('Enter');
    await expect(answer, 'FAQ_REPONSE_ABSENTE').toBeVisible();
    await verifierVisuel();
    await expect(question).toBeFocused();
});
`
    );
    const stages = input.design.experiences[0].session.stages;
    if (challenge)
        await write(
            scope + 'essais/session.e2e.ts',
            `import { test, expect } from '@socle-testing/${app}';

test('Fermer la session pendant une étape', async ({ page, connecter, preparerDeconnexion }) => {
    await connecter({ due: '${stages[0].id}' });
    preparerDeconnexion();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL((url) => url.pathname.endsWith('${input.reconnectPage.path}'));
});
`
        );
    const stageCase = ({ id: stage, page_id }) => {
        const page = input.design.pages.find(({ id }) => id === page_id);
        const id = page.actions.find(({ operation_ref }) => operation_ref)
            .operation_ref.operation_id;
        const next =
            stage === 'review'
                ? input.landingPage.path
                : input.reconnectPage.path;
        return `
test('Étape ${stage} : refus, reprise et envoi unique', async ({ page, connecter, refuser, servir, appels }) => {
    await connecter({ due: '${stage}' });
    refuser('${detailRef.contract_id}/${id}', { statut: 400, corps: ${JSON.stringify({ [names.error]: true, [names.message]: 'Refus', statusCode: 400 })} });
    const submit = page.getByRole('button', { name: 'Valider l’étape' });
    await submit.click();
    await expect(page.getByText('Étape refusée.')).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname.endsWith('${page.path}'));
    let release!: () => void;
    const hold = new Promise<void>((done) => { release = done; });
    servir('${detailRef.contract_id}/${id}', { statut: 200, corps: ${JSON.stringify(data.commandResult)}, retenir: hold });
    try {
        await submit.dblclick();
    } finally {
        release();
    }
    await expect(page).toHaveURL((url) => url.pathname.endsWith('${next}'));
    expect(appels('${detailRef.contract_id}/${id}')).toHaveLength(2);
});
`;
    };
    const listId =
        detailRef.contract_id + '/' + load.operation_ref.operation_id;
    const changeId = detailRef.contract_id + '/' + domain + '-change';
    const empty = structuredClone(catalogue);
    const emptyData =
        envelope.kind === 'object' ? empty[envelope.data_field] : empty;
    if (result.kind === 'page') {
        emptyData[result.items_field] = [];
        emptyData.total = 0;
    } else if (envelope.kind === 'object') empty[envelope.data_field] = [];
    await write(
        scope + 'essais/operations.e2e.ts',
        `import { test, expect } from '@socle-testing/${app}';

import { ouvrirSessionCatalogue } from './commun';
${stages.map(stageCase).join('')}
test('Le catalogue réagit au choix et prévoit le vide', async ({ page, connecter, ouvrir, servir, appels }) => {
    await ouvrirSessionCatalogue(connecter);
    await ouvrir('${list.id}');
    await expect(page.getByText('Atlas de banc')).toBeVisible();
    servir('${listId}', { statut: 200, corps: ${JSON.stringify(empty)} });
    await page.getByRole('button', { name: 'Choisir le catalogue' }).click();
    await expect(page.getByText('Aucun objet')).toBeVisible();
    expect(appels('${listId}').at(-1)?.query).toEqual(${angular ? "{ page: '2' }" : '{}'});
});

test('Le catalogue annonce une panne du service', async ({ page, connecter, ouvrir, servir, appels, verifierVisuel }) => {
    await ouvrirSessionCatalogue(connecter);
    servir('${listId}', { statut: 503 });
    await ouvrir('${list.id}');
    await expect(page.getByRole('alert').filter({ hasText: 'Lecture en panne' })).toBeVisible();
    expect(appels('${listId}').at(-1)?.status).toBe(503);
    await verifierVisuel();
});

test('La fiche demande et affiche une donnée synthétisée', async ({ page, connecter, ouvrir, appels }) => {
    await ouvrirSessionCatalogue(connecter);
    await ouvrir('${detail.id}', { ${parameter.parameter.name}: ${JSON.stringify(generatedId)} });
    await expect(page.getByText('1 janvier 2000', { exact: true })).toBeVisible();
    expect(appels('${detailRef.contract_id}/${detailRef.operation_id}').at(-1)?.params).toEqual({
        ${JSON.stringify(detail.loads[0].parameter_bindings[0].parameter_name)}: ${JSON.stringify(String(generatedId))},
    });
});

test('La fille affiche sa date et envoie par la façade', async ({ page, connecter, ouvrir, servir, refuser, appels }) => {
    await ouvrirSessionCatalogue(connecter);
    await ouvrir('${detail.id}');
    await expect(page.getByText('3 janvier 2025', { exact: true })).toBeVisible();
    const change = page.getByRole('button', { name: 'Modifier' });
    refuser('${changeId}', { statut: 400, corps: ${JSON.stringify({ [names.error]: true, [names.message]: 'Refus', statusCode: 400 })} });
    await change.click();
    await expect(page.getByText('error', { exact: true })).toBeVisible();
    servir('${changeId}', { statut: 200, corps: ${JSON.stringify(data.commandResult)} });
    const response = page.waitForResponse((reply) => reply.status() === 200 && new URL(reply.url()).pathname.endsWith('/changes'));
    await change.click();
    await response;
    await expect(page.getByText('success', { exact: true })).toBeVisible();
    expect(appels('${changeId}')).toHaveLength(2);

    servir('${changeId}', { issue: 'coupure', envoi: undefined });
    await change.click();
    await expect(page.getByText('Réponse perdue', { exact: true })).toBeVisible();
    await change.press('Enter');
    await expect(change).toBeDisabled();
    const calls = appels('${changeId}');
    expect(calls).toHaveLength(3);
    expect(calls.at(-1)?.status).toBeUndefined();
});
`
    );
}

export async function sourceMutants(root, profile, domain) {
    const folder = join(
        root,
        'libs/session-' + domain + '-interface/src/pages'
    );
    const angular = profile === 'angular-pwa';
    const source = angular ? 'page.component.html' : 'page.tsx';
    // Une page par faute : jouées ensemble, aucune ne masque les autres.
    const examples = [
        [
            'débordement à 360 pixels',
            'notice-1',
            (text) =>
                text.replace(
                    '<section ',
                    angular
                        ? '<section style="min-width: 150vw" '
                        : '<section style={{ minWidth: "150vw" }} '
                ),
            /DEBORDEMENT_HORIZONTAL/,
        ],
        [
            'nom de bouton absent',
            'notice-2',
            (text) =>
                text.replace(
                    '</section>',
                    '<button type="button"></button></section>'
                ),
            /button-name/,
        ],
        [
            'ressource coupée par la politique de sécurité',
            'notice-3',
            (text) =>
                text.replace(
                    '</section>',
                    '<img src="https://images.example.invalid/objet.png" alt="" /></section>'
                ),
            /CSP img-src|foreign/,
        ],
        [
            'cibles contiguës trop petites',
            'notice-4',
            (text) =>
                text.replace(
                    '</section>',
                    (angular
                        ? '<button type="button" aria-label="A" style="padding:0;width:9px;height:9px"></button><button type="button" aria-label="B" style="padding:0;width:9px;height:9px"></button>'
                        : '<button type="button" aria-label="A" style={{padding:0,width:9,height:9}}></button><button type="button" aria-label="B" style={{padding:0,width:9,height:9}}></button>') +
                        '</section>'
                ),
            /target-size/,
        ],
        [
            'nom absent après ouverture de la FAQ',
            'faq',
            (text) =>
                text.replace(
                    '</details>',
                    '<button type="button"></button></details>'
                ),
            /button-name/,
            'FAQ : ouvrir sa réponse',
        ],
    ];
    const mutations = await Promise.all(
        examples.map(async ([name, notice, edit, reason, title]) => {
            const page = ids(notice);
            const path = join(folder, page, source);
            const good = await readFile(path, 'utf8');
            const bad = edit(good);
            if (bad === good) throw new Error('MUTANT_IDENTIQUE ' + name);
            return { name, page: title ?? page, path, good, bad, reason };
        })
    );
    const path = join(
        folder,
        '..',
        'cadre',
        angular ? 'cadre.component.css' : 'cadre.css'
    );
    const good = await readFile(path, 'utf8');
    mutations.push({
        name: 'déconnexion masquée à 360 pixels',
        page: 'Cadre D5',
        path,
        good,
        bad:
            good +
            '\n@media (max-width: 360px) { header > button[aria-disabled] { display: none; } }\n',
        reason: /SORTIE_INACCESSIBLE/,
    });
    return mutations;
}
