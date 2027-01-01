// Moteur du cadre et de la connexion, pile Angular (interface libre) : tout ce
// qui se passe autour des pages, sans aucun rendu. Le dessin appartient à
// l'application (`frame-model-angular.mjs` n'en pose que le premier). Chaque
// élément à désigner (contenu, bouton du menu, formulaire, champ) reçoit une
// directive sans gabarit, l'équivalent natif des attributs que React étale.
import { FRAME_CONTENT_ID } from '../core/socle-names.mjs';
import {
    ANCHOR,
    anchorOf,
    CURRENT_ENTRY,
    CURRENT_TYPE,
    draftWarning,
    frameLanguagesSource,
} from './frame-content.mjs';
import { templateMessage } from './angular-external-texts.mjs';
import { sessionMessages, signInMessages } from '../core/socle-messages.mjs';
import { sourceText } from './shared.mjs';

const said = (messages, id) =>
    templateMessage(id, messages[id].description, messages[id].source);
const LANGUAGE_TYPE = `export interface FrameLanguage {
    readonly code: string;
    readonly label: string;
    readonly href: string;
    readonly current: boolean;
}
`;
const languages = (
    content
) => `const LANGUAGES = ${frameLanguagesSource(content)};
`;
const title = (content) =>
    templateMessage('app.title', 'Nom visible du produit', content.title);
const URL_SIGNAL = `private readonly url = toSignal(
        this.router.events.pipe(filter((event) => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
        { initialValue: this.router.url }
    );`;
// L'adresse affichée, telle que le navigateur la porte : celle du routeur n'est
// pas encore à jour quand la première page n'a pas pu se charger.
const ADDRESS_SIGNAL = `private readonly document = inject(DOCUMENT);
    private readonly address = signal(this.document.location.href);`;
const FOLLOW_ADDRESS =
    'inject(Location).onUrlChange(() => this.address.set(this.document.location.href));';
const ANCHOR_METHOD = `${ANCHOR}
    anchor(id: string): string { return ${anchorOf('this.address()')}; }`;
const languageItems =
    "LANGUAGES.map(({ code, label }) => ({ code, label, href: '/' + code + this.url(), current: this.locale.toLowerCase() === code.toLowerCase() }))";

// Sans session : le titre, l'apparence et les langues. Les pages portent leur
// propre contenu principal.
function plainFrame(content) {
    return `import { DOCUMENT, Location } from '@angular/common';
import { computed, inject, LOCALE_ID, Service, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { getSpacing, setSpacing, type Spacing, getPreference, setPreference, type Preference } from '../theme/color-scheme';

// Moteur du cadre : ce qui se passe autour des pages, sans rien dessiner.
${LANGUAGE_TYPE}
${languages(content)}
@Service({ autoProvided: true })
export class ApplicationFrame {
    private readonly router = inject(Router);
    private readonly locale = inject(LOCALE_ID);
    ${URL_SIGNAL}
    ${ADDRESS_SIGNAL}
    readonly title = ${title(content)};
    readonly scheme = computed(() => getPreference());
    readonly spacing = computed(() => getSpacing());
    readonly languages = computed<readonly FrameLanguage[]>(() => ${languageItems});
    constructor() { ${FOLLOW_ADDRESS} }
    ${ANCHOR_METHOD}
    setScheme(value: Preference): void { setPreference(value); }
    setSpacing(value: Spacing): void { setSpacing(value); }
}
`;
}

const REVOKED_SIGN_OUT = `    private readonly leaving = signal(false);
    // Déconnexion demandée au service, sans réponse encore : à montrer.
    readonly signingOut = this.leaving.asReadonly();
    async signOut(): Promise<void> {
        const identity = this.session.identity();
        // Une seule demande au service, quel que soit le nombre de clics.
        if (identity === null || this.leaving()) return;
        this.leaving.set(true);
        // La session se ferme ici dans tous les cas ; la page suivante dit si le
        // service ne l'a pas confirmé.
        let confirmed = false;
        try {
            confirmed = await revoke(this.injector, () => this.session.identity() === identity);
        } finally {
            this.leaving.set(false);
            if (this.session.identity() === identity && this.session.clear(this.session.epoch(), confirmed ? '' : 'unconfirmed'))
                await this.router.navigateByUrl(this.session.nextPath(), { replaceUrl: true });
        }
    }`;
const LOCAL_SIGN_OUT = `    // Le protocole ne déclare aucune déconnexion au service.
    readonly signingOut = signal(false).asReadonly();
    async signOut(): Promise<void> {
        this.session.clear();
        await this.router.navigateByUrl(this.session.nextPath(), { replaceUrl: true });
    }`;

