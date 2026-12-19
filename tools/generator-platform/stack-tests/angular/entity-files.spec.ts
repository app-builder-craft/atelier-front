// Lot 2, commit 9 : fichiers de l'entité, sur les deux produits de session,
// rendus comme la publication extérieure les publie. Envoi : corps
// `FormData` natif aux noms du fil, fichier `Blob`/`File`, aucun en-tête
// `Content-Type` posé à la main, Bearer de la session ; entrée invalide
// sans requête. Téléchargement : réponse `blob` au type de média du
// contrat, nom tiré de `Content-Disposition`, enregistrement par l'aide du
// socle ; un autre type de média n'enregistre rien ; un nouvel appel
// remplace l'appel en cours.
import { flushResponse } from '../../.stack-test-runtime/angular/application-session/observatory/flush-response';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
    HttpTestingController,
    provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ProviderToken } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as observatory from '../../.stack-test-runtime/angular/application-session/observatory/fixture-runtime';
import * as equipment from '../../.stack-test-runtime/angular/application-session/equipment-hire/fixture-runtime';

type Runtime = typeof observatory | typeof equipment;
interface SessionPort {
    epoch(): number;
    establish(producer: unknown, result: unknown, epoch: number): string;
    clear(): boolean;
}
interface CommandPort {
    execute(input: unknown): Observable<unknown>;
}
interface Failure {
    readonly diagnostic: { readonly kind: string };
}
interface FilePort {
    save(input: object): void;
    state(): string;
    error(): unknown;
}
interface TypeShape {
    readonly kind: string;
    readonly name?: string;
    readonly items?: { readonly kind: string; readonly name?: string };
}
interface Parameter {
    readonly name: string;
    readonly in: string;
    readonly source_field: string;
    readonly type: TypeShape;
}
// Ce que la spec lit des fichiers : les types littéraux des deux runtimes
// diffèrent, aucun n'est assignable à l'autre.
interface FilesShape {
    readonly attach: {
        readonly path: string;
        readonly status: number;
        readonly parameters: readonly Parameter[];
        readonly fields: readonly {
            readonly name: string;
            readonly source_field: string;
            readonly type: TypeShape;
            readonly constraints?: { readonly max_length?: number };
        }[];
        readonly result: readonly { readonly name: string }[] | null;
    };
    readonly retrieve: {
        readonly id: string;
        readonly path: string;
        readonly parameters: readonly Parameter[];
        readonly mediaType: string;
        readonly protected: boolean;
    };
}

const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';

function primitive(name: string | undefined, index: number): unknown {
    if (name === 'binary')
        return new File([`bytes-${index}`], `part-${index}.bin`, {
            type: 'application/octet-stream',
        });
    if (name === 'uuid') return UUID;
    if (name === 'integer') return index + 2;
    if (name === 'number') return index + 0.5;
    if (name === 'boolean') return true;
    if (name === 'date') return '2024-02-29';
    if (name === 'datetime') return '2024-02-29T12:00:00Z';
    return name === 'string' && index === 2 ? 'contract' : `text-${index}`;
}
function sample(type: TypeShape, index: number): unknown {
    return type.kind === 'array'
        ? [
              primitive(type.items?.name, index),
              primitive(type.items?.name, index + 1),
          ]
        : primitive(type.name, index);
}
function pathValue(parameter: Parameter): unknown {
    return parameter.type.name === 'uuid'
        ? UUID
        : parameter.type.name === 'integer'
          ? 7
          : 'frame-01';
}
function address(
    runtime: Runtime,
    path: string,
    parameters: readonly Parameter[],
    input: Readonly<Record<string, unknown>>
): string {
    for (const parameter of parameters)
        if (parameter.in === 'path')
            path = path.replace(
                `{${parameter.name}}`,
                encodeURIComponent(String(input[parameter.source_field]))
            );
    return runtime.fixture.endpoint.base_url + path;
}

