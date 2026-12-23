import { inputBudget } from './input-budget-options.mjs';
import { isDeepStrictEqual } from 'node:util';
import { SIGNATURE } from './atelier-signature.mjs';
import { sha256 } from './generation-manifest.mjs';
import {
    checkJsonDepth,
    checkSize,
    parseInputJson,
    InputLimitError,
} from './input-limits.mjs';
import { parseStructuredSource } from './source-document.mjs';
import {
    actionError,
    atAction,
    exact,
    record,
    inspectTree,
    normalizedPath,
    requireOverlay as check,
    responseTargets,
} from './openapi-overlay-targets.mjs';

const prefix = SIGNATURE.openapiExtension;
const contract = prefix + 'contract';
const environment = prefix + 'environment';
const source = prefix + 'source-sha256';
const proof = prefix + 'provenance';
const level = prefix + 'niveau-verifie';
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const identifier = (v) => text(v) && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(v);
export function overlayProfile() {
    const { bytes, depth } = inputBudget();
    return {
        version: '1.0.0',
        serialization: 'json-utf8-sorted-v1',
        max_actions: Math.floor(bytes / 128),
        max_bytes: bytes,
        max_depth: depth,
        max_traversal: bytes,
    };
}

// Genre `object` : un document OpenAPI, où les mots-clés sont contrôlés. Genre
// `data` : le complément ou une pièce, dont la forme exacte est fixée plus loin.
// Un ajout est contrôlé à sa vraie place, dans le document enrichi.
export function overlayJson(bytes, kind = 'object') {
    checkSize(bytes.length, 'overlay input');
    let value;
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);

        value = parseInputJson(text, 'overlay input');
        // La grammaire JSON est obligatoire. Le lecteur structuré refuse en plus
        // les clés dupliquées, y compris sous deux échappements différents.
        check(
            isDeepStrictEqual(value, parseStructuredSource(text)),
            'ambiguous JSON'
        );
    } catch (error) {
        if (error instanceof InputLimitError) throw error;
        check(false, 'invalid, unsafe or ambiguous JSON', error);
    }
    inspectTree(value, undefined, kind);
    return value;
}

// Identité v1 indépendante de la locale, sans normalisation des clés.
export function overlayBytes(value) {
    function serialize(v) {
        if (Array.isArray(v)) return '[' + v.map(serialize).join(',') + ']';
        if (record(v))
            return (
                '{' +
                Object.keys(v)
                    .sort()
                    .map((k) => JSON.stringify(k) + ':' + serialize(v[k]))
                    .join(',') +
                '}'
            );
        return JSON.stringify(v);
    }
    const bytes = Buffer.from(serialize(value));
    checkSize(bytes.length, 'overlay result');

    checkJsonDepth(bytes.toString(), 'overlay result');
    return bytes;
}

