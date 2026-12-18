// Lot 2, commit 8 : lectures étendues de l'entité, sur les deux produits de
// session, rendues comme la publication extérieure les publie. Fiche par
// identifiant (résultat objet), liste par paramètre de chemin et de requête,
// page désignée par pointeurs ; Bearer de la session à l'adresse instanciée
// (décision T-C2) ; une valeur de chemin refusée par R0 n'émet aucune
// requête.
import { flushResponse } from '../../.stack-test-runtime/angular/application-session/observatory/flush-response';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
    HttpTestingController,
    provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ProviderToken } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import * as observatory from '../../.stack-test-runtime/angular/application-session/observatory/fixture-runtime';
import * as equipment from '../../.stack-test-runtime/angular/application-session/equipment-hire/fixture-runtime';

type Runtime = typeof observatory | typeof equipment;
interface SessionPort {
    epoch(): number;
    establish(producer: unknown, result: unknown, epoch: number): string;
}
interface ReadPort {
    load(input?: object): void;
    state(): string;
    error(): unknown;
}
interface RecordPort extends ReadPort {
    record(): unknown;
}
interface ListPort extends ReadPort {
    items(): readonly unknown[];
}
interface PagePort extends ListPort {
    pagination(): unknown;
}
interface EnvelopeShape {
    readonly kind: string;
    readonly error_field?: string;
    readonly message_field?: string;
    readonly data_field?: string;
}
// Ce que la spec lit d'une lecture : les types littéraux des deux runtimes
// diffèrent (n-uplets, enveloppes), aucun n'est assignable à l'autre.
interface ReadShape {
    readonly path: string;
    readonly parameters: readonly {
        readonly name: string;
        readonly in: string;
        readonly source_field: string;
    }[];
    readonly envelope: EnvelopeShape;
    readonly read: readonly { readonly name: string }[];
}

const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';
// Corps de succès de chaque lecture, par domaine (fixture neutre).
const BODIES = {
    observatory: {
        inspect: {
            id: UUID,
            label: 'Main mirror',
            aperture: 12.5,
            mode: 'survey',
            calibrated_on: '2000-02-29',
            commissioned_at: '2024-03-01T23:59:59Z',
            active: true,
            legacy: null,
            revision: 3,
        },
        browse: [
            {
                at: '2024-01-01T00:00:00Z',
                value: 4.5,
                flagged: false,
                unit: 'lux',
            },
        ],
        history: {
            entries: [{ at: '2024-01-01T00:00:00Z', message: 'ok', level: 1 }],
            paging: { page: 1, pages: 3, size: 1, count: 3 },
        },
    },
    'equipment-hire': {
        inspect: {
            ref: 7,
            returned: false,
            starts_at: '2025-12-31T00:00:00Z',
            ends_on: null,
            deposit: 99.5,
            code: UUID,
            extras: null,
        },
        browse: [{ ref: 1, label: 'Ladder', active: true }],
        history: {
            data: [{ ref: 1, label: 'Ladder', active: true }],
            meta: { current_page: 2, last_page: 2, per_page: 1, total: 2 },
        },
    },
} as const;

function wrap(envelope: EnvelopeShape, body: object): object {
    return envelope.kind === 'object' &&
        envelope.error_field &&
        envelope.message_field &&
        envelope.data_field
        ? {
              [envelope.error_field]: false,
              [envelope.message_field]: 'OK',
              [envelope.data_field]: body,
          }
        : body;
}