function sessionFrame(content) {
    const warn = content.languages.length > 1;
    return `import { DOCUMENT, Location } from '@angular/common';
import { afterNextRender, computed, DestroyRef, Directive, ElementRef, ${warn ? 'effect, ' : ''}inject, Injector, linkedSignal, LOCALE_ID, Service, signal, type Signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationSkipped, Router } from '@angular/router';
import { filter, map } from 'rxjs';
${content.revoke ? "import { revoke } from '../session/revocation';\n" : ''}import { holdsPage } from '../session/session.projection';
import { ApplicationSession } from '../session/session.store';
import type { SessionMenuItem } from '../session/session.types';
import { getSpacing, setSpacing, type Spacing, getPreference, setPreference, type Preference } from '../theme/color-scheme';

// Moteur du cadre : ce qui se passe autour des pages, sans rien dessiner. Il
// naît avec la coque, AU-DESSUS du cadre : l'expiration, la déconnexion et le
// focus marchent encore si le cadre ne se charge pas.
export interface FrameMenuItem {
    readonly id: string;
    readonly label: string;
    readonly path: string | null;
    ${CURRENT_TYPE}
    // Groupe ouvert : à dire par \`aria-expanded\`. Au départ, celui de la page.
    readonly open: boolean;
    readonly children: readonly FrameMenuItem[];
}
${LANGUAGE_TYPE}
const CONTENT_ID = '${FRAME_CONTENT_ID}';
const MENU_ID = 'application-navigation';
${languages(content)}
${warn ? draftWarning : ''}
${CURRENT_ENTRY}
function menuItems(
    items: readonly SessionMenuItem[],
    url: string,
    chosen: Readonly<Record<string, boolean>>,
    held = currentPath(items, url.split(/[?#]/)[0])
): readonly FrameMenuItem[] {
    const page = url.split(/[?#]/)[0];
    return items.map((item) => ({
        id: item.id,
        label: item.label,
        path: item.path,
        current: item.path === null || item.path !== held ? undefined : held === page ? 'page' : 'true',
        open: chosen[item.id] ?? holdsPage(item, url),
        children: menuItems(item.children, url, chosen, held),
    }));
}
function findItem(items: readonly FrameMenuItem[], id: string): FrameMenuItem | undefined {
    for (const item of items) {
        const found = item.id === id ? item : findItem(item.children, id);
        if (found) return found;
    }
    return undefined;
}

@Service({ autoProvided: true })
export class ApplicationFrame {
    private readonly session = inject(ApplicationSession);
    private readonly router = inject(Router);
    private readonly injector = inject(Injector);
    private readonly locale = inject(LOCALE_ID);
    ${URL_SIGNAL}
    ${ADDRESS_SIGNAL}
    // Le choix de la personne vaut jusqu'à la navigation suivante.
    private readonly chosen = linkedSignal<string, Readonly<Record<string, boolean>>>({ source: this.url, computation: () => ({}) });
    private readonly opened = signal(false);
    private contentElement: HTMLElement | null = null;
    private menuButtonElement: HTMLElement | null = null;

    readonly title = ${title(content)};
    readonly connected: Signal<boolean> = this.session.connected;
    // Session expirée, déconnexion non confirmée : à dire, une fois.
    readonly notice = computed(() => ({
        '': '',
        expired: ${said(sessionMessages, 'socle.session.expired')},
        unconfirmed: ${said(sessionMessages, 'socle.session.unconfirmed')},
    })[this.session.notice()]);
    readonly contentId = CONTENT_ID;
    // Menu du service, déjà filtré : aucune entrée ne s'y ajoute.
    readonly menu = computed(() => menuItems(this.session.menu(), this.url(), this.chosen()));
    readonly menuId = MENU_ID;
    readonly menuOpen = computed(() => this.connected() && this.opened());
    readonly scheme = computed(() => getPreference());
    readonly spacing = computed(() => getSpacing());
    readonly languages = computed<readonly FrameLanguage[]>(() =>
        !this.connected() || ${content.refresh ? 'this.session.canReload()' : 'this.session.stage() !== null'} ? ${languageItems} : []
    );

    constructor() {
${
    warn
        ? `        effect((cleanup) => {
            const view = this.document.defaultView;
            if (view && this.connected()) cleanup(warnOnLanguageChange(view, this.locale));
        });
`
        : ''
}
        // Une navigation vers la page affichée est ignorée par le routeur : elle
        // referme le menu comme les autres. Une autre page, ou une entrée du menu :
        // le contenu prend le focus. Un paramètre ou un fragment changé sur place ne
        // le prend jamais.
        let shown: string | null = null;
        this.router.events.pipe(filter((event) => event instanceof NavigationEnd || event instanceof NavigationSkipped), takeUntilDestroyed()).subscribe(() => {
            const page = this.router.url.split(/[?#]/)[0];
            const moved = page !== shown || this.opened();
            shown = page;
            this.opened.set(false);
            if (moved) afterNextRender(() => this.contentElement?.focus(), { injector: this.injector });
        });
        ${FOLLOW_ADDRESS}
        const close = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || !this.menuOpen()) return;
            this.opened.set(false);
            this.menuButtonElement?.focus();
        };
        this.document.addEventListener('keydown', close);
        inject(DestroyRef).onDestroy(() => this.document.removeEventListener('keydown', close));
    }
    ${ANCHOR_METHOD}
    toggleMenu(): void { this.opened.set(!this.menuOpen()); }
    toggleGroup(id: string): void {
        const group = findItem(this.menu(), id);
        if (group) this.chosen.update((chosen) => ({ ...chosen, [id]: !group.open }));
    }
    setScheme(value: Preference): void { setPreference(value); }
    setSpacing(value: Spacing): void { setSpacing(value); }
${content.revoke ? REVOKED_SIGN_OUT : LOCAL_SIGN_OUT}
    // Le cadre arrive après la première navigation : la cible prend le focus dès
    // qu'elle existe.
    attachContent(element: HTMLElement): void {
        this.contentElement = element;
        element.focus();
    }
    attachMenuButton(element: HTMLElement): void { this.menuButtonElement = element; }
}

// À poser sur \`<main>\` : cible du lien d'évitement et du focus.
@Directive({ selector: '[appFrameContent]', host: { '[id]': 'frame.contentId', tabindex: '-1' } })
export class FrameContent {
    protected readonly frame = inject(ApplicationFrame);
    constructor() {
        const { nativeElement } = inject<ElementRef<HTMLElement>>(ElementRef);
        afterNextRender(() => this.frame.attachContent(nativeElement));
    }
}

// À poser sur le bouton du menu : il reprend le focus quand Échap ferme.
@Directive({
    selector: 'button[appFrameMenuButton]',
    host: { type: 'button', '[attr.aria-expanded]': 'frame.menuOpen()', '[attr.aria-controls]': 'frame.menuId', '(click)': 'frame.toggleMenu()' },
})
export class FrameMenuButton {
    protected readonly frame = inject(ApplicationFrame);
    constructor() {
        this.frame.attachMenuButton(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    }
}
`;
}

