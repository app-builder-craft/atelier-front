import assert from 'node:assert/strict';

import { strictBrowser } from './browser-checks.mjs';
import {
    frameService,
    models,
    success,
    TOKEN,
} from '../proof-support/frame-service.mjs';
import { openSession } from './session.mjs';
import { operationDecoder, operationsOf } from './read-plan.mjs';
import { matchOperation, simulate } from './simulator.mjs';

async function sentRead(origin, url, request) {
    const headers = request.headers();
    const mediaType = headers['content-type'] ?? '';
    const raw = request.postDataBuffer();
    let body;
    if (raw && mediaType.startsWith('multipart/form-data')) {
        const parts = await new Response(raw, { headers }).formData();
        body = Object.fromEntries(
            [...new Set(parts.keys())].map((key) => {
                const values = parts.getAll(key).map((value) =>
                    typeof value === 'string'
                        ? value
                        : {
                              name: value.name,
                              type: value.type,
                              size: value.size,
                          }
                );
                return [key, values.length === 1 ? values[0] : values];
            })
        );
    } else if (raw) body = request.postDataJSON();
    return {
        method: request.method(),
        path: url.pathname,
        body,
        bearer: request.headers().authorization ?? null,
        query: Object.fromEntries(
            [...url.searchParams.keys()].map((key) => {
                const values = url.searchParams.getAll(key);
                return [key, values.length === 1 ? values[0] : values];
            })
        ),
        headers,
        origin,
    };
}

const sameFields = (pattern, value) =>
    Object.entries(pattern ?? {}).every(
        ([key, entry]) => String(value[key]) === String(entry)
    );

export function fallback(examples, automatic) {
    return ({ operation, call }) => {
        const response = success(operation);
        const candidates = examples.filter(
            (example) =>
                example.id === operation.id &&
                !example.reject &&
                example.status === response?.status &&
                sameFields(example.request, call.query) &&
                sameFields(example.pathParams, call.params)
        );
        const ordered = candidates.sort(
            (a, b) =>
                Object.keys(b.request ?? {}).length +
                Object.keys(b.pathParams ?? {}).length -
                Object.keys(a.request ?? {}).length -
                Object.keys(a.pathParams ?? {}).length
        );
        if (operation.method !== 'GET' && !automatic)
            throw new Error('APPEL_INATTENDU ' + operation.id);
        if (ordered.length) return ordered[0];
        try {
            assert.ok(response, 'statut de succès');
            const body = models(operation.contract).wire(response);
            if (
                response.body?.media_type &&
                !response.body.media_type.includes('json')
            )
                throw new Error('corps ' + response.body.media_type);
            return { status: response.status, body };
        } catch (error) {
            throw new Error(
                'EXEMPLE_REQUIS ' + operation.id + ' : ' + error.message,
                { cause: error }
            );
        }
    };
}

function outcome(operation, status, body) {
    const successResponse = success(operation, status);
    const errorField = successResponse?.body?.envelope?.error_field;
    if (errorField && body?.[errorField] === true) return 'refused';
    if (successResponse) return 'success';
    return status >= 400 &&
        operation.responses.some((entry) => entry.status === status)
        ? 'refused'
        : undefined;
}

function emptyList(operation, status, body) {
    const model = success(operation, status)?.body;
    if (!model) return false;
    const data =
        model.envelope?.kind === 'object'
            ? body?.[model.envelope.data_field]
            : body;
    return Array.isArray(data)
        ? !data.length
        : Object.values(data ?? {}).some(
              (value) => Array.isArray(value) && !value.length
          );
}

export async function openFixture(
    browser,
    subject,
    examples,
    { width = 1280, automatic = false } = {}
) {
    const operations = operationsOf(subject);
    const service = frameService(subject);
    const simulator = simulate(operations, fallback(examples, automatic));
    const failures = [];
    const deliveries = new WeakMap();
    const journal = [];
    const journey = await openSession(browser, {
        subject,
        service,
        width,
        async pageApi(route, request, url, origin) {
            try {
                const sent = await sentRead(origin, url, request);
                const operation = matchOperation(operations, sent);
                assert.ok(
                    operation,
                    'OPERATION_INCONNUE ' + sent.method + ' ' + url.pathname
                );
                const bearer =
                    operation.access.mode === 'public'
                        ? null
                        : 'Bearer ' + TOKEN;
                assert.equal(
                    sent.bearer,
                    bearer,
                    'AUTHENTIFICATION ' + operation.id
                );
                const { status, body, call } = await simulator.answer(sent);
                assert.ok(
                    Number.isInteger(status),
                    'STATUT_INVALIDE ' + operation.id
                );
                let result = outcome(operation, status, body);
                if (
                    !automatic &&
                    operation.method !== 'GET' &&
                    result === 'success'
                ) {
                    const decode = (
                        await operationDecoder(subject, operation.id)
                    ).response;
                    try {
                        decode(body ?? null);
                    } catch (error) {
                        if (error.diagnostic?.kind === 'request')
                            result = 'refused';
                        else
                            throw new Error(
                                'REPONSE_ECRITURE_INVALIDE ' + operation.id,
                                { cause: error }
                            );
                    }
                }
                deliveries.set(request, {
                    id: call.id,
                    outcome: result,
                    empty: emptyList(operation, status, body),
                });
                await route.fulfill(
                    body === undefined ? { status } : { status, json: body }
                );
            } catch (error) {
                failures.push(error.message);
                await route.abort().catch(() => undefined);
            }
        },
    });
    const { page } = journey;
    page.on('response', (response) => {
        const delivery = deliveries.get(response.request());
        if (delivery) journal.push({ ...delivery, time: Date.now() });
    });
    const inspect = await strictBrowser(page);
    return {
        journey,
        page,
        simulator,
        operations,
        journal,
        async finish() {
            assert.deepEqual(failures, [], 'TRAFIC_INATTENDU');
            await inspect();
            simulator.finish();
            journey.finish();
        },
        connect: journey.connect,
    };
}
