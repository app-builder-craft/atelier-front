// Lot 2, étape D, commit 12 : téléchargement d'un fichier de l'entité par le
// CLIENT React du socle (rendu par `create-app`), au banc de pile React, sous
// jsdom : Bearer d'une lecture protégée seulement, type de média du contrat,
// nom tiré de `Content-Disposition`, enregistrement par l'aide du socle (URL
// `blob:` puis lien `download`), révocation à 40 s ; un autre type de média
// n'enregistre rien ; une entrée refusée n'émet aucune requête ; un fichier
// reçu après la fin de la session n'est jamais enregistré ; le démontage du
// hook annule l'appel en cours.
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    createSocle,
    SESSION_CONFIGURATION,
    SocleProvider,
    type Socle,
    type SocleFetch,
} from '../session';
import { fixture, RetrieveFileFacade, useRetrieveFileFacade } from './fixture';

(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';
const DISPOSITION =
    'attachment; filename="fallback.bin"; filename*=UTF-8\'\'r%C3%A9sum%C3%A9.bin';

type Input = Parameters<RetrieveFileFacade['save']>[0];

// Entrée admise : chaque paramètre de chemin par son type.
const value = (type: string): unknown =>
    type === 'uuid' ? UUID : type === 'integer' ? 7 : 'frame-01';
const INPUT = Object.fromEntries(
    fixture.retrieve.parameters
        .filter((parameter) => parameter.in === 'path')
        .map((parameter) => [parameter.field, value(parameter.type)])
) as unknown as Input;
// Adresse attendue : le gabarit du contrat, segments encodés.
function address(input: Readonly<Record<string, unknown>>): string {
    let path: string = fixture.retrieve.path;
    for (const parameter of fixture.retrieve.parameters)
        if (parameter.in === 'path')
            path = path.replace(
                `{${parameter.name}}`,
                encodeURIComponent(String(input[parameter.field]))
            );
    return fixture.endpoint.base_url + path;
}

interface Call {
    readonly url: string;
    readonly init: RequestInit;
    cancelled: boolean;
    reply(response: Response): void;
}

// Serveur du banc : chaque requête attend sa réponse ; annulation notée.
function backend(): { readonly calls: Call[]; readonly fetch: SocleFetch } {
    const calls: Call[] = [];
    const fetch: SocleFetch = (url, init) =>
        new Promise<Response>((resolve, reject) => {
            const call: Call = { url, init, cancelled: false, reply: resolve };
            init.signal?.addEventListener('abort', () => {
                call.cancelled = true;
                reject(new DOMException('Requête annulée.', 'AbortError'));
            });
            calls.push(call);
        });
    return { calls, fetch };
}

async function settle(): Promise<void> {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

const fileResponse = (mediaType: string): Response =>
    new Response(new Blob(['%fixture'], { type: mediaType }), {
        status: 200,
        headers: {
            'Content-Type': mediaType,
            'Content-Disposition': DISPOSITION,
        },
    });

let root: Root | null = null;

describe(`téléchargement d'un fichier de l'entité, client React : ${fixture.domain}`, () => {
    const clicks: { readonly download: string; readonly href: string }[] = [];
    const created: Blob[] = [];
    let revoked: string[] = [];
    beforeEach(() => {
        clicks.length = 0;
        created.length = 0;
        revoked = [];
        sessionStorage.clear();
        vi.spyOn(URL, 'createObjectURL').mockImplementation(
            (blob: Blob | MediaSource) => {
                created.push(blob as Blob);
                return `blob:fixture/${created.length}`;
            }
        );
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
            revoked.push(url);
        });
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
            function (this: HTMLAnchorElement) {
                clicks.push({ download: this.download, href: this.href });
            }
        );
    });
    afterEach(() => {
        act(() => root?.unmount());
        root = null;
        document.body.replaceChildren();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function connectedSocle(fetch: SocleFetch): Socle {
        const socle = createSocle({
            storageKey: null,
            endpoints: [fixture.endpoint],
            fetch,
        });
        socle.session.establish(
            SESSION_CONFIGURATION.producer,
            fixture.sessionResult,
            socle.session.epoch()
        );
        return socle;
    }

    it('type de média du contrat, nom de Content-Disposition, enregistrement puis révocation à 40 s ; Bearer d’une lecture protégée seulement', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] });
        const server = backend();
        const facade = new RetrieveFileFacade(connectedSocle(server.fetch));
        facade.save(INPUT);
        await vi.advanceTimersByTimeAsync(0);
        expect(server.calls.length).toBe(1);
        const [call] = server.calls;
        expect(call.url).toBe(
            address(INPUT as unknown as Record<string, unknown>)
        );
        const headers = call.init.headers as Record<string, string>;
        expect(headers['Accept']).toBe(fixture.retrieve.mediaType);
        expect(Object.hasOwn(headers, 'Authorization')).toBe(
            fixture.retrieve.protected
        );
        expect(facade.getSnapshot().state).toBe('loading');
        call.reply(fileResponse(fixture.retrieve.mediaType));
        await vi.advanceTimersByTimeAsync(0);
        expect(facade.getSnapshot().state).toBe('success');
        expect(clicks).toEqual([
            { download: 'résumé.bin', href: 'blob:fixture/1' },
        ]);
        expect(created[0]?.type).toBe('application/octet-stream');
        await vi.advanceTimersByTimeAsync(39_999);
        expect(revoked).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(revoked).toEqual(['blob:fixture/1']);
    });

    it('un autre type de média n’enregistre rien ; une entrée refusée n’émet aucune requête', async () => {
        const server = backend();
        const facade = new RetrieveFileFacade(connectedSocle(server.fetch));
        facade.save(INPUT);
        await settle();
        server.calls[0].reply(fileResponse('application/json'));
        await settle();
        expect(facade.getSnapshot().state).toBe('error');
        expect(clicks).toEqual([]);
        const [first] = fixture.retrieve.parameters.filter(
            (parameter) => parameter.in === 'path'
        );
        facade.save({
            ...(INPUT as object),
            [first.field]:
                (first.type as string) === 'integer' ? 9007199254740993 : '..',
        } as unknown as Input);
        await settle();
        expect(server.calls.length).toBe(1);
        expect(facade.getSnapshot().state).toBe('error');
        expect(facade.getSnapshot().error?.statusCode).toBe(0);
    });

    it('un fichier reçu après la fin de la session n’est jamais enregistré', async () => {
        const server = backend();
        const socle = connectedSocle(server.fetch);
        const facade = new RetrieveFileFacade(socle);
        facade.save(INPUT);
        await settle();
        socle.session.clear();
        server.calls[0].reply(fileResponse(fixture.retrieve.mediaType));
        await settle();
        expect(clicks).toEqual([]);
    });

    it('le démontage du hook annule l’appel en cours', async () => {
        const server = backend();
        const socle = connectedSocle(server.fetch);
        // Façade du composant, par le hook rendu du client.
        function Probe() {
            const facade = useRetrieveFileFacade();
            useEffect(() => {
                facade.save(INPUT);
            }, [facade]);
            return null;
        }
        const container = document.createElement('div');
        document.body.append(container);
        root = createRoot(container);
        act(() =>
            root?.render(
                createElement(SocleProvider, {
                    socle,
                    children: createElement(Probe),
                })
            )
        );
        await settle();
        const live = server.calls.filter((call) => !call.cancelled);
        expect(live.length).toBe(1);
        act(() => root?.unmount());
        root = null;
        expect(live[0].cancelled).toBe(true);
        expect(clicks).toEqual([]);
    });
});
