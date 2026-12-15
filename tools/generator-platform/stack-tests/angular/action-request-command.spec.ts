// Lot 2, commit 7 : sources Angular des commandes sur une entité existante,
// rendues comme la publication extérieure les publie. Adresse instanciée du
// gabarit, paramètres de requête, corps aux noms du fil, entrée invalide sans
// requête, succès sans corps (204) décodé en `null`, réponse non conforme.
// Commit 7c (décision T-C2, ADR 0108) : règle R0 de la valeur d'un paramètre
// de chemin à l'entrée (refus sans requête) et Bearer de la session attaché
// à l'adresse instanciée de chaque commande protégée.
import {
    input,
    validateWideInput,
} from '../../.stack-test-runtime/angular/application-session/observatory/wide-command';
import { flushResponse } from '../../.stack-test-runtime/angular/application-session/observatory/flush-response';
import {
    HttpClient,
    HttpEventType,
    HttpHeaderResponse,
    provideHttpClient,
    withInterceptors,
} from '@angular/common/http';
import {
    HttpTestingController,
    provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ProviderToken } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import * as observatory from '../../.stack-test-runtime/angular/application-session/observatory/fixture-runtime';
import * as equipment from '../../.stack-test-runtime/angular/application-session/equipment-hire/fixture-runtime';

interface CommandPort {
    execute(input: unknown): Observable<unknown>;
}
interface Failure {
    readonly diagnostic: { readonly kind: string; readonly status: number };
}
type Runtime = typeof observatory | typeof equipment;
// Ce que lit `expectedUrl`, commun aux quatre commandes : leurs types
// littéraux (`as const`) diffèrent par la méthode, le statut et le n-uplet
// des paramètres, donc aucun n'est assignable au type d'un autre (TS2345 en
// CI, run 46324775506, quand le paramètre était typé sur « modifier »).
interface CommandAddress {
    readonly path: string;
    readonly parameters: readonly {
        readonly name: string;
        readonly in: string;
        readonly source_field: string;
    }[];
}

const runtimes: readonly Runtime[] = [observatory, equipment];
// Ce que la spec emploie de la session : les deux classes rendues ont des
// membres privés distincts, aucune n'est assignable à l'autre (même raison
// que `CommandAddress`).
interface SessionPort {
    epoch(): number;
    establish(producer: unknown, result: unknown, epoch: number): string;
}
function connect(runtime: Runtime): void {
    const session = TestBed.inject(
        runtime.ApplicationSession as unknown as ProviderToken<SessionPort>
    );
    session.establish(
        runtime.SESSION_CONFIGURATION.producer,
        runtime.fixture.sessionResult,
        session.epoch()
    );
}
type Role = 'modify' | 'remove' | 'archive' | 'refresh' | 'relocate';
const ROLES: readonly Role[] = [
    'modify',
    'remove',
    'archive',
    'refresh',
    'relocate',
];

function sourceToken(runtime: Runtime, role: Role) {
    const sources = {
        modify: runtime.ModifyEntitySource,
        remove: runtime.RemoveEntitySource,
        archive: runtime.ArchiveEntitySource,
        refresh: runtime.RefreshEntitySource,
        relocate: runtime.RelocateEntitySource,
    };
    return sources[role] as unknown as ProviderToken<CommandPort>;
}

// Valeurs refusées par la règle R0 (ADR 0108) et valeurs admises, ENCODÉES.
const REFUSED_PATH_VALUES = [
    '',
    '.',
    '..',
    'a/b',
    'a\\b',
    '50%',
    'a;b',
    'a\tb',
    'a\nb',
    '\u007f',
    '\ud800',
    '\uff0f',
    '\u2025',
    '\uff05',
    '\uff1b',
];
const ADMITTED_PATH_VALUES = [
    '+15550100123',
    'agent@example.test',
    'ZZ:999',
    "O'Brien",
    'réseau',
    'a b',
    '(1)*!',
];

// Adresse attendue : le gabarit du contrat, chaque segment lié encodé.
function expectedUrl(
    runtime: Runtime,
    command: CommandAddress,
    input: Readonly<Record<string, unknown>>
): string {
    let path: string = command.path;
    for (const parameter of command.parameters)
        if (parameter.in === 'path')
            path = path.replace(
                `{${parameter.name}}`,
                encodeURIComponent(String(input[parameter.source_field]))
            );
    return runtime.fixture.endpoint.base_url + path;
}

