// Menu de la session, rendu par chaque pile avec ses primitives natives.
// Groupe de menu, dans les deux piles : un bouton qui annonce son état, et une
// flèche dessinée à la couleur du texte, tournée quand le groupe est ouvert.
export const MENU_GROUP_STYLES = (
    button
) => `${button} { display: flex; align-items: center; justify-content: space-between; gap: .75rem; inline-size: 100%; min-block-size: 44px; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
        ${button}::after { content: ''; flex: none; inline-size: .5rem; block-size: .5rem; border-inline-end: 2px solid; border-block-end: 2px solid; transform: rotate(-45deg); }
        ${button}[aria-expanded='true']::after { transform: rotate(45deg); }`;

export function angularSessionMenu() {
    return `import { ChangeDetectionStrategy, Component, forwardRef, inject, input, linkedSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { holdsPage } from './session.projection';
import type { SessionMenuItem } from './session.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-session-menu',
    imports: [RouterLink, RouterLinkActive, forwardRef(() => ApplicationSessionMenu)],
    template: \`<ul>
        @for (item of items(); track item.id) {
            <li>
                @if (item.children.length) {
                    <button type="button" [attr.aria-expanded]="open(item)" [attr.aria-controls]="'session-menu-' + item.id" (click)="toggle(item)">{{ item.label }}</button>
                    <div [id]="'session-menu-' + item.id" [hidden]="!open(item)">
                        @if (item.path) { <a [routerLink]="item.path" routerLinkActive="active" ariaCurrentWhenActive="page">{{ item.label }}</a> }
                        <app-session-menu [items]="item.children" />
                    </div>
                } @else if (item.path) {
                    <a [routerLink]="item.path" routerLinkActive="active" ariaCurrentWhenActive="page">{{ item.label }}</a>
                }
            </li>
        }
    </ul>\`,
    styles: \`ul { list-style: none; padding-inline-start: .75rem; margin: 0; }
        a, button { display: block; padding: .75rem; overflow-wrap: anywhere; }
        ${MENU_GROUP_STYLES('button')}
        .active { font-weight: var(--socle-font-weight-bold); }\`,
})
export class ApplicationSessionMenu {
    readonly items = input.required<readonly SessionMenuItem[]>();
    private readonly router = inject(Router);
    private readonly url = toSignal(this.router.events.pipe(filter((event) => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)), { initialValue: this.router.url });
    // Le groupe de la page courante est ouvert ; le choix de la personne vaut
    // jusqu'à la navigation suivante.
    private readonly chosen = linkedSignal<string, Readonly<Record<string, boolean>>>({ source: this.url, computation: () => ({}) });
    open(item: SessionMenuItem): boolean { return this.chosen()[item.id] ?? holdsPage(item, this.url()); }
    toggle(item: SessionMenuItem): void {
        const open = !this.open(item);
        this.chosen.update((chosen) => ({ ...chosen, [item.id]: open }));
    }
}
`;
}

export function reactSessionMenu() {
    return `import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { holdsPage } from './session.projection';
import type { SessionMenuItem } from './session.types';

// Le groupe de la page courante est ouvert ; le choix de la personne vaut
// jusqu'à la navigation suivante, qui renouvelle la clé du groupe.
function SessionMenuGroup({ item, page }: { readonly item: SessionMenuItem; readonly page: string }) {
    const [open, setOpen] = useState(() => holdsPage(item, page));
    const id = 'session-menu-' + item.id;
    return (
        <>
            <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{item.label}</button>
            <div id={id} hidden={!open}>
                {item.path ? <NavLink to={item.path} end>{item.label}</NavLink> : null}
                <SessionMenu items={item.children} />
            </div>
        </>
    );
}

export function SessionMenu({ items }: { readonly items: readonly SessionMenuItem[] }) {
    const { pathname } = useLocation();
    return (
        <ul className="session-menu">
            {items.map((item) => (
                <li key={item.id}>
                    {item.children.length ? (
                        <SessionMenuGroup key={pathname} item={item} page={pathname} />
                    ) : item.path ? (
                        <NavLink to={item.path} end>{item.label}</NavLink>
                    ) : null}
                </li>
            ))}
        </ul>
    );
}
`;
}
