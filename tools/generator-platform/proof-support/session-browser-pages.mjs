// Lot 2, étape D, commit 14 (v1 § 12.14 ligne 10 : « page de référence par
// l'API publique » ; v3 V3.7.7 : S1 à S13 dans un navigateur réel) : pages de
// RÉFÉRENCE écrites dans la zone LIBRE de l'interface d'un produit du banc,
// comme l'IA les écrirait, par la seule API publique du socle
// (`@socle/<app>` : un espace de noms par page, sa composition). Une page par
// rôle de la fixture de session ; chaque page est une `section` routée par la
// coque, avec un titre `h1` et un état lisible par la preuve
// (`data-etat`). Aucun accès au stockage, aucun appel réseau direct.
//
// Rôles : `enter` (trois connexions : « un », « deux », « etape », et le
// formulaire aux noms de la description, que `check:frame` remplit), `agree`
// et `rotate` (étapes), `dashboard` (accueil, aucune requête protégée),
// `catalogue` (lecture protégée au montage), `restricted`.
import { INTERFACE_PAGES_DIR, interfaceRoot } from '../core/socle-names.mjs';

export const PAGE_TITLES = Object.freeze({
    enter: 'Connexion de référence',
    agree: 'Étape à accepter',
    rotate: 'Étape à renouveler',
    dashboard: 'Accueil de référence',
    catalogue: 'Catalogue de référence',
    restricted: 'Page réservée de référence',
});
export const USERS = Object.freeze(['un', 'deux', 'etape']);
const LABELS = Object.freeze({
    un: 'Utilisateur un',
    deux: 'Utilisateur deux',
    etape: 'Utilisateur étape',
});

const ENGLISH_TITLES = {
    enter: 'Reference sign-in',
    agree: 'Acceptance step',
    rotate: 'Renewal step',
    dashboard: 'Reference home',
    catalogue: 'Reference catalogue',
    restricted: 'Reference restricted page',
};

// Nom que la fixture donne au bouton de sa connexion.
const SUBMIT = 'Submit report';

export function referenceMessages(fields = []) {
    const translated = (source, message, description) => ({
        source,
        description,
        origin: 'catalogue',
        translations: { en: { message, based_on: source } },
    });
    const entries = Object.fromEntries(
        Object.entries(PAGE_TITLES).map(([role, source]) => [
            'reference.' + role + '.title',
            translated(
                source,
                ENGLISH_TITLES[role],
                'Titre de la page de référence'
            ),
        ])
    );
    for (const [user, source] of Object.entries(LABELS))
        entries['reference.enter.' + user] = translated(
            source,
            'Test user ' + user,
            'Bouton de connexion du banc'
        );
    for (const role of ['agree', 'rotate'])
        entries['reference.' + role + '.validate'] = translated(
            'Valider l’étape',
            'Confirm step',
            'Action de validation'
        );
    for (const name of fields)
        entries['reference.enter.field.' + name] = translated(
            name,
            'Field ' + name,
            'Champ de la connexion'
        );
    entries['reference.enter.submit'] = translated(
        SUBMIT,
        'Send',
        'Envoi de la connexion'
    );
    entries['reference.enter.failure'] = translated(
        'Connexion refusée.',
        'Sign-in denied.',
        'Alerte de connexion'
    );
    entries['reference.stage.failure'] = translated(
        'Étape refusée.',
        'Step denied.',
        'Alerte de validation'
    );
    return entries;
}

const text = (value) => JSON.stringify(value);

// Entrées de connexion : celle de la fixture, son premier champ texte rendu
// propre à chaque utilisateur (le faux serveur les distingue ainsi).
export function userInputs(enterInput) {
    const field = Object.keys(enterInput).find(
        (key) => typeof enterInput[key] === 'string'
    );
    if (!field) throw new Error('entrée de connexion sans champ texte');
    return Object.fromEntries(
        USERS.map((user) => [
            user,
            { ...enterInput, [field]: `${enterInput[field]}-${user}` },
        ])
    );
}