function serverAction(server, action, seen) {
    const url = server.url;
    check(
        text(url) &&
            url === url.trim() &&
            /^https?:\/\/[^/]/i.test(url) &&
            !/[{}?#@\\\s]/.test(url) &&
            URL.canParse(url),
        'server URL'
    );
    check(
        !Object.hasOwn(server, environment) &&
            exact(action.update, [environment]),
        'server extension collision'
    );
    const id = action.update[environment];
    check(identifier(id) && !seen.has(id), 'duplicate or invalid environment');
    seen.add(id);
    return url;
}

function rootAction(action) {
    const meta = action.update[contract];
    check(
        exact(action.update, [contract]) &&
            exact(meta, [
                'contract_id',
                'service_id',
                'source_id',
                'lifecycle',
                'authority',
            ]),
        'contract extension'
    );
    check(
        [meta.contract_id, meta.service_id, meta.source_id].every(identifier),
        'contract identifiers'
    );
    check(
        meta.lifecycle === 'reference' && meta.authority === 'observational',
        'promotion forbidden'
    );
}

// Le justificatif privé lie l'affirmation à la révision et au seul ajout.
// Seuls les condensats sont visibles au plan public.
function evidence(action, url, sourceHash, receipt, administrative) {
    const kind = action[level];
    const common = [
        'level',
        'source_sha256',
        'target',
        'update_sha256',
        'revision',
    ];
    check(
        receipt.level === kind &&
            receipt.source_sha256 === sourceHash &&
            receipt.target === action.target &&
            receipt.update_sha256 === sha256(overlayBytes(action.update)),
        'stale evidence'
    );
    check(
        typeof receipt.revision === 'string' &&
            /^[a-f0-9]{40}$/.test(receipt.revision),
        'evidence revision'
    );
    if (administrative) {
        check(
            kind === 'declared' &&
                exact(receipt, [
                    ...common,
                    'declaration',
                    ...(url ? ['server_url'] : []),
                ]) &&
                text(receipt.declaration) &&
                receipt.server_url === url,
            'product declaration or server mismatch'
        );
        return;
    }
    const read = kind === 'read' || kind === 'corroborated';
    const observed = kind === 'observed' || kind === 'corroborated';
    check(
        (read || observed) &&
            exact(receipt, [
                ...common,
                'fact',
                ...(read ? ['repository', 'file', 'lines'] : []),
                ...(observed ? ['scenario', 'date'] : []),
            ]) &&
            text(receipt.fact),
        'evidence level'
    );
    if (read)
        check(
            text(receipt.repository) &&
                text(receipt.file) &&
                Array.isArray(receipt.lines) &&
                receipt.lines.length === 2 &&
                receipt.lines.every((n) => Number.isSafeInteger(n) && n > 0) &&
                receipt.lines[1] >= receipt.lines[0],
            'source location'
        );
    if (observed)
        check(
            text(receipt.scenario) &&
                text(receipt.date) &&
                Number.isFinite(Date.parse(receipt.date)) &&
                new Date(receipt.date).toISOString() === receipt.date &&
                Date.parse(receipt.date) <= Date.now(),
            'observation'
        );
}

const expectTarget = (action, path) =>
    check(
        action?.target === normalizedPath(path),
        'unexpected target or order'
    );

function prepare(raw, overlay, sourceHash, tolerant) {
    check(
        exact(overlay, ['overlay', 'info', 'actions', source]) &&
            overlay.overlay === '1.0.0' &&
            exact(overlay.info, ['title', 'version']) &&
            text(overlay.info.title) &&
            text(overlay.info.version),
        'expected Overlay 1.0.0'
    );
    check(overlay[source] === sourceHash, 'source digest mismatch');
    check(
        !Object.hasOwn(raw, contract) &&
            Array.isArray(raw.servers) &&
            raw.servers.length > 0 &&
            !Object.values(raw.paths ?? {}).some((item) => item.servers),
        'ambiguous contract or servers'
    );
    const { actions } = overlay;
    check(
        Array.isArray(actions) &&
            actions.length > 0 &&
            actions.length <= overlayProfile().max_actions,
        'action budget exceeded, raise --max-input-bytes'
    );
    const targets = new Set();
    for (const [i, a] of actions.entries()) {
        check(
            exact(a, ['target', 'update', proof, level]) &&
                record(a.update) &&
                text(a.target) &&
                exact(a[proof], ['snapshot_uri', 'sha256']) &&
                text(a[proof].snapshot_uri) &&
                typeof a[proof].sha256 === 'string' &&
                /^[a-f0-9]{64}$/.test(a[proof].sha256),
            'invalid action ' + (i + 1)
        );
        check(!targets.has(a.target), 'repeated target at action ' + (i + 1));
        targets.add(a.target);
    }
    // Une action absente décale les suivantes. La nommer avant la réponse.
    const declared = [[], ...raw.servers.map((_, i) => ['servers', i])];
    for (const [i, path] of declared.entries())
        atAction(i + 1, () => expectTarget(actions[i], path));
    const target = responseTargets(
        raw,
        inspectTree(raw),
        actions.slice(declared.length),
        tolerant
    );
    return { paths: [...declared, ...target.paths], target };
}

function locate(object, path) {
    for (const key of path) {
        check(Object.hasOwn(object, key), 'missing original target');
        object = object[key];
    }
    check(record(object), 'object target required');
    return object;
}

// Primitive interne. Les règles de ciblage et de preuve précèdent cet ajout.
export function appendProperties(document, path, update) {
    const next = structuredClone(document);
    const receiver = locate(next, path);
    for (const [key, value] of Object.entries(update)) {
        check(!Object.hasOwn(receiver, key), 'existing property');
        receiver[key] = structuredClone(value);
    }
    return next;
}

export function verifyAddition(before, after, path, update) {
    const copy = structuredClone(after);
    const receiver = locate(copy, path);
    for (const [key, value] of Object.entries(update)) {
        check(
            Object.hasOwn(receiver, key) &&
                isDeepStrictEqual(receiver[key], value),
            'unexpected update'
        );
        delete receiver[key];
    }
    check(isDeepStrictEqual(copy, before), 'unexpected difference');
}

export async function enrichOpenApi(
    raw,
    overlay,
    sourceHash,
    readEvidence,
    onStep,
    tolerant = false
) {
    const { paths, target } = prepare(raw, overlay, sourceHash, tolerant);
    const seen = new Set();
    const changes = [];
    let document = raw;
    let result;
    let remaining = overlayProfile().max_traversal;
    for (const [i, path] of paths.entries()) {
        const action = overlay.actions[i];
        try {
            expectTarget(action, path);
            const original = locate(raw, path);
            const current = locate(document, path);
            check(isDeepStrictEqual(current, original), 'changed target');
            if (i === 0) rootAction(action);
            const url =
                i > 0 && i <= raw.servers.length
                    ? serverAction(original, action, seen)
                    : undefined;
            const receipt = await readEvidence(action[proof]);
            evidence(action, url, sourceHash, receipt, i <= raw.servers.length);
            const next = appendProperties(document, path, action.update);
            result = overlayBytes(next);
            remaining -= result.length;
            check(
                remaining >= 0,
                'cumulative traversal budget exceeded, raise --max-input-bytes'
            );
            verifyAddition(document, next, path, action.update);
            changes.push({
                target: action.target,
                added: Object.keys(action.update),
                update_sha256: receipt.update_sha256,
                evidence_sha256: action[proof].sha256,
            });
            document = next;
            onStep?.(document);
        } catch (error) {
            throw actionError(i + 1, error);
        }
    }
    const refs = inspectTree(document);
    check(
        !target.response ||
            refs.get('#/components/schemas/' + target.name) === 1,
        'component must be exclusive at action ' + paths.length
    );
    return {
        document,
        ...(target.response ? { target } : {}),
        changes,
        result_sha256: sha256(result),
    };
}
