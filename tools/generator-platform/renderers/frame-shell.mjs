// Coque d'une application extérieure (interface libre) : elle monte le cadre
// de l'application autour des pages gardées, et ne dessine que ses deux écrans
// scellés, le démarrage et « page non chargée ». Si le cadre manque ou lève une
// erreur, la personne peut réessayer et se déconnecter. Une page n'est jamais
// montrée hors du cadre, donc jamais hors de la garde.
import { SOCLE_MESSAGES } from '../core/socle-messages.mjs';
import { bootMarkup } from './boot-screen-renderer.mjs';
import { pageFailureFiles } from './page-load-failure.mjs';

const marked = (id, { description, source } = SOCLE_MESSAGES[id]) =>
    `i18n="${description}@@${id}">${source}`;
const FAILED = 'socle.page.failed';
const RETRY = 'socle.page.retry';

function angularShell(content, files, { coque, pages }) {
    const boot = bootMarkup(files);
    const missing = '<app-frame-failure [failure]="failure" />';
    return {
        ...pageFailureFiles('angular-pwa'),
        'src/app/app.ts': `import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { CadreComponent } from '${pages}';
import { ApplicationFrame } from '${coque}';
import { FrameFailure } from './frame-failure';
import { PageError } from './page-error';
import { pageFailure } from './page-failure';

@Component({
    selector: 'app-root',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [RouterOutlet, CadreComponent, FrameFailure, PageError],
    // Les limites d'erreur sont DANS le bloc différé : dehors, une erreur levée
    // à la création du cadre leur échappe et l'écran reste blanc. Une limite par
    // étage : une page fautive ne fait pas tomber le cadre.
    template: \`@defer (on immediate) {
        @boundary {
            <app-cadre>
                @boundary {
                    @if (failure.url(); as url) {
                        <div class="page-failure" role="alert">
                            @if (outlet.isActivated) { <p ${marked(FAILED)}</p> } @else { <h1 ${marked(FAILED)}</h1> }
                            <button type="button" (click)="failure.reload(url)" ${marked(RETRY)}</button>
                        </div>
                    }
                    <router-outlet #outlet="outlet" />
                } @error { <app-page-error [reset]="$reset" /> }
            </app-cadre>
        } @error { ${missing} }
    } @placeholder { ${boot} } @error { ${missing} }\`,
    styles: \`:host { display: block; min-inline-size: 0; }\`,
})
export class App {
    protected readonly failure = pageFailure();
    // Le moteur naît avec la coque, avant le cadre et sans lui.
    protected readonly frame = inject(ApplicationFrame);
}
`,
        'src/app/page-error.ts': `import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

// Page en erreur au rendu : le message prend sa place dans le cadre, jusqu'à la
// navigation suivante.
@Component({
    selector: 'app-page-error',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: \`<div class="page-failure" role="alert"><h1 ${marked(FAILED)}</h1><button type="button" (click)="reload()" ${marked(RETRY)}</button></div>\`,
})
export class PageError {
    readonly reset = input.required<() => void>();
    private readonly document = inject(DOCUMENT);
    constructor() {
        inject(Router).events.pipe(filter((event) => event instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => this.reset()());
    }
    protected reload(): void { this.document.location.reload(); }
}
`,
        'src/app/frame-failure.ts': content.session
            ? `import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { ApplicationFrame, FrameContent } from '${coque}';
import type { PageFailure } from './page-failure';

// Filet : cadre absent ou en erreur. La personne peut réessayer, ou fermer sa
// session.
@Component({
    selector: 'app-frame-failure',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FrameContent],
    template: \`<main #content appFrameContent>
        <p role="status">{{ frame.notice() }}</p>
        <div class="page-failure" role="alert">
            <h1 ${marked(FAILED)}</h1>
            <button type="button" (click)="reload()" ${marked(RETRY)}</button>
        </div>
        @if (frame.connected()) {
            <div class="page-failure"><button type="button" [attr.aria-disabled]="frame.signingOut()" (click)="leave()" ${marked('app.logout', { description: 'Bouton de déconnexion', source: content.logout })}</button></div>
        }
    </main>\`,
})
export class FrameFailure {
    readonly failure = input.required<PageFailure>();
    protected readonly frame = inject(ApplicationFrame);
    private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');
    private readonly document = inject(DOCUMENT);
    protected reload(): void {
        const url = this.failure().url();
        if (url === null) this.document.location.reload();
        else this.failure().reload(url);
    }
    protected async leave(): Promise<void> {
        await this.frame.signOut();
        this.content().nativeElement.focus();
    }
}
`
            : `import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { PageFailure } from './page-failure';

// Filet : cadre absent ou en erreur. La personne peut réessayer.
@Component({
    selector: 'app-frame-failure',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: \`<main tabindex="-1"><div class="page-failure" role="alert"><h1 ${marked(FAILED)}</h1><button type="button" (click)="reload()" ${marked(RETRY)}</button></div></main>\`,
})
export class FrameFailure {
    readonly failure = input.required<PageFailure>();
    private readonly document = inject(DOCUMENT);
    protected reload(): void {
        const url = this.failure().url();
        if (url === null) this.document.location.reload();
        else this.failure().reload(url);
    }
}
`,
    };
}

