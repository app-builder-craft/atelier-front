// Modèle du cadre et de la page de connexion, pile Angular : posé une fois dans
// l'interface, il appartient ensuite à l'application, qui le redessine. Chaque
// texte porte l'identifiant du catalogue.
import { SOCLE_MESSAGES } from '../core/socle-messages.mjs';
import { colors, spacing, dismissDisplay } from './frame-display.mjs';
import {
    frameStyles,
    plainFrameStyles,
    signInStyles,
} from './frame-model-styles.mjs';

// Signes que le gabarit réserve : balises, interpolations, blocs, ICU.
const escaped = (value) =>
    value.replace(
        /[&<>{}@"]/g,
        (character) => `&#${character.codePointAt(0)};`
    );
// `|` sépare le sens de la description, `@@` la sépare de l'identifiant.
const note = (value) =>
    escaped(value.replaceAll('|', '/').replaceAll('@@', '@ @'));
const marked = (id, { description, source }) =>
    `i18n="${note(description)}@@${id}">${escaped(source)}`;
const text = (id) => marked(id, SOCLE_MESSAGES[id]);
const label = (id) => {
    const { description, source } = SOCLE_MESSAGES[id];
    return `aria-label="${escaped(source)}" i18n-aria-label="${note(description)}@@${id}"`;
};
const radios = (items, name, setter) =>
    items
        .map(
            ([value, id]) =>
                `<label><input type="radio" name="cadre-${name}" value="${value}" [checked]="frame.${name}() === '${value}'" (change)="frame.${setter}('${value}')" /><span ${text(id)}</span></label>`
        )
        .join('\n                ');
const DISPLAY = `<div class="cadre-apparence">
        <button type="button" #displayButton ${label('socle.display.label')} [attr.aria-expanded]="displayOpen()" aria-controls="cadre-affichage" (click)="displayOpen.set(!displayOpen())">
            <span aria-hidden="true" class="cadre-icone"></span>
        </button>
        <div id="cadre-affichage" class="cadre-panneau" [hidden]="!displayOpen()">
            <fieldset>
                <legend ${text('socle.color-scheme.label')}</legend>
                ${radios(colors, 'scheme', 'setScheme')}
            </fieldset>
            <fieldset class="cadre-espacement">
                <legend ${text('socle.spacing.label')}</legend>
                ${radios(spacing, 'spacing', 'setSpacing')}
            </fieldset>
        </div>
    </div>`;

// Avant la connexion ; toujours, dans une application sans session.
const LANGUAGES = `@if (frame.languages().length > 1) {
        <nav class="cadre-langues" ${label('socle.language.label')}>
            @for (language of frame.languages(); track language.code) {
                <a [href]="language.href" [attr.hreflang]="language.code" [attr.lang]="language.code" [attr.aria-current]="language.current ? 'page' : null">{{ language.label }}</a>
            }
        </nav>
    }`;

const plainFrame = `<header>
    ${LANGUAGES}
    ${DISPLAY}
</header>
<ng-content />
`;

const sessionFrame = ({
    logout,
}) => `<a class="cadre-evitement" [href]="frame.anchor(frame.contentId)" ${text('socle.navigation.skip')}</a>
<header>
    <span class="cadre-titre">{{ frame.title }}</span>
    @if (frame.connected()) {
        <button appFrameMenuButton class="cadre-bouton-menu" ${text('socle.navigation.open')}</button>
        <button type="button" [attr.aria-disabled]="frame.signingOut()" (click)="frame.signOut()" ${marked('app.logout', { description: 'Bouton de déconnexion', source: logout })}</button>
    }
    ${LANGUAGES}
    ${DISPLAY}
</header>
<div class="cadre-corps" [attr.data-connecte]="frame.connected()">
    @if (frame.connected()) {
        <nav [id]="frame.menuId" ${label('socle.navigation.label')} class="cadre-menu" [attr.data-ouvert]="frame.menuOpen()">
            <ng-container [ngTemplateOutlet]="menu" [ngTemplateOutletContext]="{ $implicit: frame.menu() }" />
        </nav>
    }
    <main appFrameContent>
        <p class="cadre-avis" [attr.data-dit]="frame.notice() !== ''" role="status">{{ frame.notice() }}</p>
        <ng-content />
    </main>
</div>

<ng-template #menu let-items>
    <ul>
        @for (item of items; track item.id) {
            <li>
                @if (item.children.length) {
                    <button type="button" [attr.aria-expanded]="item.open" [attr.aria-controls]="'cadre-menu-' + item.id" (click)="frame.toggleGroup(item.id)">{{ item.label }}</button>
                    <div [id]="'cadre-menu-' + item.id" [hidden]="!item.open">
                        <ng-container [ngTemplateOutlet]="entry" [ngTemplateOutletContext]="{ $implicit: item }" />
                        <ng-container [ngTemplateOutlet]="menu" [ngTemplateOutletContext]="{ $implicit: item.children }" />
                    </div>
                } @else {
                    <ng-container [ngTemplateOutlet]="entry" [ngTemplateOutletContext]="{ $implicit: item }" />
                }
            </li>
        }
    </ul>
</ng-template>
<ng-template #entry let-item>
    @if (item.path) {
        <a [routerLink]="item.path" [attr.aria-current]="item.current">{{ item.label }}</a>
    }
</ng-template>
`;

const frameComponent = (
    socle,
    session
) => `${session ? "import { NgTemplateOutlet } from '@angular/common';\n" : ''}import { ChangeDetectionStrategy, Component, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
${session ? "import { RouterLink } from '@angular/router';\n" : ''}import { ApplicationFrame${session ? ', FrameContent, FrameMenuButton' : ''} } from '${socle}';

${dismissDisplay}

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-cadre',${session ? '\n    imports: [FrameContent, FrameMenuButton, NgTemplateOutlet, RouterLink],' : ''}
    templateUrl: './cadre.component.html',
    styleUrl: './cadre.component.css',
})
export class CadreComponent {
    protected readonly frame = inject(ApplicationFrame);
    protected readonly displayOpen = signal(false);
    private readonly displayButton = viewChild.required<ElementRef<HTMLButtonElement>>('displayButton');

    constructor() {
        effect((cleanup) => {
            if (this.displayOpen()) cleanup(dismissDisplay(this.displayButton().nativeElement, () => this.displayOpen.set(false)));
        });
    }
}
`;

function signInTemplate({ resend, lifetime, links, messages }) {
    const said = (id) => marked(id, messages[id]);
    const wrapped = (id) => `<ng-container ${said(id)}</ng-container>`;
    const field = (name) =>
        `<label>${wrapped('app.signin.' + name)}<input [appSignInField]="signIn.fields.${name}" /></label>`;
    return `<section>
    <h1 [appSignInTitle]="signIn">
        @if (signIn.step() === 'code') { ${wrapped('app.signin.step')} } @else { ${wrapped('app.signin.title')} }
    </h1>
    @if (signIn.step() === 'code') {
        <form [appSignInForm]="signIn">
            ${field('code')}
            ${lifetime ? '<p [id]="signIn.lifetimeId">{{ signIn.lifetime() }}</p>' : ''}
            <button type="submit" [disabled]="signIn.busy()" ${said('app.signin.verify')}</button>
            ${resend ? `<button type="button" [disabled]="!signIn.canResend()" (click)="signIn.resend()" ${said('app.signin.resend')}</button>` : ''}
        </form>
    } @else {
        <form [appSignInForm]="signIn">
            ${field('username')}
            ${field('password')}
            <button type="submit" [disabled]="signIn.busy()" ${said('app.signin.login')}</button>
        </form>
    }
    @if (signIn.canCancel()) {
        <button type="button" (click)="signIn.cancel()" ${said('app.signin.cancel')}</button>
    }
    <p [id]="signIn.noticeId" role="status">{{ signIn.notice() }}</p>
    ${links.length ? `<ul>${links.map(({ id, path }) => `<li><a routerLink="${path}" ${said(id)}</a></li>`).join('')}</ul>` : ''}
</section>
`;
}

const signInComponent = (
    socle,
    { pageId, links }
) => `import { ChangeDetectionStrategy, Component } from '@angular/core';
${links.length ? "import { RouterLink } from '@angular/router';\n" : ''}import { injectSignIn, SignInForm, SignInInput, SignInTitle } from '${socle}';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-page-${pageId.slice(-8)}',
    imports: [${links.length ? 'RouterLink, ' : ''}SignInForm, SignInInput, SignInTitle],
    templateUrl: './page.component.html',
    styleUrl: './page.component.css',
})
export class PageComponent {
    protected readonly signIn = injectSignIn();
}
`;

// Amorces : `frame`, sous le dossier du cadre ; `signIn`, sous celui de la page.
export function angularFrameModel(content, { socle }) {
    const at = { header: 'header', main: 'main' };
    const host = ':host {\n    display: block;\n    min-inline-size: 0;\n}\n';
    return {
        frame: {
            'cadre.component.ts': frameComponent(socle, content.session),
            'cadre.component.html': content.session
                ? sessionFrame(content)
                : plainFrame,
            'cadre.component.css':
                host +
                (content.session ? frameStyles(at) : plainFrameStyles(at)),
        },
        signIn: content.signIn
            ? {
                  'page.component.ts': signInComponent(socle, content.signIn),
                  'page.component.html': signInTemplate(content.signIn),
                  'page.component.css': signInStyles(''),
              }
            : {},
    };
}