function reactPage(role, page, app, inputs, rotateInput) {
    const title = `{m['reference.${role}.title']()}`;
    const ns = page.id;
    const fields = Object.keys(inputs.un);
    const head = `import { m, ${ns} } from '@socle/${app}';\n`;
    switch (role) {
        case 'enter':
            return `import { useState, type SubmitEvent } from 'react';
${head}
const USERS = ${text(inputs)} as const;
const BUTTONS = ${text(USERS.map((user) => ({ user, label: 'reference.enter.' + user })))} as const;

export function Page() {
    const { enter } = ${ns}.usePageComposition();
    const [failure, setFailure] = useState<string | null>(null);
    const send = (input: Parameters<typeof enter.submit>[0]) => {
        setFailure(null);
        enter.submit(input).catch(() => setFailure(m['reference.enter.failure']()));
    };
    const login = (user: keyof typeof USERS) => send(USERS[user]);
    const typed = (event: SubmitEvent<HTMLFormElement>, name: string) => {
        const field = event.currentTarget.elements.namedItem(name);
        return field instanceof HTMLInputElement ? field.value : '';
    };
    return (
        <section tabIndex={-1}>
            <h1>${title}</h1>
            {BUTTONS.map(({ user, label }) => (
                <p key={user}><button type="button" onClick={() => login(user)}>{m[label]()}</button></p>
            ))}
            <form onSubmit={(event) => { event.preventDefault(); send({ ${fields.map((name) => `${name}: typed(event, '${name}')`).join(', ')} }); }}>
                ${fields.map((name) => `<label>{m['reference.enter.field.${name}']()}<input name="${name}" /></label>`).join('')}
                <button type="submit">{m['reference.enter.submit']()}</button>
            </form>
            {failure ? <p role="alert">{failure}</p> : null}
        </section>
    );
}
`;
        case 'agree':
        case 'rotate':
            return `import { useState } from 'react';
${head}
export function Page() {
    const { ${role} } = ${ns}.usePageComposition();
    const [failure, setFailure] = useState<string | null>(null);
    return (
        <section tabIndex={-1}>
            <h1>${title}</h1>
            <button type="button" onClick={() => { setFailure(null); ${role}.submit(${role === 'agree' ? '{}' : text(rotateInput)}).catch(() => setFailure(m['reference.stage.failure']())); }}>{m['reference.${role}.validate']()}</button>
            {failure ? <p role="alert">{failure}</p> : null}
        </section>
    );
}
`;
        case 'catalogue':
            return `${head}
export function Page() {
    const { catalogue } = ${ns}.usePageComposition();
    return (
        <section tabIndex={-1}>
            <h1>${title}</h1>
            <p data-etat={catalogue.state}>{catalogue.state}</p>
        </section>
    );
}
`;
        default:
            return `import { m } from '@socle/${app}';\nexport function Page() {
    return (
        <section tabIndex={-1}>
            <h1>${title}</h1>
        </section>
    );
}
`;
    }
}