function reactShell(content, files, { coque, pages }) {
    const alert = `<div className="page-failure" role="alert"><h1>{m['${FAILED}']()}</h1><button type="button" onClick={() => window.location.reload()}>{m['${RETRY}']()}</button></div>`;
    return {
        ...pageFailureFiles('react-spa', coque),
        'src/app/app.tsx': `import { lazy, Suspense } from 'react';
import { FrameProvider } from '${coque}';
import { AppRoutes } from './app.routes';
import { BootScreen } from './boot-screen';
import { FrameFailure } from './frame-failure';
import { PageFailure } from './page-failure';

const Cadre = lazy(() =>
    import('${pages}').then((module) => module.cadre()).then((Cadre) => ({ default: Cadre }))
);

export function App() {
    return (
        <FrameProvider>
            <FrameFailure>
                <Suspense fallback={<BootScreen />}>
                    <Cadre>
                        <PageFailure>
                            <AppRoutes />
                        </PageFailure>
                    </Cadre>
                </Suspense>
            </FrameFailure>
        </FrameProvider>
    );
}
`,
        'src/app/boot-screen.tsx': `// L'écran de démarrage du document, gardé jusqu'à l'arrivée du cadre.
export function BootScreen() {
    return (
        ${bootMarkup(files).replaceAll('class=', 'className=').replaceAll('srcset=', 'srcSet=').replaceAll('aria-hidden="true"', 'aria-hidden')}
    );
}
`,
        'src/app/frame-failure.tsx': `import { Component, type ReactNode } from 'react';
import { m${content.session ? ', useFrame' : ''} } from '${coque}';

// Filet : cadre absent ou en erreur. La personne peut réessayer${content.session ? ', ou fermer sa\n// session' : ''}.
function Fallback() {
${
    content.session
        ? `    const { connected, content, notice, signingOut, signOut } = useFrame();
    return (
        <main {...content}>
            <p role="status">{notice}</p>
            ${alert}
            {connected && (
                <div className="page-failure"><button type="button" aria-disabled={signingOut} onClick={() => void signOut()}>{m['app.logout']()}</button></div>
            )}
        </main>
    );`
        : `    return <main tabIndex={-1}>${alert}</main>;`
}
}

export class FrameFailure extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
    override state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    override render(): ReactNode {
        return this.state.failed ? <Fallback /> : this.props.children;
    }
}
`,
    };
}

export const frameShell = (profile, content, files, aliases) =>
    (profile === 'angular-pwa' ? angularShell : reactShell)(
        content,
        files,
        aliases
    );
