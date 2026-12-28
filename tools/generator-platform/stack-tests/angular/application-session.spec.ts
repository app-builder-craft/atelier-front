/// <reference types="node" />

import { flushResponse } from '../../.stack-test-runtime/angular/application-session/observatory/flush-response';
import {
    HttpClient,
    provideHttpClient,
    withInterceptors,
} from '@angular/common/http';
import {
    HttpTestingController,
    type TestRequest,
    provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ProviderToken, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as observatory from '../../.stack-test-runtime/angular/application-session/observatory/fixture-runtime';
import * as equipment from '../../.stack-test-runtime/angular/application-session/equipment-hire/fixture-runtime';

type SessionPort = Pick<
    observatory.ApplicationSession,
    keyof observatory.ApplicationSession
>;
type FlushBody = Parameters<TestRequest['flush']>[0];

interface ApplicationTestRuntime {
    value: typeof observatory | typeof equipment;
    appType: Type<unknown>;
    sessionToken: ProviderToken<SessionPort>;
    fixture: { readonly wireResponse: FlushBody };
}

const runtimes: readonly ApplicationTestRuntime[] = [
    {
        value: observatory,
        appType: observatory.App,
        sessionToken: observatory.ApplicationSession,
        fixture: observatory.fixture,
    },
    {
        value: equipment,
        appType: equipment.App,
        sessionToken: equipment.ApplicationSession,
        fixture: equipment.fixture,
    },
];

for (const { value: runtime, appType, sessionToken, fixture } of runtimes) {
    describe(`coque Angular produite (jsdom, sans claim navigateur) : ${runtime.fixture.domain}`, () => {
        function configure() {
            TestBed.configureTestingModule({
                imports: [runtime.App],
                providers: [
                    runtime.provideColorScheme(),
                    provideHttpClient(
                        withInterceptors([
                            runtime.applicationSessionInterceptor,
                        ])
                    ),
                    provideHttpClientTesting(),
                    provideRouter(runtime.consumedRoutes),
                    {
                        provide: runtime.SESSION_ENDPOINTS,
                        useValue: [runtime.fixture.endpoint],
                    },
                    {
                        provide: runtime.APPLICATION_SESSION,
                        useExisting: runtime.ApplicationSession,
                    },
                ],
            });
            const component = TestBed.createComponent(appType);
            component.detectChanges();
            return {
                component,
                session: TestBed.inject(sessionToken),
                router: TestBed.inject(Router),
                http: TestBed.inject(HttpTestingController),
                client: TestBed.inject(HttpClient),
            };
        }
        afterEach(() => {
            TestBed.inject(HttpTestingController).verify();
            TestBed.resetTestingModule();
        });
        it('fiche saisie directement et droits vérifiés à la navigation', async () => {
            const { component, session, router } = configure();
            const result: Record<string, unknown> = structuredClone(
                runtime.fixture.sessionResult
            );
            const n = runtime.fixture.names;
            const subject = result[n.subject] as Record<string, unknown>;
            (subject[n.privacy] as Record<string, unknown>)[n.accepted] =
                'done';
            subject[n.rotate] = false;
            subject[n.permissions] = ['override', 'fiche.lire'];
            const establish = () =>
                session.establish(
                    runtime.SESSION_CONFIGURATION.producer,
                    result,
                    session.epoch()
                );
            await router.navigateByUrl('/fiche/42?ignored=1#section');
            expect(router.url).toBe('/enter');
            const target = establish();
            expect(target).toBe('/dashboard');
            await router.navigateByUrl(target);
            await router.navigateByUrl('/fiche/42');
            expect(router.url).toBe('/fiche/42');
            subject[n.permissions] = ['fiche.lire'];
            establish();
            component.detectChanges();
            await component.whenStable();
            expect(router.url).toBe('/fiche/42');
            await router.navigateByUrl('/fiche/43');
            expect(router.url).toBe('/dashboard');
        });
        it('les vraies gardes redirigent sans session et respectent les étapes ordonnées', async () => {
            const { component, session, router } = configure();
            await router.navigateByUrl('/catalogue');
            expect(router.url).toBe('/enter');
            // Le cadre de l'application arrive à la demande (ADR 0118).
            await component.whenStable();
            component.detectChanges();
            expect(
                component.nativeElement.querySelector('main#app-main')
            ).not.toBeNull();
            // L'adresse affichée, jamais un fragment seul : il partirait de `<base>`.
            expect(
                component.nativeElement.querySelector('a').getAttribute('href')
            ).toBe(new URL('#app-main', document.location.href).href);
            session.establish(
                runtime.SESSION_CONFIGURATION.producer,
                runtime.fixture.sessionResult,
                session.epoch()
            );
            await router.navigateByUrl('/catalogue');
            expect(router.url).toBe(
                runtime.fixture.domain === 'observatory' ? '/agree' : '/rotate'
            );
            const stage = runtime.SESSION_CONFIGURATION.stages[0];
            session.complete(
                stage.id,
                stage.completion.producer,
                runtime.fixture.commandResult,
                session.epoch()
            );
            await router.navigateByUrl('/catalogue');
            expect(router.url).toBe(
                runtime.fixture.domain === 'observatory' ? '/rotate' : '/enter'
            );
        });
        it('le cadre retrouve l’espacement dès le démarrage et garde les couleurs', () => {
            const key = 'socle-space-v1';
            const color = 'socle-color-scheme-v1';
            localStorage.setItem(key, 'compact');
            localStorage.setItem(color, 'dark');
            try {
                configure();
                const frame = TestBed.inject<
                    Pick<
                        observatory.ApplicationFrame,
                        'scheme' | 'spacing' | 'setSpacing'
                    >
                >(runtime.ApplicationFrame);
                expect(frame.spacing()).toBe('compact');
                expect(document.documentElement.dataset['socleSpacing']).toBe(
                    'compact'
                );
                frame.setSpacing('comfortable');
                expect(frame.spacing()).toBe('comfortable');
                expect(document.documentElement.dataset['socleSpacing']).toBe(
                    'comfortable'
                );
                expect(localStorage.getItem(key)).toBe('comfortable');
                expect(localStorage.getItem(color)).toBe('dark');
                expect(frame.scheme()).toBe('dark');
            } finally {
                localStorage.removeItem(key);
                localStorage.removeItem(color);
            }
        });
        it('menu filtré, clavier Escape, focus rendu et déconnexion dans la coque réelle', async ({
            onTestFinished,
        }) => {
            // Les requêtes CSS de jsdom 31 lisent la taille interne de l’écran.
            // Régler le téléphone avant le montage pour que le vrai CSS s’applique.
            const require = process
                .getBuiltinModule('node:module')
                .createRequire(import.meta.url);
            const environment: {
                getScreenSize(): { width: number; height: number };
            } = require('jsdom/lib/jsdom/living/window/environment.js');
            const screenSize = vi
                .spyOn(environment, 'getScreenSize')
                .mockReturnValue({
                    width: 390,
                    height: 844,
                });
            onTestFinished(() => {
                screenSize.mockRestore();
            });
            const { component, session, router } = configure();
            const result: Record<string, unknown> = structuredClone(
                runtime.fixture.sessionResult
            );
            const subject = result[runtime.fixture.names.subject] as Record<
                string,
                unknown
            >;
            (subject[runtime.fixture.names.privacy] as Record<string, unknown>)[
                runtime.fixture.names.accepted
            ] = 'server-date';
            subject[runtime.fixture.names.rotate] = false;
            session.establish(
                runtime.SESSION_CONFIGURATION.producer,
                result,
                session.epoch()
            );
            await router.navigateByUrl('/dashboard');
            component.detectChanges();
            await component.whenStable();
            const root = component.nativeElement as HTMLElement;
            expect(
                [...root.querySelectorAll('#application-navigation a')].map(
                    (link) => link.getAttribute('href')
                )
            ).toEqual(['/catalogue']);
            expect(root.textContent).not.toContain('Restricted');
            const toggle = root.querySelector<HTMLButtonElement>(
                'button[aria-controls="application-navigation"]'
            );
            expect(toggle).not.toBeNull();
            if (!toggle) throw new Error('Missing navigation toggle');
            const navigation = root.querySelector<HTMLElement>(
                '#application-navigation'
            );
            expect(navigation).not.toBeNull();
            if (!navigation) throw new Error('Missing navigation');
            expect(navigation.isConnected).toBe(true);
            const view = navigation.ownerDocument.defaultView;
            expect(view).not.toBeNull();
            if (!view) throw new Error('Missing document view');
            expect(view.innerWidth).toBe(390);
            expect(view.getComputedStyle(toggle).display).not.toBe('none');
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(view.getComputedStyle(navigation).display).toBe('none');
            toggle.click();
            component.detectChanges();
            await component.whenStable();
            expect(toggle.getAttribute('aria-expanded')).toBe('true');
            const style = view.getComputedStyle(navigation);
            expect(style.display).not.toBe('none');
            expect(style.visibility).not.toBe('hidden');
            const catalogueLink = navigation.querySelector<HTMLAnchorElement>(
                'a[href="/catalogue"]'
            );
            expect(catalogueLink).not.toBeNull();
            if (!catalogueLink) throw new Error('Missing catalogue link');
            // Le groupe qui ne contient pas la page courante est fermé.
            const group = navigation.querySelector<HTMLButtonElement>(
                'button[aria-expanded]'
            );
            if (!group) throw new Error('Missing menu group');
            const panel = navigation.querySelector<HTMLElement>(
                '#' + group.getAttribute('aria-controls')
            );
            expect(group.getAttribute('aria-expanded')).toBe('false');
            expect(panel?.hidden).toBe(true);
            group.click();
            component.detectChanges();
            expect(group.getAttribute('aria-expanded')).toBe('true');
            expect(panel?.hidden).toBe(false);
            catalogueLink.focus();
            expect(document.activeElement).toBe(catalogueLink);
            const routeBeforeEscape = router.url;
            catalogueLink.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            );
            component.detectChanges();
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(document.activeElement).toBe(toggle);
            expect(view.getComputedStyle(navigation).display).toBe('none');
            expect(router.url).toBe(routeBeforeEscape);
            const logout = [...root.querySelectorAll('button')].find((button) =>
                button.textContent?.includes('Se déconnecter')
            );
            expect(logout).toBeDefined();
            if (!logout) throw new Error('Missing logout button');
            logout.click();
            await component.whenStable();
            component.detectChanges();
            expect(session.connected()).toBe(false);
            expect(router.url).toBe('/enter');
            expect(root.querySelector('#application-navigation')).toBeNull();
        });
        it('Bearer borné, 403 conservé, 401 courant effacé une fois et réponses anciennes ignorées', async () => {
            const { session, http, client } = configure();
            session.establish(
                runtime.SESSION_CONFIGURATION.producer,
                runtime.fixture.sessionResult,
                session.epoch()
            );
            const url =
                runtime.fixture.endpoint.base_url +
                runtime.fixture.operations.catalogue;
            const manual = firstValueFrom(client.get(url));
            const identical = http.expectOne(url);
            expect(identical.request.headers.has('Authorization')).toBe(false);
            flushResponse(identical, {});
            await manual;
            const forbidden = firstValueFrom(
                client.get(
                    url,
                    runtime.declared(runtime.fixture.operations.catalogue)
                )
            );
            flushResponse(
                http.expectOne(url),
                {},
                { status: 403, statusText: 'Forbidden' }
            );
            await expect(forbidden).rejects.toThrow();
            expect(session.connected()).toBe(true);
            const old = firstValueFrom(
                client.get(
                    url,
                    runtime.declared(runtime.fixture.operations.catalogue)
                )
            );
            const fresh = firstValueFrom(
                client.get(
                    url,
                    runtime.declared(runtime.fixture.operations.catalogue)
                )
            );
            const requests = http.match(url);
            for (const request of requests) {
                expect(request.request.headers.get('Authorization')).toBe(
                    'Bearer fixture-token-value'
                );
                expect(request.request.redirect).toBe('error');
                expect(request.request.cache).toBe('no-store');
            }
            const epoch = session.epoch();
            flushResponse(
                requests[1],
                {},
                { status: 401, statusText: 'Unauthorized' }
            );
            await expect(fresh).rejects.toThrow();
            expect(session.epoch()).toBe(epoch + 1);
            flushResponse(requests[0], { secret: 'SENTINEL_PRIVATE_RESPONSE' });
            await expect(old).rejects.toThrow(
                'La session ne peut pas être utilisée.'
            );
            expect(session.epoch()).toBe(epoch + 1);
            const external = firstValueFrom(
                client.get('https://other.example/api/items')
            );
            const request = http.expectOne('https://other.example/api/items');
            expect(request.request.headers.has('Authorization')).toBe(false);
            flushResponse(request, []);
            await external;
        });
        it('parcours DOM consommé : formulaires, reconnexion, tableau de bord puis vraie composition catalogue', async () => {
            const { component, router, http, session } = configure();
            const root = component.nativeElement as HTMLElement;
            const fixtureHosts: Readonly<Record<string, string>> = {
                '/enter': 'app-fixture-enter',
                '/agree': 'app-fixture-agree',
                '/rotate': 'app-fixture-rotate',
                '/catalogue': 'app-fixture-catalogue',
            };
            const consumedHosts = new Set<string>();
            const send = (values: Readonly<Record<string, string>>) => {
                component.detectChanges();
                for (const [name, value] of Object.entries(values)) {
                    const input = root.querySelector<HTMLInputElement>(
                        `input[name="${name}"]`
                    );
                    expect(input).not.toBeNull();
                    if (!input) throw new Error('Missing input control');
                    input.value = value;
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                }
                const form = root.querySelector('form');
                expect(form).not.toBeNull();
                if (!form) throw new Error('Missing form');
                const expectedHost = fixtureHosts[router.url];
                expect(expectedHost).toBeDefined();
                if (!expectedHost)
                    throw new Error('Missing fixture host route');
                const host = root.querySelector<HTMLElement>(expectedHost);
                expect(host).not.toBeNull();
                if (!host) throw new Error('Missing consumed fixture host');
                expect(form.closest(expectedHost)).toBe(host);
                consumedHosts.add(expectedHost);
                form.dispatchEvent(
                    new Event('submit', { bubbles: true, cancelable: true })
                );
            };
            const login = async (wire: FlushBody) => {
                await router.navigateByUrl('/enter');
                component.detectChanges();
                send(runtime.fixture.enterInput);
                expect(session.connected()).toBe(false);
                flushResponse(
                    http.expectOne(
                        runtime.fixture.endpoint.base_url +
                            runtime.fixture.operations.enter
                    ),
                    wire
                );
                await component.whenStable();
                component.detectChanges();
            };
            await login(fixture.wireResponse);
            for (const stage of runtime.SESSION_CONFIGURATION.stages) {
                if (!session.connected()) {
                    const result: Record<string, unknown> = structuredClone(
                        runtime.fixture.sessionResult
                    );
                    (
                        result[runtime.fixture.names.subject] as Record<
                            string,
                            unknown
                        >
                    )[runtime.fixture.names.rotate] = false;
                    await login(result);
                }
                expect(session.stage()?.id).toBe(stage.id);
                send(
                    stage.id === 'review'
                        ? {}
                        : {
                              current_secret: 'old',
                              next_secret: 'new',
                              confirmation: 'new',
                          }
                );
                const request = http.expectOne(
                    runtime.fixture.endpoint.base_url +
                        (stage.id === 'review'
                            ? runtime.fixture.operations.agree
                            : runtime.fixture.operations.rotate)
                );
                flushResponse(request, runtime.fixture.commandResult);
                await component.whenStable();
                component.detectChanges();
                if (stage.id === 'renew')
                    expect(session.connected()).toBe(false);
            }
            session.clear();
            const final: Record<string, unknown> = structuredClone(
                runtime.fixture.sessionResult
            );
            const subject = final[runtime.fixture.names.subject] as Record<
                string,
                unknown
            >;
            subject[runtime.fixture.names.rotate] = false;
            (subject[runtime.fixture.names.privacy] as Record<string, unknown>)[
                runtime.fixture.names.accepted
            ] = 'server-date';
            await login(
                runtime.fixture.domain === 'observatory'
                    ? { error: false, message: 'OK', payload: final }
                    : final
            );
            expect(router.url).toBe('/dashboard');
            expect(root.textContent).not.toContain('fixture-token-value');
            await router.navigateByUrl('/catalogue');
            component.detectChanges();
            TestBed.tick();
            const request = http.expectOne(
                runtime.fixture.endpoint.base_url +
                    runtime.fixture.operations.catalogue
            );
            expect(request.request.headers.get('Authorization')).toBe(
                'Bearer fixture-token-value'
            );
            // X5 C6 (B) : liste ou page, selon la forme publiée au runtime.
            const rows = [
                {
                    id: '5d1565bc-9afd-4f8c-b186-709b887b985c',
                    label: 'Observed fixture row',
                },
            ];
            const read = runtime.fixture.catalogueRead;
            flushResponse(request, {
                [runtime.fixture.names.error]: false,
                [runtime.fixture.names.message]: 'OK',
                data: read.page
                    ? {
                          [read.page.items]: rows,
                          [read.page.currentPage]: 1,
                          [read.page.lastPage]: 1,
                          [read.page.pageSize]: 20,
                          [read.page.totalItems]: rows.length,
                      }
                    : rows,
            });
            await component.whenStable();
            component.detectChanges();
            expect(root.textContent).toContain('Observed fixture row');
            const catalogueHost = root.querySelector<HTMLElement>(
                'app-fixture-catalogue'
            );
            expect(catalogueHost).not.toBeNull();
            if (!catalogueHost)
                throw new Error('Missing catalogue fixture host');
            expect(catalogueHost.textContent).toContain('Observed fixture row');
            consumedHosts.add('app-fixture-catalogue');
            expect([...consumedHosts].sort()).toEqual(
                [
                    'app-fixture-enter',
                    'app-fixture-agree',
                    'app-fixture-rotate',
                    'app-fixture-catalogue',
                ].sort()
            );
        });
        it('une nouvelle injection ne récupère aucun jeton après un rechargement', () => {
            const { session } = configure();
            expect(session.connected()).toBe(false);
            expect(session.nextPath()).toBe('/enter');
            expect(runtime.fixture.networkVerified).toBe(false);
        });
    });
}