function angularPage(role, page, app, inputs, rotateInput) {
    const title = PAGE_TITLES[role];
    const fields = Object.keys(inputs.un);
    const ns = page.id;
    const selector = `app-page-${page.id.slice(-8)}`;
    const composed = page.composed;
    const imports = `import { ChangeDetectionStrategy, Component${role === 'enter' || role === 'agree' || role === 'rotate' ? ', signal' : ''}${composed ? ', inject' : ''} } from '@angular/core';
${composed ? `import { ${ns} } from '@socle/${app}';\n` : ''}`;
    const decorator = (template) => `@Component({
    selector: '${selector}',
    changeDetection: ChangeDetectionStrategy.OnPush,
${composed ? `    providers: [...${ns}.PAGE_COMPOSITION_PROVIDERS],\n` : ''}    template: \`${template}\`,
})`;
    const failure = `@if (failure()) {<p role="alert">{{ failure() }}</p>}`;
    switch (role) {
        case 'enter':
            return `${imports}
const USERS = ${text(inputs)} as const;

${decorator(`<section tabindex="-1"><h1 i18n="Titre ou action de référence@@reference.enter.title">${title}</h1>${USERS.map((user, index) => `<p><button type="button" (click)="login(userIds[${index}])" i18n="Titre ou action de référence@@reference.enter.${user}">${LABELS[user]}</button></p>`).join('')}<form (submit)="$event.preventDefault(); send({ ${fields.map((name) => `${name}: ${name}.value`).join(', ')} })">${fields.map((name) => `<label><ng-container i18n="Champ de la connexion@@reference.enter.field.${name}">${name}</ng-container><input #${name} name="${name}" /></label>`).join('')}<button type="submit" i18n="Envoi de la connexion@@reference.enter.submit">${SUBMIT}</button></form>${failure}</section>`)}
export class PageComponent {
    private readonly page = inject(${ns}.PageComposition);
    protected readonly failure = signal<string | null>(null);
    protected readonly userIds = ${text(USERS)} as const;
    protected login(user: keyof typeof USERS): void {
        this.send(USERS[user]);
    }
    protected send(input: Parameters<typeof this.page.enter.submit>[0]): void {
        this.failure.set(null);
        this.page.enter.submit(input).subscribe({ error: () => this.failure.set($localize\`:Alerte de connexion@@reference.enter.failure:Connexion refusée.\`) });
    }
}
`;
        case 'agree':
        case 'rotate':
            return `${imports}
${decorator(`<section tabindex="-1"><h1 i18n="Titre ou action de référence@@reference.${role}.title">${title}</h1><button type="button" (click)="validate()" i18n="Titre ou action de référence@@reference.${role}.validate">Valider l’étape</button>${failure}</section>`)}
export class PageComponent {
    private readonly page = inject(${ns}.PageComposition);
    protected readonly failure = signal<string | null>(null);
    protected validate(): void {
        this.failure.set(null);
        this.page.${role}.submit(${role === 'agree' ? '{}' : text(rotateInput)}).subscribe({ error: () => this.failure.set($localize\`:Alerte de validation@@reference.stage.failure:Étape refusée.\`) });
    }
}
`;
        case 'catalogue':
            return `${imports}
${decorator(`<section tabindex="-1"><h1 i18n="Titre ou action de référence@@reference.catalogue.title">${title}</h1><p [attr.data-etat]="page.catalogue.state()">{{ page.catalogue.state() }}</p></section>`)}
export class PageComponent {
    protected readonly page = inject(${ns}.PageComposition);
}
`;
        default:
            return `${imports}
${decorator(`<section tabindex="-1"><h1 i18n="Titre ou action de référence@@reference.${role}.title">${title}</h1></section>`)}
export class PageComponent {}
`;
    }
}

// Fichiers des pages de référence, chemins du produit : la zone libre de
// l'interface, au module que la carte des pages charge.
export function referencePages({
    profile,
    app,
    pages,
    enterInput,
    rotateInput,
}) {
    const inputs = userInputs(enterInput);
    const files = {};
    for (const [role, page] of Object.entries(pages)) {
        if (!Object.hasOwn(PAGE_TITLES, role))
            throw new Error(`rôle de page inconnu : ${role}`);
        const base = `${interfaceRoot(app)}/${INTERFACE_PAGES_DIR}/${page.id}`;
        if (profile === 'react-spa')
            files[`${base}/page.tsx`] = reactPage(
                role,
                page,
                app,
                inputs,
                rotateInput
            );
        else if (profile === 'angular-pwa') {
            const rendered = angularPage(role, page, app, inputs, rotateInput);
            const template = /template: `([\s\S]*?)`,/.exec(rendered);
            if (!template)
                throw new Error('Le gabarit de référence est absent.');
            files[`${base}/page.component.ts`] = rendered.replace(
                template[0],
                "templateUrl: './page.component.html',"
            );
            files[`${base}/page.component.html`] = template[1] + '\n';
        } else throw new Error(`profil sans pages de référence : ${profile}`);
    }
    return files;
}