for (const runtime of runtimes) {
    describe(`commandes sur une entité existante : ${runtime.fixture.domain}`, () => {
        const commands = runtime.fixture.entityCommands;
        function configure(role: Role, withSession = false) {
            TestBed.configureTestingModule({
                providers: [
                    withSession
                        ? provideHttpClient(
                              withInterceptors([
                                  runtime.applicationSessionInterceptor,
                              ])
                          )
                        : provideHttpClient(),
                    provideHttpClientTesting(),
                    provideRouter(runtime.appRoutes),
                    {
                        provide: runtime.SESSION_ENDPOINTS,
                        useValue: [runtime.fixture.endpoint],
                    },
                    {
                        provide: runtime.APPLICATION_SESSION,
                        useExisting: runtime.ApplicationSession,
                    },
                    sourceToken(runtime, role),
                ],
            });
            return {
                source: TestBed.inject(sourceToken(runtime, role)),
                http: TestBed.inject(HttpTestingController),
            };
        }
        afterEach(() => {
            TestBed.inject(HttpTestingController).verify();
            TestBed.resetTestingModule();
        });

        it('modifier : gabarit instancié, requête et corps typés, résultat décodé', async () => {
            const command = commands.modify;
            const { source, http } = configure('modify');
            const input = command.sample as Readonly<Record<string, unknown>>;
            const pending = firstValueFrom(source.execute(input));
            const request = http.expectOne(
                (candidate) =>
                    candidate.method === command.method &&
                    candidate.url === expectedUrl(runtime, command, input)
            );
            for (const parameter of command.parameters)
                if (parameter.in === 'query')
                    expect(request.request.params.get(parameter.name)).toBe(
                        String(input[parameter.source_field])
                    );
            expect(request.request.body).toEqual(
                Object.fromEntries(
                    command.body.map((field) => [
                        field.wire,
                        input[field.input],
                    ])
                )
            );
            expect(request.request.headers.get('Content-Type')).toBe(
                'application/json'
            );
            const wire = Object.fromEntries(
                (command.wire ?? []).map((field) => [
                    field.name,
                    field.type.name === 'uuid'
                        ? '00000000-0000-4000-8000-000000000000'
                        : field.type.name === 'integer'
                          ? 3
                          : field.type.name === 'boolean'
                            ? true
                            : 'abc',
                ])
            );
            const envelope = command.envelope;
            flushResponse(
                request,
                envelope?.kind === 'object'
                    ? {
                          [envelope.error_field]: false,
                          [envelope.message_field]: 'OK',
                          [envelope.data_field]: wire,
                      }
                    : wire
            );
            const result = (await pending) as Readonly<Record<string, unknown>>;
            expect(Object.isFrozen(result)).toBe(true);
            expect({ ...result }).toEqual(
                Object.fromEntries(
                    (command.result ?? []).map((field) => [
                        field.name,
                        wire[field.source_field],
                    ])
                )
            );
        });

        it('modifier : entrée invalide, erreur sans requête', async () => {
            const command = commands.modify;
            const { source, http } = configure('modify');
            const [path] = command.parameters;
            const input = {
                ...(command.sample as Readonly<Record<string, unknown>>),
                [path.source_field]: 'pas un identifiant',
            };
            const failure = (await firstValueFrom(source.execute(input)).then(
                () => undefined,
                (error: unknown) => error
            )) as Failure | undefined;
            expect(failure?.diagnostic.kind).toBe('invalid-input');
            http.expectNone(() => true);
        });

        for (const role of [
            'remove',
            'archive',
            'refresh',
            'relocate',
        ] as const) {
            it(`${role} : succès sans corps (204) décodé en null`, async () => {
                const command = commands[role];
                const { source, http } = configure(role);
                const input = command.sample as Readonly<
                    Record<string, unknown>
                >;
                const pending = firstValueFrom(source.execute(input));
                const request = http.expectOne(
                    (candidate) =>
                        candidate.method === command.method &&
                        candidate.url === expectedUrl(runtime, command, input)
                );
                expect(request.request.body).toBeNull();
                for (const parameter of command.parameters)
                    if (parameter.in === 'query')
                        expect(request.request.params.get(parameter.name)).toBe(
                            String(input[parameter.source_field])
                        );
                flushResponse(request, null, {
                    status: 204,
                    statusText: 'No Content',
                });
                expect(await pending).toBeNull();
            });

            it(`${role} : corps à un 204, ou autre statut de succès, réponse invalide`, async () => {
                const command = commands[role];
                const { source, http } = configure(role);
                const input = command.sample as Readonly<
                    Record<string, unknown>
                >;
                for (const [status, body] of [
                    [204, { unexpected: true }],
                    [200, null],
                ] as const) {
                    const pending = firstValueFrom(source.execute(input)).then(
                        () => undefined,
                        (error: unknown) => error
                    );
                    flushResponse(
                        http.expectOne(
                            (candidate) =>
                                candidate.url ===
                                expectedUrl(runtime, command, input)
                        ),
                        body,
                        { status, statusText: 'Odd' }
                    );
                    const failure = (await pending) as Failure | undefined;
                    expect(failure?.diagnostic.kind).toBe('invalid-response');
                }
            });
        }

        it('déplacer : une valeur refusée par R0 est invalid-input, sans requête', async () => {
            const command = commands.relocate;
            const { source, http } = configure('relocate');
            for (const parameter of command.parameters)
                for (const value of REFUSED_PATH_VALUES) {
                    const input = {
                        ...(command.sample as Readonly<
                            Record<string, unknown>
                        >),
                        [parameter.source_field]: value,
                    };
                    const failure = (await firstValueFrom(
                        source.execute(input)
                    ).then(
                        () => undefined,
                        (error: unknown) => error
                    )) as Failure | undefined;
                    expect(
                        failure?.diagnostic.kind,
                        parameter.name + ' ' + JSON.stringify(value)
                    ).toBe('invalid-input');
                }
            http.expectNone(() => true);
        });

        it('déplacer : une valeur admise par R0 part encodée, avec le Bearer de la session', async () => {
            const command = commands.relocate;
            const { source, http } = configure('relocate', true);
            connect(runtime);
            for (const value of ADMITTED_PATH_VALUES) {
                const input = Object.fromEntries(
                    command.parameters.map((parameter) => [
                        parameter.source_field,
                        value,
                    ])
                );
                const pending = firstValueFrom(source.execute(input));
                const request = http.expectOne(
                    (candidate) =>
                        candidate.method === command.method &&
                        candidate.url === expectedUrl(runtime, command, input)
                );
                expect(request.request.url).toContain(
                    encodeURIComponent(value)
                );
                expect(request.request.headers.get('Authorization')).toBe(
                    'Bearer fixture-token-value'
                );
                flushResponse(request, null, {
                    status: 204,
                    statusText: 'No Content',
                });
                expect(await pending).toBeNull();
            }
        });

        it('chaque commande de l’entité, protégée, reçoit le Bearer à son adresse instanciée', async () => {
            for (const role of ROLES) {
                if (role !== ROLES[0]) {
                    TestBed.inject(HttpTestingController).verify();
                    TestBed.resetTestingModule();
                }
                const command = commands[role];
                const { source, http } = configure(role, true);
                connect(runtime);
                const input = command.sample as Readonly<
                    Record<string, unknown>
                >;
                const pending = firstValueFrom(source.execute(input)).then(
                    () => undefined,
                    () => undefined
                );
                const request = http.expectOne(
                    (candidate) =>
                        candidate.method === command.method &&
                        candidate.url === expectedUrl(runtime, command, input)
                );
                expect(request.request.headers.get('Authorization'), role).toBe(
                    'Bearer fixture-token-value'
                );
                flushResponse(request, null, {
                    status: 204,
                    statusText: 'No Content',
                });
                await pending;
            }
        });
    });
}