for (const runtime of [observatory, equipment] as readonly Runtime[]) {
    const domain = runtime.fixture.domain;
    const files = runtime.fixture.entityFiles as unknown as FilesShape;
    describe(`fichiers de l'entité : ${domain}`, () => {
        const clicks: { download: string; href: string }[] = [];
        const created: Blob[] = [];
        const original = {
            create: URL.createObjectURL,
            revoke: URL.revokeObjectURL,
        };
        beforeEach(() => {
            clicks.length = 0;
            created.length = 0;
            URL.createObjectURL = (blob: Blob | MediaSource) => {
                created.push(blob as Blob);
                return `blob:fixture/${created.length}`;
            };
            URL.revokeObjectURL = () => undefined;
            vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
                function (this: HTMLAnchorElement) {
                    clicks.push({ download: this.download, href: this.href });
                }
            );
        });
        // Un cas qui détruit lui-même le module de test n'a plus de
        // contrôleur HTTP à vérifier.
        let destroyed = false;
        afterEach(() => {
            if (!destroyed) TestBed.inject(HttpTestingController).verify();
            destroyed = false;
            TestBed.resetTestingModule();
            URL.createObjectURL = original.create;
            URL.revokeObjectURL = original.revoke;
            vi.restoreAllMocks();
        });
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
                    runtime.AttachFileSource,
                    runtime.RetrieveFileSource,
                    runtime.RetrieveFileFacade,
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
        const inject = <T>(token: unknown) =>
            TestBed.inject(token as ProviderToken<T>);
        const settle = async () => {
            TestBed.tick();
            await new Promise((resolve) => setTimeout(resolve));
            TestBed.tick();
        };
        function uploadInput(): Record<string, unknown> {
            const { attach } = files;
            return Object.fromEntries([
                ...attach.parameters.map((parameter) => [
                    parameter.source_field,
                    pathValue(parameter),
                ]),
                ...attach.fields.map((field, index) => [
                    field.source_field,
                    sample(field.type, index),
                ]),
            ]);
        }

        it('envoi : FormData natif aux noms du fil, aucun Content-Type posé, Bearer', async () => {
            const http = configure();
            const source = inject<CommandPort>(runtime.AttachFileSource);
            const input = uploadInput();
            const pending = firstValueFrom(source.execute(input));
            const request = http.expectOne(
                (candidate) =>
                    candidate.method === 'POST' &&
                    candidate.url ===
                        address(
                            runtime,
                            files.attach.path,
                            files.attach.parameters,
                            input
                        )
            );
            expect(request.request.headers.get('Authorization')).toBe(
                'Bearer fixture-token-value'
            );
            expect(request.request.headers.has('Content-Type')).toBe(false);
            const body = request.request.body as FormData;
            expect(body).toBeInstanceOf(FormData);
            expect([...new Set(body.keys())].sort()).toEqual(
                files.attach.fields.map((field) => field.name).sort()
            );
            for (const field of files.attach.fields) {
                const value = input[field.source_field];
                const sent = body.getAll(field.name);
                const expected = Array.isArray(value) ? value : [value];
                expect(sent.length, field.name).toBe(expected.length);
                sent.forEach((entry, position) => {
                    const given = expected[position];
                    if (given instanceof File) {
                        expect(entry).toBeInstanceOf(Blob);
                        expect((entry as File).name).toBe(given.name);
                        expect((entry as File).size).toBe(given.size);
                    } else expect(entry).toBe(String(given));
                });
            }
            const result = files.attach.result;
            flushResponse(
                request,
                result === null ? null : { frame_id: UUID, bytes: 3 },
                { status: files.attach.status, statusText: 'OK' }
            );
            expect(await pending).toEqual(
                result === null ? null : { frameIdRead: UUID, bytesRead: 3 }
            );
        });

        it('envoi : un fichier absent, trop grand ou en trop est une entrée invalide, sans requête', async () => {
            const http = configure();
            const source = inject<CommandPort>(runtime.AttachFileSource);
            const file = files.attach.fields.find(
                (field) => field.type.name === 'binary'
            );
            const many = files.attach.fields.find(
                (field) =>
                    field.type.kind === 'array' &&
                    field.type.items?.name === 'binary'
            );
            const refused: Record<string, unknown>[] = [
                { ...uploadInput(), [file?.source_field ?? '']: 'not a file' },
                { ...uploadInput(), [file?.source_field ?? '']: null },
            ];
            const limit = file?.constraints?.max_length;
            if (limit !== undefined)
                refused.push({
                    ...uploadInput(),
                    [file?.source_field ?? '']: new Blob([
                        new Uint8Array(limit + 1),
                    ]),
                });
            if (many)
                refused.push({
                    ...uploadInput(),
                    [many.source_field]: [1, 2, 3, 4].map((index) =>
                        primitive('binary', index)
                    ),
                });
            for (const input of refused) {
                await expect(
                    firstValueFrom(source.execute(input))
                ).rejects.toSatisfy(
                    (error: Failure) =>
                        error.diagnostic.kind === 'invalid-input'
                );
            }
            http.expectNone(() => true);
        });

        it('téléchargement : Bearer d’une lecture protégée, type de média du contrat, nom de Content-Disposition, aide d’enregistrement', async () => {
            const http = configure();
            const facade = inject<FilePort>(runtime.RetrieveFileFacade);
            const { retrieve } = files;
            const input = Object.fromEntries(
                retrieve.parameters
                    .filter((parameter) => parameter.in === 'path')
                    .map((parameter) => [
                        parameter.source_field,
                        pathValue(parameter),
                    ])
            );
            facade.save(input);
            await settle();
            const request = http.expectOne(
                address(runtime, retrieve.path, retrieve.parameters, input)
            );
            expect(request.request.responseType).toBe('blob');
            expect(request.request.headers.get('Accept')).toBe(
                retrieve.mediaType
            );
            expect(request.request.headers.get('Authorization')).toBe(
                retrieve.protected ? 'Bearer fixture-token-value' : null
            );
            expect(facade.state()).toBe('loading');
            const content = new Blob(['%fixture'], {
                type: retrieve.mediaType,
            });
            flushResponse(request, content, {
                headers: {
                    'Content-Type': retrieve.mediaType,
                    'Content-Disposition':
                        'attachment; filename="fallback.bin"; filename*=UTF-8\'\'r%C3%A9sum%C3%A9.bin',
                },
            });
            await settle();
            expect(facade.state()).toBe('success');
            expect(clicks).toEqual([
                { download: 'résumé.bin', href: 'blob:fixture/1' },
            ]);
            expect(created[0]?.type).toBe('application/octet-stream');
            expect(created[0]?.size).toBe(content.size);
        });

        it('téléchargement : un autre type de média n’enregistre rien ; un nouvel appel remplace l’appel en cours', async () => {
            const http = configure();
            const facade = inject<FilePort>(runtime.RetrieveFileFacade);
            const { retrieve } = files;
            const input = Object.fromEntries(
                retrieve.parameters
                    .filter((parameter) => parameter.in === 'path')
                    .map((parameter) => [
                        parameter.source_field,
                        pathValue(parameter),
                    ])
            );
            facade.save(input);
            await settle();
            const first = http.expectOne(() => true);
            facade.save(input);
            await settle();
            expect(first.cancelled).toBe(true);
            const second = http.expectOne(() => true);
            flushResponse(second, new Blob(['<p>']), {
                headers: { 'Content-Type': 'text/html' },
            });
            await settle();
            expect(facade.state()).toBe('error');
            expect(clicks).toEqual([]);
        });

        // Correction après les relecteurs A et B (A-6) : une entrée de
        // téléchargement refusée (règle R0 de l'ADR 0108 pour un paramètre
        // texte, type, entier non sûr) n'émet AUCUNE requête : `save` ne
        // lève pas, l'état est `error`, rien n'est enregistré.
        it('téléchargement : une entrée refusée (R0, type, entier non sûr) n’émet aucune requête', async () => {
            const http = configure();
            const facade = inject<FilePort>(runtime.RetrieveFileFacade);
            const path = files.retrieve.parameters.filter(
                (parameter) => parameter.in === 'path'
            );
            const input = Object.fromEntries(
                path.map((parameter) => [
                    parameter.source_field,
                    pathValue(parameter),
                ])
            );
            const refused = (parameter: Parameter): readonly unknown[] =>
                parameter.type.name === 'string'
                    ? ['..', '.', 'a/b', 'a\\b', '50%', 'a;b', '／', '‥']
                    : parameter.type.name === 'integer'
                      ? [2 ** 53, 1e21, 1.5, '7']
                      : ['..', 'pas-un-uuid'];
            let attempts = 0;
            for (const parameter of path)
                for (const value of refused(parameter)) {
                    expect(() =>
                        facade.save({
                            ...input,
                            [parameter.source_field]: value,
                        })
                    ).not.toThrow();
                    await settle();
                    expect(
                        facade.state(),
                        `${parameter.name} ${String(value)}`
                    ).toBe('error');
                    attempts++;
                }
            http.expectNone(() => true);
            expect(clicks).toEqual([]);
            expect(attempts).toBeGreaterThan(0);
            // R0 elle-même est jugée là où la lecture a un paramètre texte.
            expect(
                path.some((parameter) => parameter.type.name === 'string')
            ).toBe(domain === 'observatory');
        });

        it('téléchargement : un fichier reçu après la fin de la session n’est jamais enregistré ; sans session, une lecture protégée n’émet aucune requête', async () => {
            const http = configure();
            const facade = inject<FilePort>(runtime.RetrieveFileFacade);
            const session = inject<SessionPort>(runtime.ApplicationSession);
            const { retrieve } = files;
            const input = Object.fromEntries(
                retrieve.parameters
                    .filter((parameter) => parameter.in === 'path')
                    .map((parameter) => [
                        parameter.source_field,
                        pathValue(parameter),
                    ])
            );
            facade.save(input);
            await settle();
            const request = http.expectOne(() => true);
            session.clear();
            await settle();
            if (!request.cancelled)
                flushResponse(
                    request,
                    new Blob(['%'], { type: retrieve.mediaType }),
                    {
                        headers: { 'Content-Type': retrieve.mediaType },
                    }
                );
            await settle();
            expect(clicks).toEqual([]);
            expect(facade.state()).toBe('idle');
            facade.save(input);
            await settle();
            if (retrieve.protected) {
                // La façade n'essaie même pas : aucun échec, aucune requête.
                http.expectNone(() => true);
                expect(facade.state()).toBe('idle');
                expect(facade.error()).toBeUndefined();
                expect(clicks).toEqual([]);
            } else {
                flushResponse(
                    http.expectOne(() => true),
                    new Blob(['%'], { type: retrieve.mediaType }),
                    { headers: { 'Content-Type': retrieve.mediaType } }
                );
                await settle();
                expect(facade.state()).toBe('success');
                expect(clicks.length).toBe(1);
            }
        });

        it('téléchargement : la destruction de la façade annule l’appel en cours', async () => {
            const http = configure();
            const facade = inject<FilePort>(runtime.RetrieveFileFacade);
            const { retrieve } = files;
            facade.save(
                Object.fromEntries(
                    retrieve.parameters
                        .filter((parameter) => parameter.in === 'path')
                        .map((parameter) => [
                            parameter.source_field,
                            pathValue(parameter),
                        ])
                )
            );
            await settle();
            const request = http.expectOne(() => true);
            TestBed.resetTestingModule();
            destroyed = true;
            expect(request.cancelled).toBe(true);
            expect(clicks).toEqual([]);
        });
    });
}
