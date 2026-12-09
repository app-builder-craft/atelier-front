// Lot 2, étape D, commit 14 (v1 § 12.14 ligne 10 : « page de référence par
// l'API publique » ; v3 V3.7.7 : S1 à S13 dans un navigateur réel) : pages de
// RÉFÉRENCE écrites dans la zone LIBRE de l'interface d'un produit du banc,
// comme l'IA les écrirait, par la seule API publique du socle
// (`@socle/<app>` : un espace de noms par page, sa composition). Une page par
// rôle de la fixture de session ; chaque page est une `section` routée par la
// coque, avec un titre `h1` et un état lisible par la preuve
// (`data-etat`). Aucun accès au stockage, aucun appel réseau direct.
//
// Rôles : `enter` (trois connexions : « un », « deux », « etape »), `agree`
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
    const title = PAGE_TITLES[role];
    const ns = page.id;
    const head = `import { ${ns} } from '@socle/${app}';\n`;
    switch (role) {
        case 'enter':
            return `import { useState } from 'react';
${head}
const USERS = ${text(inputs)} as const;

export function Page() {
    const { enter } = ${ns}.usePageComposition();
    const [failure, setFailure] = useState<string | null>(null);
    const login = (user: keyof typeof USERS) => {
        setFailure(null);
        enter.submit(USERS[user]).catch(() => setFailure('Connexion refusée.'));
    };
    return (
        <section tabIndex={-1}>
            <h1>${title}</h1>
${USERS.map((user) => `            <button type="button" onClick={() => login(${text(user)})}>${LABELS[user]}</button>`).join('\n')}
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
            <button type="button" onClick={() => { setFailure(null); ${role}.submit(${role === 'agree' ? '{}' : text(rotateInput)}).catch(() => setFailure('Étape refusée.')); }}>Valider l’étape</button>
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
            return `export function Page() {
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

${decorator(`<section tabindex="-1"><h1 i18n="@@reference.enter.title">${title}</h1>${USERS.map((user) => `<button type="button" (click)="login(${text(user).replaceAll('"', "'")})" i18n="@@reference.enter.${user}">${LABELS[user]}</button>`).join('')}${failure}</section>`)}
export class PageComponent {
    private readonly page = inject(${ns}.PageComposition);
    protected readonly failure = signal<string | null>(null);
    protected login(user: keyof typeof USERS): void {
        this.failure.set(null);
        this.page.enter.submit(USERS[user]).subscribe({ error: () => this.failure.set('Connexion refusée.') });
    }
}
`;
        case 'agree':
        case 'rotate':
            return `${imports}
${decorator(`<section tabindex="-1"><h1 i18n="@@reference.${role}.title">${title}</h1><button type="button" (click)="validate()" i18n="@@reference.${role}.validate">Valider l’étape</button>${failure}</section>`)}
export class PageComponent {
    private readonly page = inject(${ns}.PageComposition);
    protected readonly failure = signal<string | null>(null);
    protected validate(): void {
        this.failure.set(null);
        this.page.${role}.submit(${role === 'agree' ? '{}' : text(rotateInput)}).subscribe({ error: () => this.failure.set('Étape refusée.') });
    }
}
`;
        case 'catalogue':
            return `${imports}
${decorator(`<section tabindex="-1"><h1 i18n="@@reference.catalogue.title">${title}</h1><p [attr.data-etat]="page.catalogue.state()">{{ page.catalogue.state() }}</p></section>`)}
export class PageComponent {
    protected readonly page = inject(${ns}.PageComposition);
}
`;
        default:
            return `${imports}
${decorator(`<section tabindex="-1"><h1 i18n="@@reference.${role}.title">${title}</h1></section>`)}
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
        else if (profile === 'angular-pwa')
            files[`${base}/page.component.ts`] = angularPage(
                role,
                page,
                app,
                inputs,
                rotateInput
            );
        else throw new Error(`profil sans pages de référence : ${profile}`);
    }
    return files;
}