it('T21 transmet le quarantième champ et refuse un champ étranger avant le transport Angular', async () => {
    TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    try {
        const http = TestBed.inject(HttpTestingController);
        const client = TestBed.inject(HttpClient);
        const execute = (value: unknown) =>
            firstValueFrom(client.post('/wide', validateWideInput(value)));
        const pending = execute(input);
        const request = http.expectOne('/wide');
        expect(request.request.body).toEqual(input);
        request.flush(null, { status: 204, statusText: 'No Content' });
        await pending;
        expect(() => execute({ ...input, extra: 'x' })).toThrow(
            'declared field'
        );
        expect(() => execute({ ...input, [Symbol()]: 'x' })).toThrow();
        http.verify();
    } finally {
        TestBed.resetTestingModule();
    }
});

for (const status of [200, 422])
    for (const limit of [3, 4]) {
        it(`G5 commande Angular HTTP ${status} — transport JSON fragmenté, budget de ${limit} octets`, async () => {
            TestBed.configureTestingModule({
                providers: [
                    provideRouter([]),
                    provideHttpClient(
                        withInterceptors([
                            observatory.applicationSessionInterceptor,
                        ])
                    ),
                    provideHttpClientTesting(),
                    { provide: observatory.RESPONSE_LIMIT, useValue: limit },
                    {
                        provide: observatory.SESSION_ENDPOINTS,
                        useValue: [observatory.fixture.endpoint],
                    },
                ],
            });
            try {
                const pending = firstValueFrom(
                    TestBed.inject(HttpClient).get('/bounded')
                );
                const request = TestBed.inject(HttpTestingController).expectOne(
                    '/bounded'
                );
                expect(request.request.reportProgress).toBe(true);
                expect(request.request.responseType).toBe('arraybuffer');
                request.event(new HttpHeaderResponse({ status }));
                request.event({
                    type: HttpEventType.DownloadProgress,
                    loaded: 2,
                });
                request.event({
                    type: HttpEventType.DownloadProgress,
                    loaded: 4,
                });
                if (limit === 3) {
                    if (status === 200)
                        await expect(pending).rejects.toThrow(
                            'RESPONSE_TOO_LARGE'
                        );
                    else
                        await expect(pending).rejects.toMatchObject({
                            status,
                            error: { message: 'RESPONSE_TOO_LARGE' },
                        });
                    expect(request.cancelled).toBe(true);
                } else {
                    flushResponse(request, 'é', {
                        status,
                        statusText:
                            status === 200 ? 'OK' : 'Unprocessable Entity',
                    });
                    if (status === 200)
                        await expect(pending).resolves.toBe('é');
                    else
                        await expect(pending).rejects.toMatchObject({
                            status,
                            error: 'é',
                        });
                }
            } finally {
                TestBed.resetTestingModule();
            }
        });
    }
