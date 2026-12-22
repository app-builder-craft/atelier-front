// Page qui ne se charge pas, dans les coques extérieures. Chaque page est un
// module demandé au moment d'y aller. Si le réseau coupe ou change à cet
// instant, le module manque : Angular laissait une zone vide sans un mot,
// React retirait tout l'écran. La coque affiche maintenant un message et un
// bouton, retirés à la navigation suivante. Mécanismes natifs : événements du
// routeur Angular, frontière d'erreur React. Aucun nouvel essai automatique.
// Le bouton recharge le document, car React et certains navigateurs gardent en
// mémoire l'échec du module. Un lien ne suffirait pas : vers l'adresse courante
// avec un fragment (`#bas`), le navigateur ne recharge rien.
import { replaceExactly, replaceSequence } from './replace-exactly.mjs';
import { SOCLE_MESSAGES } from '../core/socle-messages.mjs';
import { socleCoqueAlias } from '../core/socle-names.mjs';

const FAILED = 'socle.page.failed';
const RETRY = 'socle.page.retry';

// Angular garde la page précédente, et ce que l'utilisateur y a saisi : le
// message vient au-dessus. Sans page affichée, il porte le titre de l'écran
// (axe-core, page-has-heading-one). Angular remet aussi l'adresse précédente :
// le bouton rétablit celle de la page demandée avant de recharger.
function wireAngular(files) {
    const marked = (id) =>
        `i18n="${SOCLE_MESSAGES[id].description}@@${id}">${SOCLE_MESSAGES[id].source}`;
    files['src/app/page-failure.ts'] =
        `import { DOCUMENT, Location } from '@angular/common';
import { inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationError, NavigationStart, Router } from '@angular/router';
import { filter, map } from 'rxjs';

export interface PageFailure {
    /** Page que la dernière navigation n'a pas pu charger, jusqu'à la suivante. */
    readonly url: Signal<string | null>;
    reload(url: string): void;
}

export function pageFailure(): PageFailure {
    const location = inject(Location);
    const document = inject(DOCUMENT);
    const url = toSignal(
        inject(Router).events.pipe(
            filter((event) => event instanceof NavigationStart || event instanceof NavigationError),
            map((event) => (event instanceof NavigationError ? event.url : null))
        ),
        { initialValue: null }
    );
    return {
        url,
        reload: (target) => {
            location.go(target);
            document.location.reload();
        },
    };
}
`;
    const path = 'src/app/app.ts';
    files[path] =
        "import { pageFailure } from './page-failure';\n" +
        replaceSequence(files[path], [
            [
                '<router-outlet />',
                '@if (failure.url(); as url) { <div class="page-failure" role="alert">' +
                    `@if (outlet.isActivated) { <p ${marked(FAILED)}</p> } @else { <h1 ${marked(FAILED)}</h1> }` +
                    `<button type="button" (click)="failure.reload(url)" ${marked(RETRY)}</button></div> }<router-outlet #outlet="outlet" />`,
            ],
            [
                'export class App {',
                'export class App {\n    readonly failure = pageFailure();\n',
            ],
        ]);
}

// React garde l'adresse de la page demandée : recharger suffit.
function wireReact(files, app) {
    files['src/app/page-failure.tsx'] =
        `import { Component, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { m } from '${socleCoqueAlias(app)}';

interface BoundaryProps {
    readonly navigation: string;
    readonly children: ReactNode;
}
interface BoundaryState {
    readonly navigation: string;
    readonly failed: boolean;
}

// Module de page absent ou page en erreur : le message prend la place de la
// page, jusqu'à la navigation suivante.
class Boundary extends Component<BoundaryProps, BoundaryState> {
    override state: BoundaryState = { navigation: this.props.navigation, failed: false };
    static getDerivedStateFromError(): Partial<BoundaryState> {
        return { failed: true };
    }
    static getDerivedStateFromProps({ navigation }: BoundaryProps, state: BoundaryState): BoundaryState | null {
        return navigation === state.navigation ? null : { navigation, failed: false };
    }
    override render(): ReactNode {
        if (!this.state.failed) return this.props.children;
        return <div className="page-failure" role="alert"><h1>{m['${FAILED}']()}</h1><button type="button" onClick={() => window.location.reload()}>{m['${RETRY}']()}</button></div>;
    }
}

export function PageFailure({ children }: { children: ReactNode }) {
    return <Boundary navigation={useLocation().key}>{children}</Boundary>;
}
`;
    const path = 'src/app/app.tsx';
    files[path] =
        "import { PageFailure } from './page-failure';\n" +
        replaceExactly(
            files[path],
            '<AppRoutes />',
            '<PageFailure><AppRoutes /></PageFailure>'
        );
}

// Même taille que les boutons de l'en-tête, avec ou sans session.
export function wirePageLoadFailure(files, app, profile) {
    if (profile === 'angular-pwa') wireAngular(files);
    else wireReact(files, app);
    files['src/styles.scss'] +=
        '\n.page-failure button { min-block-size: 44px; padding: 0.5rem 0.75rem; }\n';
}
