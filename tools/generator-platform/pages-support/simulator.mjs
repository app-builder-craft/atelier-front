import { isDeepStrictEqual } from 'node:util';

const parameter = /^(?::([\w.-]+)|\{([\w.-]+)\})$/;
const segment = (value) => {
    let decoded;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        throw new Error('CHEMIN_INVALIDE');
    }
    if (
        /[\\/]/.test(decoded) ||
        decoded.includes('\0') ||
        ['.', '..'].includes(decoded)
    )
        throw new Error('CHEMIN_INVALIDE');
    return decoded;
};

export function matchOperation(operations, { method, path }) {
    const parts = path.split('/').map(segment);
    const candidates = operations.flatMap((operation) => {
        const template = operation.path.split('/');
        if (method !== operation.method || parts.length !== template.length)
            return [];
        const params = {};
        let literals = 0;
        for (const [index, part] of template.entries()) {
            const match = parameter.exec(part);
            if (match && parts[index])
                params[match[1] ?? match[2]] = parts[index];
            else if (segment(part) === parts[index]) literals++;
            else return [];
        }
        return [{ ...operation, params, literals }];
    });
    const best = Math.max(...candidates.map(({ literals }) => literals));
    const matches = candidates.filter(({ literals }) => literals === best);
    if (matches.length > 1)
        throw new Error(
            'OPERATION_AMBIGUE ' + matches.map(({ id }) => id).join(', ')
        );
    return matches[0];
}

const container = (value) => value !== null && typeof value === 'object';

function firstDifference(expected, actual, path = 'sent') {
    if (
        container(expected) &&
        container(actual) &&
        Array.isArray(expected) === Array.isArray(actual)
    ) {
        for (const key of new Set([
            ...Object.keys(expected),
            ...Object.keys(actual),
        ])) {
            const left = Object.hasOwn(expected, key);
            const right = Object.hasOwn(actual, key);
            if (left === right && isDeepStrictEqual(expected[key], actual[key]))
                continue;
            const token = key.replaceAll('~', '~0').replaceAll('/', '~1');
            return firstDifference(
                left ? expected[key] : undefined,
                right ? actual[key] : undefined,
                path + '/' + token
            );
        }
    }
    return { path, expected, actual };
}

function shortValue(value) {
    if (value === undefined) return 'absent';
    if (container(value)) return Array.isArray(value) ? '[tableau]' : '[objet]';
    if (typeof value === 'string' && value.length > 48)
        return '[valeur longue]';
    if (typeof value === 'bigint') return '[valeur masquée]';
    const text = JSON.stringify(value);
    return text !== undefined && text.length <= 48 ? text : '[valeur masquée]';
}

function bodyDifference(expected, actual) {
    const diff = firstDifference(expected, actual);
    const presence = actual === undefined ? 'absent' : 'présent';
    return (
        ' corps=' +
        presence +
        ' écart=' +
        JSON.stringify(diff.path) +
        ' attendu=' +
        shortValue(diff.expected) +
        ' reçu=' +
        shortValue(diff.actual)
    );
}

export function simulate(operations, fallback) {
    const queues = new Map();
    const calls = [];
    const state = {};
    const pending = new Set();
    return {
        calls,
        get pending() {
            return pending.size;
        },
        queue(id, response) {
            if (!operations.some((operation) => operation.id === id))
                throw new Error('OPERATION_INCONNUE ' + id);
            const queue = queues.get(id) ?? [];
            queue.push({ ...response, body: structuredClone(response.body) });
            queues.set(id, queue);
        },
        async answer(request) {
            const operation = matchOperation(operations, request);
            if (!operation)
                throw new Error('OPERATION_INCONNUE ' + request.method);
            const { id, params } = operation;
            const queue = queues.get(id);
            const entry = queue?.[0] ?? (fallback && { answer: fallback });
            if (!entry) throw new Error('APPEL_INATTENDU ' + id);
            for (const [key, actual] of Object.entries({
                sent: request.body,
                params,
                query: request.query,
                bearer: request.bearer,
            }))
                if (
                    Object.hasOwn(entry, key) &&
                    !isDeepStrictEqual(entry[key], actual)
                )
                    throw new Error(
                        'REQUETE_INATTENDUE ' +
                            id +
                            ' ' +
                            key +
                            (key === 'sent'
                                ? bodyDifference(entry[key], actual)
                                : '')
                    );
            for (const [header, value] of Object.entries(entry.headers ?? {}))
                if (request.headers?.[header.toLowerCase()] !== value)
                    throw new Error(
                        'REQUETE_INATTENDUE ' + id + ' header ' + header
                    );
            queue?.shift();
            const call = { id, params, ...request };
            calls.push(call);
            pending.add(call);
            try {
                await entry.hold;
                const response = entry.answer
                    ? await entry.answer({ state, call, operation })
                    : {
                          status: entry.status,
                          body: entry.body,
                          issue: entry.issue,
                          fault: entry.fault,
                      };
                call.status = response.status;
                call.responseBody = structuredClone(response.body);
                return { ...structuredClone(response), call };
            } finally {
                pending.delete(call);
            }
        },
        finish() {
            const remaining = [...queues].filter(([, queue]) => queue.length);
            if (remaining.length)
                throw new Error(
                    'REPONSE_NON_CONSOMMEE ' +
                        remaining.map(([id]) => id).join(', ')
                );
            if (pending.size) throw new Error('REPONSE_EN_ATTENTE');
        },
    };
}
