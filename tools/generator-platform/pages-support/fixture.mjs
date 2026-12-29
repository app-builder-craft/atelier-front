import assert from 'node:assert/strict';

import { expect } from '@playwright/test';
import { at } from '../core/session-example.mjs';
import { cutConnection } from '../proof-support/browser-network.mjs';
import { stable, strictBrowser } from './browser-checks.mjs';
import {
    frameService,
    models,
    success,
    TOKEN,
} from '../proof-support/frame-service.mjs';
import { openSession } from './session.mjs';
import { operationDecoder, readOperations } from './read-plan.mjs';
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
            const body = withIdentifiers(
                operation,
                response,
                models(operation.contract).wire(response),
                call.params
            );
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

function responseData(response, body) {
    const envelope = response?.body?.envelope;
    return envelope?.kind === 'object' ? body?.[envelope.data_field] : body;
}

function withIdentifiers(operation, response, body, params) {
    const data = responseData(response, body);
    const record = operation.record ? at(data, operation.record) : data;
    for (const [name, value] of Object.entries(params ?? {})) {
        if (typeof record?.[name] === 'string') record[name] = value;
        if (typeof record?.[name] === 'number' && !Number.isNaN(Number(value)))
            record[name] = Number(value);
    }
    return body;
}

export function outcome(
    operation,
    status,
    body,
    issue,
    conditions = operation.conditions,
    decoded
) {
    if (operation.method === 'GET' && status >= 500 && status < 600)
        return 'refused';
    const response = success(operation, status);
    if (response) {
        const errorField = response.body?.envelope?.error_field;
        if (errorField && body?.[errorField] === true) return 'refused';
        if (
            conditions?.some(
                ({ pointer, equals }) =>
                    !Object.is(
                        at(decoded ?? responseData(response, body), pointer),
                        equals
                    )
            )
        )
            return 'refused';
        return !conditions?.length && issue === 'refus' ? 'refused' : 'success';
    }
    if (
        status >= 400 &&
        operation.responses.some((entry) => entry.status === status)
    )
        return 'refused';
    return undefined;
}

export function emptyList(operation, status, body) {
    const response = success(operation, status);
    if (!response || (!operation.list && operation.items === undefined))
        return false;
    const data = responseData(response, body);
    const items =
        typeof operation.items === 'string' ? at(data, operation.items) : data;
    return Array.isArray(items) && !items.length;
}

export async function waitForDelivery(page, pending) {
    await page.waitForLoadState('networkidle');
    await expect.poll(pending).toBe(false);
    await stable(page);
}

export async function openFixture(
    browser,
    subject,
    examples,
    { width = 1280, automatic = false } = {}
) {
    const operations = await readOperations(subject);
    const service = frameService(subject);
    const simulator = simulate(operations, fallback(examples, automatic));
    const failures = [];
    const deliveries = new WeakMap();
    const cuts = new WeakSet();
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
                const { status, body, call, issue } =
                    await simulator.answer(sent);
                if (issue === 'coupure') {
                    cuts.add(request);
                    await cutConnection(route);
                    return;
                }
                assert.ok(
                    Number.isInteger(status),
                    'STATUT_INVALIDE ' + operation.id
                );
                let result = outcome(operation, status, body, undefined, []);
                if (
                    !automatic &&
                    operation.method !== 'GET' &&
                    result === 'success'
                ) {
                    const decode = (
                        await operationDecoder(subject, operation.id)
                    ).response;
                    try {
                        const decoded = decode(body ?? null);
                        result = outcome(
                            operation,
                            status,
                            body,
                            issue,
                            operation.conditions,
                            decoded
                        );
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
                if (
                    result === 'success' &&
                    (automatic || operation.method === 'GET')
                )
                    result = outcome(operation, status, body, issue);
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
    const inFlight = new Set();
    page.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/api/'))
            inFlight.add(request);
    });
    page.on('requestfinished', (request) => inFlight.delete(request));
    page.on('requestfailed', (request) => inFlight.delete(request));
    page.on('response', (response) => {
        const delivery = deliveries.get(response.request());
        if (delivery) journal.push({ ...delivery, time: Date.now() });
    });
    const inspect = await strictBrowser(page, cuts);
    return {
        journey,
        page,
        simulator,
        operations,
        journal,
        settle: () =>
            waitForDelivery(
                page,
                () => inFlight.size > 0 || simulator.pending > 0
            ),
        async finish() {
            assert.deepEqual(failures, [], 'TRAFIC_INATTENDU');
            await inspect();
            simulator.finish();
            journey.finish();
        },
        connect: journey.connect,
    };
}