for (const runtime of [observatory, equipment] as readonly Runtime[]) {
    const domain = runtime.fixture.domain;
    const reads = runtime.fixture.entityReads as unknown as Readonly<
        Record<'inspect' | 'browse' | 'history', ReadShape>
    >;
    const bodies = BODIES[domain];
    const base = runtime.fixture.endpoint.base_url;
    describe(`lectures de l'entité : ${domain}`, () => {
        function configure() {
            TestBed.configureTestingModule({
                providers: [
                    provideHttpClient(
                        withInterceptors([
                            runtime.applicationSessionInterceptor,
                        ])
                    ),
                    provideHttpClientTesting(),
                    {
                        provide: runtime.SESSION_ENDPOINTS,
                        useValue: [runtime.fixture.endpoint],
                    },
                    {
                        provide: runtime.APPLICATION_SESSION,
                        useExisting: runtime.ApplicationSession,
                    },
                    runtime.InspectReadSource,
                    runtime.InspectReadFacade,
                    runtime.BrowseReadSource,
                    runtime.BrowseReadFacade,
                    runtime.HistoryReadSource,
                    runtime.HistoryReadFacade,
                ],
            });
            const session = TestBed.inject(
                runtime.ApplicationSession as unknown as ProviderToken<SessionPort>
            );
            session.establish(
                runtime.SESSION_CONFIGURATION.producer,
                runtime.fixture.sessionResult,
                session.epoch()
            );
            return TestBed.inject(HttpTestingController);
        }
        const facade = <T>(token: unknown) =>
            TestBed.inject(token as ProviderToken<T>);
        const settle = async () => {
            TestBed.tick();
            await new Promise((resolve) => setTimeout(resolve));
            TestBed.tick();
        };
        afterEach(() => {
            TestBed.inject(HttpTestingController).verify();
            TestBed.resetTestingModule();
        });

        it('fiche : adresse instanciée, Bearer, enregistrement gelé', async () => {
            const http = configure();
            const read = facade<RecordPort>(runtime.InspectReadFacade);
            const [parameter] = reads.inspect.parameters;
            const value = domain === 'observatory' ? UUID : 7;
            read.load({ [parameter.source_field]: value });
            await settle();
            const request = http.expectOne(
                base +
                    reads.inspect.path.replace(
                        `{${parameter.name}}`,
                        encodeURIComponent(String(value))
                    )
            );
            expect(request.request.headers.get('Authorization')).toBe(
                'Bearer fixture-token-value'
            );
            flushResponse(
                request,
                wrap(reads.inspect.envelope, bodies.inspect)
            );
            await settle();
            expect(read.state()).toBe('success');
            const record = read.record() as Readonly<Record<string, unknown>>;
            expect(Object.isFrozen(record)).toBe(true);
            expect(Object.keys(record).sort()).toEqual(
                reads.inspect.read.map((field) => field.name).sort()
            );
        });

        it('liste : chemin et requête encodés, Bearer ; une valeur refusée par R0 n’émet aucune requête', async () => {
            const http = configure();
            const read = facade<ListPort>(runtime.BrowseReadFacade);
            const [path, query] = reads.browse.parameters;
            const queryValue = domain === 'observatory' ? 5 : true;
            read.load({
                [path.source_field]: 'a b+c',
                [query.source_field]: queryValue,
            });
            await settle();
            const request = http.expectOne(
                (candidate) =>
                    candidate.url ===
                    base +
                        reads.browse.path.replace(
                            `{${path.name}}`,
                            encodeURIComponent('a b+c')
                        )
            );
            expect(request.request.params.get(query.name)).toBe(
                String(queryValue)
            );
            expect(request.request.headers.get('Authorization')).toBe(
                'Bearer fixture-token-value'
            );
            flushResponse(request, wrap(reads.browse.envelope, bodies.browse));
            await settle();
            expect(read.state()).toBe('success');
            expect(read.items().length).toBe(1);
            for (const refused of ['..', '.', 'a/b', '50%', '；']) {
                read.load({ [path.source_field]: refused });
                await settle();
                http.expectNone(() => true);
                expect(read.state(), refused).toBe('error');
            }
        });

        it('page désignée : lignes et méta lues aux pointeurs', async () => {
            const http = configure();
            const read = facade<PagePort>(runtime.HistoryReadFacade);
            const input = Object.fromEntries(
                reads.history.parameters
                    .filter((entry) => entry.in === 'path')
                    .map((entry) => [entry.source_field, UUID])
            );
            read.load(input);
            await settle();
            const request = http.expectOne(() => true);
            expect(request.request.headers.get('Authorization')).toBe(
                'Bearer fixture-token-value'
            );
            flushResponse(
                request,
                wrap(reads.history.envelope, bodies.history)
            );
            await settle();
            expect(read.state()).toBe('success');
            expect(read.items().length).toBe(1);
            expect(read.pagination()).toEqual(
                domain === 'observatory'
                    ? {
                          currentPage: 1,
                          lastPage: 3,
                          pageSize: 1,
                          totalItems: 3,
                      }
                    : {
                          currentPage: 2,
                          lastPage: 2,
                          pageSize: 1,
                          totalItems: 2,
                      }
            );
        });
    });
}