function signInEngine({ signIn }) {
    const field = (name) => {
        const { type, autocomplete, inputmode, pattern } = signIn.fields[name];
        const rules = [
            ...(inputmode ? [`inputmode: '${inputmode}'`] : []),
            ...(pattern ? [`pattern: ${sourceText(pattern)}`] : []),
            ...(name === 'code' && signIn.lifetime
                ? ["describedby: LIFETIME_ID + ' ' + NOTICE_ID"]
                : []),
        ];
        return `${name}: field('${name}', '${type}', '${autocomplete}'${rules.length ? `, { ${rules.join(', ')} }` : ''})`;
    };
    const text = (names) =>
        names
            .map(
                (name) =>
                    `${name}: ${said(signInMessages, 'app.signin.' + name)}`
            )
            .join(',\n        ');
    return `import { afterNextRender, computed, DestroyRef, Directive, ElementRef, inject, Injector, input, signal, type Signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApplicationSession } from '../session/session.store';

// Moteur de la connexion : état, actions et règles de chaque champ, tirées du
// contrat. La page ne garde rien et ne lit aucune saisie.
export interface SignInField {
    readonly name: 'username' | 'password' | 'code';
    readonly type: 'text' | 'email' | 'password';
    readonly autocomplete: string;
    readonly inputmode: 'numeric' | null;
    readonly pattern: string | null;
    readonly describedby: string;
    readonly disabled: Signal<boolean>;
    readonly invalid: Signal<boolean>;
}
export interface SignIn {
    readonly step: Signal<'credentials' | 'code'>;
    readonly busy: Signal<boolean>;
    // Refus, panne, limite, renvoi, délai : à dire, relié aux champs par \`noticeId\`.
    readonly notice: Signal<string>;
    readonly noticeId: string;
    // Durée de validité du code ; vide quand le service n'en donne pas.
    readonly lifetime: Signal<string>;
    readonly lifetimeId: string;
    readonly fields: Readonly<Record<SignInField['name'], SignInField>>;
    // Toujours faux quand le service ne sait pas renvoyer un code.
    readonly canResend: Signal<boolean>;
    resend(): void;
    readonly canCancel: Signal<boolean>;
    cancel(): void;
    submit(event: Event): void;
    attach(part: 'title' | 'form', element: HTMLElement): void;
}

const NOTICE_ID = 'sign-in-notice';
const LIFETIME_ID = 'sign-in-lifetime';

// À appeler dans un contexte d'injection, une fois par page de connexion.
export function injectSignIn(): SignIn {
    const router = inject(Router);
    const injector = inject(Injector);
    const flow = inject(ApplicationSession).signIn();
    const view = signal(flow.snapshot());
    const text = {
        ${text(['refused', 'unavailable', 'expired', 'limited', 'wait', 'delay', 'lifetime', 'sent'])},
    };
    const parts: { title?: HTMLElement; form?: HTMLElement } = {};
    const typed = (name: SignInField['name']): HTMLInputElement | null => {
        const field = parts.form instanceof HTMLFormElement ? parts.form.elements.namedItem(name) : null;
        return field instanceof HTMLInputElement ? field : null;
    };
    const unsubscribe = flow.subscribe(() => {
        const before = view(), after = flow.snapshot();
        view.set(after);
        const step = before.challenge !== after.challenge;
        if (step || (before.busy && !after.busy))
            afterNextRender(() => {
                if (step) parts.title?.focus();
                else typed(after.challenge ? 'code' : 'username')?.focus();
            }, { injector });
    });
    inject(DestroyRef).onDestroy(() => {
        unsubscribe();
        flow.cancel();
    });
    const disabled = computed(() => view().busy);
    const invalid = computed(() => view().notice === 'refused');
    const field = (name: SignInField['name'], type: SignInField['type'], autocomplete: string, rules: Partial<SignInField> = {}): SignInField => ({
        name, type, autocomplete, inputmode: null, pattern: null, describedby: NOTICE_ID, disabled, invalid, ...rules,
    });
    return {
        step: computed(() => (view().challenge ? 'code' : 'credentials')),
        busy: disabled,
        notice: computed(() => {
            const { notice, delay } = view();
            return [notice && text[notice], delay === undefined ? '' : text.delay + ' ' + delay].filter(Boolean).join(' ');
        }),
        noticeId: NOTICE_ID,
        lifetime: computed(() => {
            const { lifetime } = view();
            return lifetime === undefined ? '' : text.lifetime + ' ' + lifetime;
        }),
        lifetimeId: LIFETIME_ID,
        fields: { ${['username', 'password', 'code'].map(field).join(', ')} },
        canResend: computed(() => ${signIn.resend ? 'view().challenge && !view().busy && !view().waiting' : 'false'}),
        resend: () => void flow.resend(),
        canCancel: computed(() => view().challenge || view().busy),
        cancel: () => flow.cancel(),
        submit: (event) => {
            event.preventDefault();
            const code = view().challenge;
            const value = (name: SignInField['name']) => typed(name)?.value ?? '';
            const result = code ? flow.verify(value('code')) : flow.login(value('username'), value('password'));
            const secret = typed(code ? 'code' : 'password');
            if (secret) secret.value = '';
            void result.then((path) => (path ? router.navigateByUrl(path, { replaceUrl: true }) : undefined));
        },
        attach: (part, element) => { parts[part] = element; },
    };
}

// À poser sur le titre : il prend le focus au changement d'étape.
@Directive({ selector: '[appSignInTitle]', host: { tabindex: '-1' } })
export class SignInTitle {
    readonly signIn = input.required<SignIn>({ alias: 'appSignInTitle' });
    constructor() {
        const { nativeElement } = inject<ElementRef<HTMLElement>>(ElementRef);
        afterNextRender(() => this.signIn().attach('title', nativeElement));
    }
}
// À poser sur le formulaire : envoi, sans jamais mettre la saisie dans l'adresse.
@Directive({ selector: 'form[appSignInForm]', host: { method: 'post', '(submit)': 'signIn().submit($event)' } })
export class SignInForm {
    readonly signIn = input.required<SignIn>({ alias: 'appSignInForm' });
    constructor() {
        const { nativeElement } = inject<ElementRef<HTMLElement>>(ElementRef);
        afterNextRender(() => this.signIn().attach('form', nativeElement));
    }
}
// À poser sur chaque champ : ses règles, son état et ce qui l'explique.
@Directive({
    selector: 'input[appSignInField]',
    host: {
        required: '',
        '[id]': "'sign-in-' + field().name",
        '[name]': 'field().name',
        '[type]': 'field().type',
        '[attr.autocomplete]': 'field().autocomplete',
        '[attr.inputmode]': 'field().inputmode',
        '[attr.pattern]': 'field().pattern',
        '[attr.aria-describedby]': 'field().describedby',
        '[attr.aria-invalid]': "field().invalid() ? 'true' : null",
        '[disabled]': 'field().disabled()',
    },
})
export class SignInInput {
    readonly field = input.required<SignInField>({ alias: 'appSignInField' });
}
`;
}

export const angularFrameEngine = (content) => ({
    'frame.ts': content.session ? sessionFrame(content) : plainFrame(content),
    ...(content.signIn ? { 'sign-in.ts': signInEngine(content) } : {}),
});
