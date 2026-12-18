import { describe, expect, it, vi } from 'vitest';
import { input, validateWideInput } from './wide-command';
import { createSocle } from '../session';
import { fixture } from './fixture';

describe('G5 commande — transport React du socle', () => {
    const make = (responseBytesLimit: number, response: Response) =>
        createSocle({
            endpoints: [fixture.endpoint],
            storageKey: null,
            responseBytesLimit,
            fetch: async () => response,
        }).transport.requestJson(fixture.endpoint.base_url, { skipAuth: true });

    it('applique le budget de chaque client en octets, sur succès et erreur', async () => {
        for (const status of [200, 422]) {
            await expect(
                make(4, new Response('"é"', { status }))
            ).resolves.toMatchObject({ payload: 'é' });
            await expect(
                make(3, new Response('"é"', { status }))
            ).rejects.toThrow('RESPONSE_TOO_LARGE');
        }
    });

    for (const status of [200, 422])
        it(`annule le flux HTTP ${status} fragmenté sans Content-Length avant sa fin`, async () => {
            const cancel = vi.fn();
            let fragments = 0;
            const stream = new ReadableStream<Uint8Array>({
                pull(controller) {
                    if (++fragments <= 4) controller.enqueue(new Uint8Array(2));
                    else controller.close();
                },
                cancel,
            });
            await expect(
                make(3, new Response(stream, { status }))
            ).rejects.toThrow('RESPONSE_TOO_LARGE');
            expect(cancel).toHaveBeenCalledOnce();
        });
});

it('T21 transmet le quarantième champ et refuse un champ étranger avant le transport React', async () => {
    const fetch = vi.fn(
        async (_url: string, _init: RequestInit) =>
            new Response(null, { status: 204 })
    );
    const transport = createSocle({
        endpoints: [fixture.endpoint],
        storageKey: null,
        fetch,
    }).transport;
    const execute = (value: unknown) =>
        transport.requestJson(fixture.endpoint.base_url, {
            method: 'POST',
            body: JSON.stringify(validateWideInput(value)),
            skipAuth: true,
        });
    await execute(input);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1].body))).toEqual(input);
    expect(() => execute({ ...input, extra: 'x' })).toThrow('declared field');
    expect(() => execute({ ...input, [Symbol()]: 'x' })).toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
});
